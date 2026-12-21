// Загрузчик kDiary для Windows: скачивает свежую версию, проверяет её, ставит для текущего пользователя.
// Собирается встроенным в Windows компилятором (tools/build-setup.js), поэтому синтаксис C# 5.
// Адрес загрузок и название задаёт сборка: класс Config создаёт tools/build-setup.js. Окно: SetupWindow.cs.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using Microsoft.Win32;

[assembly: AssemblyTitle("kDiary Setup")]
[assembly: AssemblyProduct("kDiary")]
[assembly: AssemblyVersion("1.0.0.0")]

static class T {
  // [русский, латышский, английский]
  static readonly Dictionary<string, string[]> S = new Dictionary<string, string[]> {
    { "sub", new[] { "неофициальный клиент e-klase", "neoficiāls e-klase klients", "unofficial e-klase client" } },
    { "install", new[] { "Установить", "Instalēt", "Install" } },
    { "desktop", new[] { "Ярлык на рабочем столе", "Saīsne uz darbvirsmas", "Desktop shortcut" } },
    { "autostart", new[] { "Запускать вместе с Windows", "Palaist kopā ar Windows", "Start with Windows" } },
    { "closing", new[] { "Ждём, пока закроется kDiary", "Gaidām, kad aizvērsies kDiary", "Waiting for kDiary to close" } },
    { "hint", new[] { "Программа скачается из интернета. Права администратора не нужны.", "Programma tiks lejupielādēta no interneta. Administratora tiesības nav vajadzīgas.", "The app will be downloaded from the internet. No administrator rights needed." } },
    { "check", new[] { "Ищем свежую версию", "Meklējam jaunāko versiju", "Finding the latest version" } },
    { "load", new[] { "Скачиваем: {0} из {1} МБ", "Lejupielādējam: {0} no {1} MB", "Downloading: {0} of {1} MB" } },
    { "verify", new[] { "Проверяем файл", "Pārbaudām failu", "Verifying the file" } },
    { "unpack", new[] { "Распаковываем", "Izpakojam", "Unpacking" } },
    { "links", new[] { "Создаём ярлыки", "Veidojam saīsnes", "Creating shortcuts" } },
    { "done", new[] { "Готово, запускаем kDiary", "Gatavs, palaižam kDiary", "Done, starting kDiary" } },
    { "retry", new[] { "Попробовать снова", "Mēģināt vēlreiz", "Try again" } },
    { "enet", new[] { "Не удалось скачать. Проверьте интернет.", "Neizdevās lejupielādēt. Pārbaudiet internetu.", "Download failed. Check your internet connection." } },
    { "ehash", new[] { "Файл скачался с ошибкой и не будет установлен.", "Fails lejupielādēts ar kļūdu un netiks instalēts.", "The downloaded file is damaged and will not be installed." } },
    { "erun", new[] { "Сначала закройте kDiary: значок в трее, «Выйти».", "Vispirms aizveriet kDiary: ikona paziņojumu joslā, «Iziet».", "Close kDiary first: tray icon, then Quit." } },
    { "edisk", new[] { "Не удалось выполнить: {0}", "Neizdevās: {0}", "Something went wrong: {0}" } },
    { "remove", new[] { "Удалить kDiary", "Noņemt kDiary", "Remove kDiary" } },
    { "wipe", new[] { "Удалить и мои данные: вход, настройки, сохранённый дневник", "Dzēst arī manus datus: ienākšanu, iestatījumus, saglabāto dienasgrāmatu", "Also delete my data: sign-in, settings, saved diary" } },
    { "removing", new[] { "Удаляем", "Noņemam", "Removing" } },
    { "removed", new[] { "kDiary удалён", "kDiary ir noņemts", "kDiary has been removed" } },
  };
  public static int Lang = Detect();
  static int Detect() { var l = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName; return l == "ru" ? 0 : l == "lv" ? 1 : 2; }
  public static string _(string k, params object[] a) { return string.Format(S[k][Lang], a); }
}

class UserError : Exception { public UserError(string m) : base(m) { } }

static class Installer {
  public const string AppId = "lv.kdiary.app";
  static string Folder(Environment.SpecialFolder f) { return Environment.GetFolderPath(f); }
  public static string Dir { get { return Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "Programs", Config.Name); } }
  static string Exe { get { return Path.Combine(Dir, "kDiary.exe"); } }
  static string MenuLink { get { return Path.Combine(Folder(Environment.SpecialFolder.Programs), Config.Name + ".lnk"); } }
  static string DeskLink { get { return Path.Combine(Folder(Environment.SpecialFolder.DesktopDirectory), Config.Name + ".lnk"); } }
  static string RegKey { get { return @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Config.Name; } }
  const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
  static string Data { get { return Path.Combine(Folder(Environment.SpecialFolder.ApplicationData), Config.Name); } }

  static HttpWebResponse Open(string url) {
    var q = (HttpWebRequest)WebRequest.Create(url);
    q.UserAgent = "kDiary-Setup"; q.Timeout = 20000; q.ReadWriteTimeout = 30000;
    q.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
    var r = (HttpWebResponse)q.GetResponse();
    // Переадресация не должна увести с защищённого соединения
    if (r.ResponseUri.Scheme != "https" && !(Config.Test && r.ResponseUri.IsLoopback)) { r.Close(); throw new WebException("not https"); }
    return r;
  }
  static string Field(string json, string name) {
    var m = Regex.Match(json, "\"" + name + "\"\\s*:\\s*\"?([^\",}\\s]+)");
    if (!m.Success) throw new WebException("bad manifest");
    return m.Groups[1].Value;
  }

  static bool Running() {
    foreach (var p in Process.GetProcessesByName("kDiary")) try { if (string.Equals(p.MainModule.FileName, Exe, StringComparison.OrdinalIgnoreCase)) return true; } catch { }
    return false;
  }
  // Удаляем только папки, которые создаёт этот загрузчик: Dir, Dir.new, Dir.old
  static void Drop(string suffix) { if (Directory.Exists(Dir + suffix)) Directory.Delete(Dir + suffix, true); }

  public static bool Autostart {
    get { using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue(Config.Name) != null; }
    set {
      using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
        if (value) k.SetValue(Config.Name, "\"" + Exe + "\" --autostart"); else k.DeleteValue(Config.Name, false);
    }
  }

  // Обновление запускает сама kDiary и сразу закрывается: ей нужно несколько секунд
  public static void WaitClosed(Action<string, double> step) {
    step(T._("closing"), 0.01);
    for (int i = 0; i < 100 && Running(); i++) Thread.Sleep(200);
  }

  // autostart == null: оставить как есть (обновление)
  // light: если встроенный браузер в новой версии тот же, скачать и заменить только код программы
  public static void Install(bool desktop, bool? autostart, bool light, Action<string, double> step) {
    if (Running()) throw new UserError(T._("erun"));
    step(T._("check"), 0.02);
    string zip = Path.Combine(Path.GetTempPath(), "kdiary-" + Guid.NewGuid().ToString("N") + ".zip");
    try {
      string json = Manifest(), version = Field(json, "version");
      if (light && SameRuntime(json)) { Download(json, "app_", zip, step); Swap(zip, step); }
      else { Download(json, "", zip, step); Unpack(zip, step); }
      step(T._("links"), 0.98);
      Link.Create(MenuLink, Exe, Dir, AppId);
      if (desktop) Link.Create(DeskLink, Exe, Dir, AppId);
      if (autostart.HasValue) Autostart = autostart.Value;
      using (var k = Registry.CurrentUser.CreateSubKey(RegKey)) {
        k.SetValue("DisplayName", Config.Name); k.SetValue("DisplayVersion", version); k.SetValue("DisplayIcon", Exe); k.SetValue("InstallLocation", Dir);
        k.SetValue("UninstallString", "\"" + Path.Combine(Dir, "Uninstall.exe") + "\" --uninstall");
        k.SetValue("EstimatedSize", (int)(Directory.GetFiles(Dir, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length) / 1024), RegistryValueKind.DWord);
        k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
      }
    } finally { try { File.Delete(zip); } catch { } }
  }

  static string Manifest() {
    try { using (var r = Open(Config.Base + "latest.json")) using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) return sr.ReadToEnd(); }
    catch (WebException) { throw new UserError(T._("enet")); }
  }
  // runtime.txt кладёт сборка: отпечаток всего, кроме кода программы
  static bool SameRuntime(string json) {
    string file = Path.Combine(Dir, "runtime.txt");
    var m = Regex.Match(json, "\"runtime\"\\s*:\\s*\"([0-9a-f]{16,})\"");
    return m.Success && json.Contains("\"app_file\"") && File.Exists(Exe) && File.Exists(file) && File.ReadAllText(file).Trim() == m.Groups[1].Value;
  }

  static void Download(string json, string kind, string zip, Action<string, double> step) {
    try {
      string hash = Field(json, kind + "sha256"), name = Field(json, kind + "file");
      long size = long.Parse(Field(json, kind + "size"), CultureInfo.InvariantCulture);
      if (!Regex.IsMatch(name, @"^[\w.-]+$")) throw new WebException("bad name");
      using (var sha = SHA256.Create()) {
        using (var r = Open(Config.Base + name)) using (var src = r.GetResponseStream()) using (var dst = File.Create(zip)) {
          var buf = new byte[1 << 16]; long got = 0; int n; const double mb = 1048576.0;
          while (got <= size && (n = src.Read(buf, 0, buf.Length)) > 0) {
            got += n; sha.TransformBlock(buf, 0, n, null, 0); dst.Write(buf, 0, n);
            step(T._("load", Mb(got / mb, size), Mb(size / mb, size)), 0.03 + 0.77 * Math.Min(1, (double)got / size));
          }
          if (got < size) throw new WebException("incomplete");
        }
        step(T._("verify"), 0.81);
        sha.TransformFinalBlock(new byte[0], 0, 0);
        if (!string.Equals(BitConverter.ToString(sha.Hash).Replace("-", ""), hash, StringComparison.OrdinalIgnoreCase)) throw new UserError(T._("ehash"));
      }
    }
    catch (WebException) { throw new UserError(T._("enet")); }
    catch (IOException e) { if (e.InnerException is System.Net.Sockets.SocketException) throw new UserError(T._("enet")); throw; }
  }

  static string Mb(double v, long size) { return v.ToString(size < 20 << 20 ? "0.0" : "0", CultureInfo.CurrentUICulture); }

  static string Extract(string zip, Action<string, double> step) {
    string fresh = Dir + ".new", root = Path.GetFullPath(fresh) + Path.DirectorySeparatorChar;
    Drop(".new"); Directory.CreateDirectory(fresh);
    using (var z = ZipFile.OpenRead(zip)) {
      int i = 0, total = z.Entries.Count;
      foreach (var e in z.Entries) {
        string to = Path.GetFullPath(Path.Combine(fresh, e.FullName));
        if (!to.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new UserError(T._("ehash"));
        if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) Directory.CreateDirectory(to);
        else { Directory.CreateDirectory(Path.GetDirectoryName(to)); e.ExtractToFile(to, true); }
        step(T._("unpack"), 0.82 + 0.15 * ++i / total);
      }
    }
    return fresh;
  }

  // Замена отдельных файлов. Прежние лежат рядом (.bak), пока не заменены все: при сбое вернутся.
  static void Swap(string zip, Action<string, double> step) {
    string fresh = Extract(zip, step);
    if (!File.Exists(Path.Combine(fresh, "resources", "app.asar"))) throw new UserError(T._("ehash"));
    var done = new List<string>();
    try {
      foreach (var f in Directory.GetFiles(fresh, "*", SearchOption.AllDirectories)) {
        string to = Dir + f.Substring(fresh.Length);
        if (!File.Exists(to)) throw new UserError(T._("ehash"));
        File.Replace(f, to, to + ".bak"); done.Add(to);
      }
    } catch { foreach (var f in done) File.Replace(f + ".bak", f, null); throw; }
    foreach (var f in done) try { File.Delete(f + ".bak"); } catch { }
    try { Drop(".new"); } catch { }
  }

  // Новая версия распаковывается рядом и только потом встаёт на место старой
  static void Unpack(string zip, Action<string, double> step) {
    string fresh = Extract(zip, step), old = Dir + ".old";
    if (!File.Exists(Path.Combine(fresh, "kDiary.exe"))) throw new UserError(T._("ehash"));
    // В архиве лежит загрузчик той же версии, что и программа. Копируем себя, только если его нет.
    string helper = Path.Combine(fresh, "Uninstall.exe");
    if (!File.Exists(helper)) File.Copy(Assembly.GetExecutingAssembly().Location, helper);
    if (Directory.Exists(Dir)) { Drop(".old"); Directory.Move(Dir, old); }
    try { Directory.Move(fresh, Dir); } catch { if (Directory.Exists(old)) Directory.Move(old, Dir); throw; }
    try { Drop(".old"); } catch { }
  }

  public static void Launch() { if (File.Exists(Exe)) Process.Start(new ProcessStartInfo(Exe) { WorkingDirectory = Dir, UseShellExecute = true }); }

  public static void Uninstall(bool wipe) {
    if (Running()) throw new UserError(T._("erun"));
    Drop(".new"); Drop(".old"); Drop("");
    foreach (var l in new[] { MenuLink, DeskLink }) if (File.Exists(l)) File.Delete(l);
    Autostart = false;
    Registry.CurrentUser.DeleteSubKeyTree(RegKey, false);
    if (wipe && Directory.Exists(Data)) Directory.Delete(Data, true);
  }
}

// Ярлык с AppUserModelID: без него Windows не показывает уведомления программы
static class Link {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
  interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int n, IntPtr d, uint fl);
    void GetIDList(out IntPtr p); void SetIDList(IntPtr p);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short k); void SetHotkey(short k); void GetShowCmd(out int c); void SetShowCmd(int c);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr h, uint f); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
  }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropertyKey { public Guid Id; public uint Pid; }
  [StructLayout(LayoutKind.Explicit, Size = 24)] struct PropVariant { [FieldOffset(0)] public ushort Vt; [FieldOffset(8)] public IntPtr Ptr; }
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
  interface IPropertyStore { void GetCount(out uint c); void GetAt(uint i, out PropertyKey k); void GetValue(ref PropertyKey k, out PropVariant v); void SetValue(ref PropertyKey k, ref PropVariant v); void Commit(); }

  public static void Create(string file, string exe, string dir, string appId) {
    var l = (IShellLinkW)new ShellLink();
    l.SetPath(exe); l.SetWorkingDirectory(dir); l.SetIconLocation(exe, 0); l.SetDescription("kDiary");
    var key = new PropertyKey { Id = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Pid = 5 };
    var v = new PropVariant { Vt = 31, Ptr = Marshal.StringToCoTaskMemUni(appId) };
    try { var s = (IPropertyStore)l; s.SetValue(ref key, ref v); s.Commit(); } finally { Marshal.FreeCoTaskMem(v.Ptr); }
    ((IPersistFile)l).Save(file, true);
  }
}

static class Program {
  [STAThread] static void Main(string[] args) {
    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;   // TLS 1.2
    bool remove = args.Contains("--uninstall"), update = args.Contains("--update"), moved = args.Contains("--moved");
    string lang = args.FirstOrDefault(a => a.StartsWith("--lang="));
    int li = Array.IndexOf(new[] { "ru", "lv", "en" }, (lang ?? "").Replace("--lang=", ""));
    if (li >= 0) T.Lang = li;
    string self = Assembly.GetExecutingAssembly().Location;
    // Удаление и обновление запускаются из временной копии: работающий файл нельзя стереть вместе с папкой
    if ((remove || update) && !moved) {
      string copy = Path.Combine(Path.GetTempPath(), "kdiary-setup-" + Guid.NewGuid().ToString("N") + ".exe");
      File.Copy(self, copy);
      Process.Start(new ProcessStartInfo(copy, (remove ? "--uninstall" : "--update") + " --moved" + (li >= 0 ? " " + lang : "")) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
      return;
    }
    if (moved) Thread.Sleep(400);
    var w = new SetupWindow(remove, update);
    Config.Hook(w);
    new Application().Run(w);
    if (moved) Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del \"" + self + "\"") { CreateNoWindow = true, UseShellExecute = false });
  }
}
