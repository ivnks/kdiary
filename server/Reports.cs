// kDiary Reports: принимает сообщения «Сообщить о проблеме» и показывает их в окне.
// Слушает только 127.0.0.1: наружу его выводит cloudflared tunnel. Адреса отправителей не сохраняет.
// Сборка: npm run dist:reports. Параметры: --port=8787  --data=<папка>  --hidden
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

class Report {
  public int id { get; set; }
  public string time { get; set; }
  public string status { get; set; }   // new, work, done
  public string text { get; set; }
  public string info { get; set; }
}

class Store {
  readonly string dir; readonly object gate = new object(); int last;
  public readonly List<Report> All = new List<Report>();
  public string Dir { get { return dir; } }
  public Store(string d) {
    dir = d; Directory.CreateDirectory(dir);
    foreach (var f in Directory.GetFiles(dir, "*.json")) {
      try { var r = new JavaScriptSerializer().Deserialize<Report>(File.ReadAllText(f, Encoding.UTF8)); if (r != null && r.id > 0) All.Add(r); } catch { /* повреждённый файл пропускаем, но не удаляем */ }
      int n; if (int.TryParse(Path.GetFileNameWithoutExtension(f), out n)) last = Math.Max(last, n);
    }
    All.Sort((a, b) => a.id - b.id);
  }
  string FileOf(int id) { return Path.Combine(dir, id.ToString("D6") + ".json"); }
  public void Save(Report r) {
    lock (gate) {
      string f = FileOf(r.id), tmp = f + ".tmp";
      File.WriteAllText(tmp, new JavaScriptSerializer().Serialize(r), new UTF8Encoding(false));
      if (File.Exists(f)) File.Replace(tmp, f, null); else File.Move(tmp, f);
    }
  }
  public Report Add(string text, string info) {
    lock (gate) {
      var r = new Report { id = last + 1, time = DateTime.UtcNow.ToString("o"), status = "new", text = text, info = info };
      Save(r); last = r.id; All.Add(r); return r;
    }
  }
  public void Delete(Report r) { lock (gate) { File.Delete(FileOf(r.id)); All.Remove(r); } }
  public Report[] Snapshot() { lock (gate) return All.ToArray(); }
}

// Не больше perKey за 10 минут от одного адреса и не больше perDay всего за сутки. Живёт только в памяти.
class Limiter {
  readonly int perKey, perDay; readonly Dictionary<string, List<DateTime>> seen = new Dictionary<string, List<DateTime>>(); readonly List<DateTime> day = new List<DateTime>();
  public Limiter(int k, int d) { perKey = k; perDay = d; }
  public bool Allow(string key) {
    lock (seen) {
      var now = DateTime.UtcNow;
      day.RemoveAll(t => now - t > TimeSpan.FromDays(1));
      foreach (var k in seen.Keys.ToArray()) { seen[k].RemoveAll(t => now - t > TimeSpan.FromMinutes(10)); if (seen[k].Count == 0) seen.Remove(k); }
      List<DateTime> l; if (!seen.TryGetValue(key, out l)) l = new List<DateTime>();
      if (day.Count >= perDay || l.Count >= perKey) return false;
      l.Add(now); seen[key] = l; day.Add(now); return true;
    }
  }
}

// Маленький HTTP-сервер: GET / для проверки и POST /report. Остальное отвечает 404.
class Server {
  const int MaxHead = 16 * 1024, MaxBody = 32 * 1024;
  readonly Store store; readonly Action<Report> added; readonly Limiter limit = new Limiter(5, 300); readonly SemaphoreSlim slots = new SemaphoreSlim(24);
  TcpListener tcp;
  public Server(Store s, Action<Report> onAdded) { store = s; added = onAdded; }
  public void Start(int port) {
    tcp = new TcpListener(IPAddress.Loopback, port); tcp.ExclusiveAddressUse = true; tcp.Start();
    new Thread(() => { while (true) { try { var c = tcp.AcceptTcpClient(); slots.Wait(); ThreadPool.QueueUserWorkItem(_ => { try { Serve(c); } catch { } finally { c.Close(); slots.Release(); } }); } catch (SocketException) { Thread.Sleep(200); } catch (ObjectDisposedException) { return; } } }) { IsBackground = true }.Start();
  }
  class Bad : Exception { public int Code; public Bad(int c) { Code = c; } }

  void Serve(TcpClient c) {
    var s = c.GetStream(); s.ReadTimeout = 5000; s.WriteTimeout = 5000;
    var end = DateTime.UtcNow.AddSeconds(15);
    int code = 200; string body;
    try { body = Handle(s, end); }
    catch (Bad e) { code = e.Code; body = "{\"ok\":false}"; }
    var b = Encoding.UTF8.GetBytes(body);
    string name = code == 200 ? "OK" : code == 404 ? "Not Found" : code == 413 ? "Payload Too Large" : code == 429 ? "Too Many Requests" : code == 500 ? "Internal Server Error" : "Bad Request";
    var h = Encoding.ASCII.GetBytes("HTTP/1.1 " + code + " " + name + "\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " + b.Length + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n");
    s.Write(h, 0, h.Length); s.Write(b, 0, b.Length); s.Flush();
    c.Client.Shutdown(SocketShutdown.Send);
    var rest = new byte[4096]; s.ReadTimeout = 500; try { for (int i = 0; i < 16 && s.Read(rest, 0, rest.Length) > 0; i++) { } } catch (IOException) { }
  }
  static int ReadByte(Stream s, DateTime end) { if (DateTime.UtcNow > end) throw new Bad(400); int b = s.ReadByte(); if (b < 0) throw new Bad(400); return b; }
  static string Line(Stream s, DateTime end, ref int left) {
    var sb = new StringBuilder();
    while (true) { if (--left < 0) throw new Bad(413); int b = ReadByte(s, end); if (b == '\n') return sb.ToString().TrimEnd('\r'); sb.Append((char)b); }
  }
  static void Fill(Stream s, DateTime end, MemoryStream to, int n) {
    if (n < 0 || to.Length + n > MaxBody) throw new Bad(413);
    var buf = new byte[4096];
    while (n > 0) { if (DateTime.UtcNow > end) throw new Bad(400); int k = s.Read(buf, 0, Math.Min(n, buf.Length)); if (k <= 0) throw new Bad(400); to.Write(buf, 0, k); n -= k; }
  }
  string Handle(Stream net, DateTime end) {
    var s = new BufferedStream(net, 8192);
    int left = MaxHead; var first = Line(s, end, ref left).Split(' ');
    if (first.Length != 3) throw new Bad(400);
    var head = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    for (string l; (l = Line(s, end, ref left)) != "";) { int i = l.IndexOf(':'); if (i > 0) head[l.Substring(0, i).Trim()] = l.Substring(i + 1).Trim(); }
    string path = first[1].Split('?')[0], v;
    if (first[0] == "GET" && path == "/") return "{\"ok\":true,\"app\":\"kDiary Reports\"}";
    if (first[0] != "POST" || path != "/report") throw new Bad(404);
    if (!head.TryGetValue("Content-Type", out v) || !v.StartsWith("application/json", StringComparison.OrdinalIgnoreCase)) throw new Bad(400);

    var body = new MemoryStream();
    if (head.TryGetValue("Transfer-Encoding", out v) && v.ToLowerInvariant().Contains("chunked")) {
      for (int guard = 0; ; guard++) {
        int n; if (guard > 2000 || !int.TryParse(Line(s, end, ref left).Split(';')[0].Trim(), System.Globalization.NumberStyles.AllowHexSpecifier, null, out n)) throw new Bad(400);
        if (n == 0) break;
        Fill(s, end, body, n); Line(s, end, ref left);
      }
    } else { int n; if (!head.TryGetValue("Content-Length", out v) || !int.TryParse(v, out n)) throw new Bad(400); Fill(s, end, body, n); }

    Dictionary<string, object> d;
    try { d = new JavaScriptSerializer { RecursionLimit = 8 }.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(body.ToArray())); } catch { throw new Bad(400); }
    string text = Field(d, "text", 2000), info = Field(d, "info", 8000);
    if (text == "") throw new Bad(400);
    string who; if (!head.TryGetValue("CF-Connecting-IP", out who)) who = "local";
    if (!limit.Allow(who)) throw new Bad(429);
    Report r; try { r = store.Add(text, info); } catch { throw new Bad(500); }
    added(r);
    return "{\"ok\":true,\"id\":" + r.id + "}";
  }
  static string Field(Dictionary<string, object> d, string k, int max) {
    object o; string t = d != null && d.TryGetValue(k, out o) ? o as string : null; if (t == null) return "";
    t = new string(t.Replace("\r\n", "\n").Where(c => c == '\n' || c == '\t' || !char.IsControl(c)).ToArray()).Trim();
    return t.Length > max ? t.Substring(0, max) : t;
  }
}

class Win : Form {
  static readonly Color Bg = Color.FromArgb(13, 13, 16), Panel = Color.FromArgb(23, 23, 27), Line = Color.FromArgb(44, 44, 52), Fg = Color.FromArgb(245, 245, 247), Dim = Color.FromArgb(168, 168, 179), Accent = Color.FromArgb(139, 92, 246);
  static readonly string[] Codes = { "new", "work", "done" }, Names = { "Новое", "В работе", "Готово" };
  readonly Store store; readonly int port; bool hidden, quit, told;
  readonly DataGridView grid = new DataGridView(); readonly TextBox view = new TextBox(), search = new TextBox();
  readonly ComboBox filter = new ComboBox(); readonly Label state = new Label(), count = new Label(); readonly NotifyIcon tray = new NotifyIcon();
  readonly List<Button> actions = new List<Button>();

  public Win(Store s, int p, bool h) {
    store = s; port = p; hidden = h;
    Text = "kDiary: сообщения о проблемах"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    AutoScaleMode = AutoScaleMode.Dpi; Font = new Font("Segoe UI", 9.5f); BackColor = Bg; ForeColor = Fg; ClientSize = new Size(1060, 660); MinimumSize = new Size(820, 480); StartPosition = FormStartPosition.CenterScreen;

    grid.Dock = DockStyle.Fill; grid.ReadOnly = true; grid.AllowUserToAddRows = grid.AllowUserToDeleteRows = grid.AllowUserToResizeRows = grid.RowHeadersVisible = false;
    grid.SelectionMode = DataGridViewSelectionMode.FullRowSelect; grid.MultiSelect = true; grid.BorderStyle = BorderStyle.None; grid.CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal; grid.GridColor = Line; grid.BackgroundColor = Bg;
    grid.EnableHeadersVisualStyles = false; grid.ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None; grid.ColumnHeadersHeightSizeMode = DataGridViewColumnHeadersHeightSizeMode.DisableResizing; grid.ColumnHeadersHeight = 34; grid.RowTemplate.Height = 34;
    grid.ColumnHeadersDefaultCellStyle = new DataGridViewCellStyle { BackColor = Bg, ForeColor = Dim, SelectionBackColor = Bg, SelectionForeColor = Dim };
    grid.DefaultCellStyle = new DataGridViewCellStyle { BackColor = Bg, ForeColor = Fg, SelectionBackColor = Color.FromArgb(46, 36, 78), SelectionForeColor = Fg, Padding = new Padding(4, 0, 4, 0) };
    foreach (var c in new[] { new { n = "№", w = 56 }, new { n = "Когда", w = 130 }, new { n = "Статус", w = 96 }, new { n = "Версия", w = 80 }, new { n = "Сообщение", w = 0 } }) {
      var col = new DataGridViewTextBoxColumn { HeaderText = c.n, SortMode = DataGridViewColumnSortMode.NotSortable };
      if (c.w > 0) col.Width = c.w; else col.AutoSizeMode = DataGridViewAutoSizeColumnMode.Fill;
      grid.Columns.Add(col);
    }
    grid.SelectionChanged += delegate { Show(One()); };

    view.Dock = DockStyle.Fill; view.Multiline = true; view.ReadOnly = true; view.ScrollBars = ScrollBars.Vertical; view.BorderStyle = BorderStyle.None; view.BackColor = Panel; view.ForeColor = Fg; view.Font = new Font("Consolas", 10f);
    var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, Padding = new Padding(8), BackColor = Bg };
    for (int i = 0; i < 3; i++) { string code = Codes[i]; bar.Controls.Add(Act(Names[i], delegate { foreach (var r in Picked()) { r.status = code; store.Save(r); } Fill(); })); }
    bar.Controls.Add(Act("Копировать", delegate { var r = One(); if (r != null) Clipboard.SetText(Full(r)); }));
    bar.Controls.Add(Act("Удалить", delegate {
      var l = Picked(); if (l.Count == 0 || MessageBox.Show(this, l.Count == 1 ? "Удалить сообщение №" + l[0].id + "?" : "Удалить выбранные сообщения: " + l.Count + "?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
      foreach (var r in l) store.Delete(r); Fill();
    }));
    var right = new Panel { Dock = DockStyle.Fill, BackColor = Panel, Padding = new Padding(14, 12, 4, 12) }; right.Controls.Add(view);

    var split = new SplitContainer { Dock = DockStyle.Fill, BackColor = Line, SplitterWidth = 2, Size = new Size(1060, 560) }; split.SplitterDistance = 600; split.Panel1MinSize = 380; split.Panel2MinSize = 260;
    split.Panel1.BackColor = split.Panel2.BackColor = Bg; split.Panel1.Controls.Add(grid); split.Panel2.Controls.Add(right); split.Panel2.Controls.Add(bar);

    var top = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(8, 10, 8, 6), BackColor = Bg };
    filter.DropDownStyle = ComboBoxStyle.DropDownList; filter.FlatStyle = FlatStyle.Flat; filter.BackColor = Panel; filter.ForeColor = Fg; filter.Width = 140; filter.Items.AddRange(new object[] { "Все", "Новые", "В работе", "Готовые" }); filter.SelectedIndex = 0; filter.SelectedIndexChanged += delegate { Fill(); };
    search.Width = 220; search.BorderStyle = BorderStyle.FixedSingle; search.BackColor = Panel; search.ForeColor = Fg; search.TextChanged += delegate { Fill(); };
    count.AutoSize = true; count.ForeColor = Dim; count.Margin = new Padding(12, 7, 12, 0);
    var find = new Label { Text = "Поиск:", AutoSize = true, ForeColor = Dim, Margin = new Padding(12, 7, 4, 0) };
    var auto = new CheckBox { Text = "Запускать при входе в Windows", AutoSize = true, ForeColor = Dim, Checked = Autostart, Margin = new Padding(12, 5, 4, 0) }; auto.CheckedChanged += delegate { Autostart = auto.Checked; };
    top.Controls.AddRange(new Control[] { filter, find, search, count, auto, Btn("Открыть папку", delegate { System.Diagnostics.Process.Start("explorer.exe", "\"" + store.Dir + "\""); }) });

    state.Dock = DockStyle.Bottom; state.Height = 28; state.TextAlign = ContentAlignment.MiddleLeft; state.Padding = new Padding(10, 0, 0, 0); state.ForeColor = Dim; state.BackColor = Panel;
    Controls.Add(split); Controls.Add(top); Controls.Add(state);

    tray.Icon = Icon; tray.Text = "kDiary: сообщения"; tray.Visible = true; tray.MouseClick += (o, e) => { if (e.Button == MouseButtons.Left) Open(); }; tray.BalloonTipClicked += delegate { Open(); };
    tray.ContextMenu = new ContextMenu(new[] { new MenuItem("Открыть", delegate { Open(); }), new MenuItem("Выйти", delegate { quit = true; Close(); }) });
    var force = Handle;   // нужен, чтобы принимать сообщения и со спрятанным окном
    Fill();
    try { new Server(store, r => BeginInvoke((Action)(() => { Fill(); tray.ShowBalloonTip(5000, "Новое сообщение №" + r.id, Short(r.text, 120), ToolTipIcon.None); }))).Start(port); state.Text = "Работает. Адрес для cloudflared: http://localhost:" + port; }
    catch (SocketException) { state.Text = "Порт " + port + " занят другой программой. Запустите с другим: --port=8790"; state.ForeColor = Color.FromArgb(255, 143, 146); }
  }
  static Button Btn(string t, EventHandler f) {
    var b = new Button { Text = t, AutoSize = true, FlatStyle = FlatStyle.Flat, BackColor = Panel, ForeColor = Fg, Margin = new Padding(3), Padding = new Padding(4, 1, 4, 1) };
    b.FlatAppearance.BorderColor = Line; b.Click += f; return b;
  }
  Button Act(string t, EventHandler f) { var b = Btn(t, f); actions.Add(b); return b; }

  const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run", Key = "kDiaryReports";
  static bool Autostart {
    get { using (var k = Registry.CurrentUser.OpenSubKey(Run)) return k != null && k.GetValue(Key) != null; }
    set { using (var k = Registry.CurrentUser.CreateSubKey(Run)) if (value) k.SetValue(Key, "\"" + Application.ExecutablePath + "\" --hidden"); else k.DeleteValue(Key, false); }
  }

  static string Short(string s, int n) { s = s.Replace('\n', ' '); return s.Length > n ? s.Substring(0, n) + "…" : s; }
  static string Version(Report r) { var m = System.Text.RegularExpressions.Regex.Match(r.info ?? "", @"^kDiary (\d+\.\d+\.\d+)"); return m.Success ? m.Groups[1].Value : ""; }
  static string When(Report r) { DateTime t; return DateTime.TryParse(r.time, null, System.Globalization.DateTimeStyles.RoundtripKind, out t) ? t.ToLocalTime().ToString("dd.MM.yyyy HH:mm") : ""; }
  static string Full(Report r) { return ("№" + r.id + ", " + When(r) + "\n\n" + r.text + "\n\n────────────\n" + r.info).Replace("\n", "\r\n"); }
  List<Report> Picked() { return grid.SelectedRows.Cast<DataGridViewRow>().Select(x => (Report)x.Tag).Where(x => x != null).ToList(); }
  Report One() { var l = Picked(); return l.Count == 1 ? l[0] : null; }
  void Show(Report r) { view.Text = r == null ? "" : Full(r); foreach (var b in actions) b.Enabled = grid.SelectedRows.Count > 0; }
  void Fill() {
    var keep = new HashSet<int>(Picked().Select(r => r.id)); var all = store.Snapshot(); string q = search.Text.Trim();
    var list = all.Where(r => (filter.SelectedIndex <= 0 || r.status == Codes[filter.SelectedIndex - 1]) && (q == "" || ("№" + r.id + " " + r.text + " " + r.info).IndexOf(q, StringComparison.CurrentCultureIgnoreCase) >= 0)).OrderByDescending(r => r.id).ToArray();
    grid.Rows.Clear();
    foreach (var r in list) {
      int k = Math.Max(0, Array.IndexOf(Codes, r.status)), i = grid.Rows.Add(r.id, When(r), Names[k], Version(r), Short(r.text, 200)); var row = grid.Rows[i]; row.Tag = r;
      row.Cells[2].Style.ForeColor = row.Cells[2].Style.SelectionForeColor = k == 0 ? Color.FromArgb(196, 181, 253) : k == 1 ? Color.FromArgb(245, 194, 107) : Color.FromArgb(110, 231, 168);
    }
    if (keep.Count > 0) { grid.ClearSelection(); foreach (DataGridViewRow row in grid.Rows) if (keep.Contains(((Report)row.Tag).id)) row.Selected = true; }
    count.Text = "Новых: " + all.Count(r => r.status == "new") + " из " + all.Length;
    Show(One());
  }
  public void Open() { hidden = false; Show(); if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); }
  protected override void SetVisibleCore(bool v) { base.SetVisibleCore(v && !hidden); }
  protected override void OnFormClosing(FormClosingEventArgs e) {
    if (!quit && e.CloseReason == CloseReason.UserClosing) {
      e.Cancel = true; Hide();
      if (!told) { told = true; tray.ShowBalloonTip(4000, "Приём сообщений продолжается", "Чтобы выйти совсем, нажмите на значок правой кнопкой.", ToolTipIcon.None); }
      return;
    }
    tray.Visible = false; base.OnFormClosing(e); Application.Exit();
  }
}

static class Program {
  [STAThread] static void Main(string[] args) {
    int port = 8787; string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "kDiary Reports"); bool hidden = false;
    foreach (var a in args) { int n; if (a.StartsWith("--port=") && int.TryParse(a.Substring(7), out n) && n > 0 && n < 65536) port = n; else if (a.StartsWith("--data=")) dir = Path.GetFullPath(a.Substring(7)); else if (a == "--hidden") hidden = true; }
    // Второй запуск открывает уже работающее окно
    bool fresh, made; var mutex = new Mutex(true, "Local\\kDiaryReports" + port, out fresh); var show = new EventWaitHandle(false, EventResetMode.AutoReset, "Local\\kDiaryReportsShow" + port, out made);
    if (!fresh) { show.Set(); return; }
    Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
    var w = new Win(new Store(dir), port, hidden);
    new Thread(() => { while (true) { show.WaitOne(); w.BeginInvoke((Action)w.Open); } }) { IsBackground = true }.Start();
    Application.Run(w); GC.KeepAlive(mutex);
  }
}
