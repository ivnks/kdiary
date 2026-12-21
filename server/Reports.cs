// Сервер kDiary: сайт, приём сообщений о проблемах и безымянная статистика. Всё видно в окне.
// Слушает только 127.0.0.1: наружу его выводит cloudflared tunnel. Адреса посетителей не сохраняет.
// Программа ходит на /health, /ping и /report, по остальным путям сайт (server/site, вшит в exe).
// Статистика: программа присылает случайный номер запуска, версию, систему и язык. Кто именно, узнать нельзя.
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

class Day { public int people { get; set; } public int fresh { get; set; } public int launches { get; set; } public int visits { get; set; } public int peak { get; set; } }
class Totals {
  public int installs { get; set; } public int launches { get; set; } public int visits { get; set; }
  public int setup { get; set; } public int updates { get; set; } public string github { get; set; }
  public Dictionary<string, Day> days { get; set; }
}
class Session { public string Version, Os, Lang; public bool Open; public DateTime Since, Last; }

// Кто сейчас в программе (по случайному номеру запуска, только в памяти) и счётчики по дням (stats.json)
class Stats {
  static readonly TimeSpan Alive = TimeSpan.FromMinutes(5);
  readonly string file; readonly object gate = new object(); readonly Dictionary<string, Session> now = new Dictionary<string, Session>(); bool dirty;
  readonly Dictionary<string, int> hits = new Dictionary<string, int>(); DateTime window = DateTime.UtcNow;
  public readonly Totals All;
  public Stats(string dir) {
    file = Path.Combine(dir, "stats.dat");
    try { All = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Deserialize<Totals>(File.ReadAllText(file, Encoding.UTF8)); }
    catch (Exception) { if (File.Exists(file)) File.Copy(file, file + ".bad", true); }
    if (All == null) All = new Totals(); if (All.days == null) All.days = new Dictionary<string, Day>();
    new Thread(() => { while (true) { Thread.Sleep(20000); Save(); } }) { IsBackground = true }.Start();
    new Thread(() => { while (true) { GitHub(); Thread.Sleep(TimeSpan.FromMinutes(30)); } }) { IsBackground = true }.Start();
  }
  Day Today() { string k = DateTime.Now.ToString("yyyy-MM-dd"); Day d; if (!All.days.TryGetValue(k, out d)) All.days[k] = d = new Day(); return d; }
  // Школа выходит в сеть с одного адреса, поэтому предел большой: он только от накрутки
  bool Allow(string key, int max) {
    if (DateTime.UtcNow - window > TimeSpan.FromMinutes(10)) { hits.Clear(); window = DateTime.UtcNow; }
    int n; hits.TryGetValue(key, out n); if (n >= max || hits.Count > 50000) return false; hits[key] = n + 1; return true;
  }
  public bool Ping(string who, string id, string v, string os, string lang, bool open, bool launch, bool first, bool day) {
    lock (gate) {
      if (!Allow(who, 1500)) return false;
      Session s; if (!now.TryGetValue(id, out s)) { if (now.Count >= 20000) return false; now[id] = s = new Session { Since = DateTime.Now }; }
      s.Version = v; s.Os = os; s.Lang = lang; s.Open = open; s.Last = DateTime.UtcNow;
      var d = Today();
      if ((launch || first || day) && Allow("new " + who, 200)) { if (launch) { All.launches++; d.launches++; } if (first) { All.installs++; d.fresh++; } if (day) d.people++; }
      Clean(); d.peak = Math.Max(d.peak, now.Count); dirty = true; return true;
    }
  }
  public void Visit(string who) { lock (gate) if (Allow("site " + who, 60)) { All.visits++; Today().visits++; dirty = true; } }
  void Clean() { foreach (var k in now.Where(x => DateTime.UtcNow - x.Value.Last > Alive).Select(x => x.Key).ToArray()) now.Remove(k); }
  public Session[] Now() { lock (gate) { Clean(); return now.Values.OrderByDescending(s => s.Since).ToArray(); } }
  public KeyValuePair<string, Day>[] Days() { lock (gate) { Today(); return All.days.OrderByDescending(d => d.Key, StringComparer.Ordinal).ToArray(); } }
  public void Save() {
    try {
      string json; lock (gate) { if (!dirty) return; dirty = false; json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(All); }
      File.WriteAllText(file + ".tmp", json, new UTF8Encoding(false)); if (File.Exists(file)) File.Replace(file + ".tmp", file, null); else File.Move(file + ".tmp", file);
    } catch (Exception) { lock (gate) dirty = true; }
  }
  // Сколько раз скачали: считает сам GitHub, список релизов открыт для всех
  void GitHub() {
    try {
      ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;   // TLS 1.2
      string json; using (var w = new WebClient { Encoding = Encoding.UTF8 }) { w.Headers["User-Agent"] = "kDiary-Server"; json = w.DownloadString("https://api.github.com/repos/ivnks/kdiary/releases?per_page=100"); }
      int a = 0, b = 0;
      foreach (Dictionary<string, object> rel in new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Deserialize<object[]>(json)) foreach (Dictionary<string, object> f in (System.Collections.IEnumerable)rel["assets"]) {
        int n = Convert.ToInt32(f["download_count"]); if ((string)f["name"] == "kDiary-Setup.exe") a += n; else if ((string)f["name"] == "kDiary-app.zip") b += n;
      }
      lock (gate) { All.setup = a; All.updates = b; All.github = DateTime.Now.ToString("dd.MM HH:mm"); dirty = true; }
    } catch (Exception) { /* нет сети: останутся прошлые числа */ }
  }
}

class Reply { public int Code = 200; public string Type = "application/json; charset=utf-8"; public byte[] Body; public bool Head; public static Reply Json(string s) { return new Reply { Body = Encoding.UTF8.GetBytes(s) }; } }

// Маленький HTTP-сервер. GET /: сайт или проверка связи; GET /health; POST /report и /ping. Остальное отвечает 404.
class Server {
  const int MaxHead = 16 * 1024, MaxBody = 32 * 1024;
  readonly Store store; readonly Stats stats; readonly Action<Report> added; readonly Limiter limit = new Limiter(5, 300); readonly SemaphoreSlim slots = new SemaphoreSlim(48);
  TcpListener tcp;
  public Server(Store s, Stats st, Action<Report> onAdded) { store = s; stats = st; added = onAdded; }
  public void Start(int port) {
    tcp = new TcpListener(IPAddress.Loopback, port); tcp.ExclusiveAddressUse = true; tcp.Start();
    new Thread(() => { while (true) { try { var c = tcp.AcceptTcpClient(); slots.Wait(); ThreadPool.QueueUserWorkItem(_ => { try { Serve(c); } catch { } finally { c.Close(); slots.Release(); } }); } catch (SocketException) { Thread.Sleep(200); } catch (ObjectDisposedException) { return; } } }) { IsBackground = true }.Start();
  }
  class Bad : Exception { public int Code; public Bad(int c) { Code = c; } }

  void Serve(TcpClient c) {
    var s = c.GetStream(); s.ReadTimeout = 5000; s.WriteTimeout = 5000;
    var end = DateTime.UtcNow.AddSeconds(15);
    Reply r;
    try { r = Handle(s, end); }
    catch (Bad e) { r = Reply.Json("{\"ok\":false}"); r.Code = e.Code; }
    var b = r.Body; int code = r.Code;
    string name = code == 200 ? "OK" : code == 404 ? "Not Found" : code == 413 ? "Payload Too Large" : code == 429 ? "Too Many Requests" : code == 500 ? "Internal Server Error" : "Bad Request";
    bool page = r.Type.StartsWith("text/html");
    var h = Encoding.ASCII.GetBytes("HTTP/1.1 " + code + " " + name + "\r\nContent-Type: " + r.Type + "\r\nContent-Length: " + b.Length + "\r\nCache-Control: " + (page ? "no-cache" : "no-store") + "\r\nX-Content-Type-Options: nosniff\r\n"
      + (page ? "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nReferrer-Policy: no-referrer\r\n" : "") + "Connection: close\r\n\r\n");
    s.Write(h, 0, h.Length); if (!r.Head) s.Write(b, 0, b.Length); s.Flush();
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
  static byte[] Site(string path) {
    using (var s = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("site" + path)) { if (s == null) return null; var m = new MemoryStream(); s.CopyTo(m); return m.ToArray(); }
  }
  static bool Flag(Dictionary<string, object> d, string k) { object o; return d.TryGetValue(k, out o) && o is bool && (bool)o; }

  Reply Handle(Stream net, DateTime end) {
    var s = new BufferedStream(net, 8192);
    int left = MaxHead; var first = Line(s, end, ref left).Split(' ');
    if (first.Length != 3) throw new Bad(400);
    var head = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    for (string l; (l = Line(s, end, ref left)) != "";) { int i = l.IndexOf(':'); if (i > 0) head[l.Substring(0, i).Trim()] = l.Substring(i + 1).Trim(); }
    string path = first[1].Split('?')[0], v;
    string who; if (!head.TryGetValue("CF-Connecting-IP", out who)) who = "local";
    if (first[0] == "GET" || first[0] == "HEAD") {
      bool only = first[0] == "HEAD"; string host; if (!head.TryGetValue("Host", out host)) host = "";
      if (path == "/health" || (path == "/" && host.StartsWith("api", StringComparison.OrdinalIgnoreCase))) { var j = Reply.Json("{\"ok\":true,\"app\":\"kDiary\"}"); j.Head = only; return j; }
      var page = host.StartsWith("api", StringComparison.OrdinalIgnoreCase) ? null : Site(path == "/" ? "/index.html" : path);
      if (page == null) throw new Bad(404);
      if (path == "/" && !only) stats.Visit(who);
      return new Reply { Body = page, Head = only, Type = path == "/" || path.EndsWith(".html") ? "text/html; charset=utf-8" : path.EndsWith(".png") ? "image/png" : path.EndsWith(".svg") ? "image/svg+xml" : "application/octet-stream" };
    }
    if (first[0] != "POST" || (path != "/report" && path != "/ping")) throw new Bad(404);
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
    if (d == null) throw new Bad(400);
    if (path == "/ping") {
      string id = Field(d, "s", 40), ver = Field(d, "v", 16);
      if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^[0-9a-f]{32}$") || !System.Text.RegularExpressions.Regex.IsMatch(ver, @"^\d+\.\d+\.\d+$")) throw new Bad(400);
      if (!stats.Ping(who, id, ver, Field(d, "os", 24), Field(d, "lang", 4), Flag(d, "open"), Flag(d, "launch"), Flag(d, "first"), Flag(d, "day"))) throw new Bad(429);
      return Reply.Json("{\"ok\":true}");
    }
    string text = Field(d, "text", 2000), info = Field(d, "info", 8000);
    if (text == "") throw new Bad(400);
    if (!limit.Allow(who)) throw new Bad(429);
    Report r; try { r = store.Add(text, info); } catch { throw new Bad(500); }
    added(r);
    return Reply.Json("{\"ok\":true,\"id\":" + r.id + "}");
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
  readonly Store store; readonly Stats stats; readonly int port; bool hidden, quit, told;
  readonly DataGridView grid = new DataGridView(); readonly TextBox view = new TextBox(), search = new TextBox();
  readonly ComboBox filter = new ComboBox(); readonly Label state = new Label(), count = new Label(); readonly NotifyIcon tray = new NotifyIcon();
  readonly List<Button> actions = new List<Button>();
  readonly Panel mail = new Panel { Dock = DockStyle.Fill, BackColor = Bg }, numbers = new Panel { Dock = DockStyle.Fill, BackColor = Bg, Visible = false };
  readonly DataGridView live = new DataGridView(), days = new DataGridView(); readonly Dictionary<string, Label> big = new Dictionary<string, Label>(); Button tabMail, tabStats;

  public Win(Store s, Stats st, int p, bool h) {
    store = s; stats = st; port = p; hidden = h;
    Text = "kDiary: сервер"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    AutoScaleMode = AutoScaleMode.Dpi; Font = new Font("Segoe UI", 9.5f); BackColor = Bg; ForeColor = Fg; ClientSize = new Size(1060, 660); MinimumSize = new Size(820, 480); StartPosition = FormStartPosition.CenterScreen;

    Table(grid, "№:56", "Когда:130", "Статус:96", "Версия:80", "Сообщение:0"); grid.MultiSelect = true;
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
    mail.Controls.Add(split); mail.Controls.Add(top);
    BuildStats();
    var tabs = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(8, 8, 8, 4), BackColor = Panel };
    tabMail = Btn("Сообщения", delegate { Tab(false); }); tabStats = Btn("Статистика", delegate { Tab(true); }); tabs.Controls.Add(tabMail); tabs.Controls.Add(tabStats);
    Controls.Add(mail); Controls.Add(numbers); Controls.Add(tabs); Controls.Add(state); Tab(false);
    var tick = new System.Windows.Forms.Timer { Interval = 5000 }; tick.Tick += delegate { if (Visible && numbers.Visible) FillStats(); }; tick.Start();

    tray.Icon = Icon; tray.Text = "kDiary: сервер"; tray.Visible = true; tray.MouseClick += (o, e) => { if (e.Button == MouseButtons.Left) Open(); }; tray.BalloonTipClicked += delegate { Open(); };
    tray.ContextMenu = new ContextMenu(new[] { new MenuItem("Открыть", delegate { Open(); }), new MenuItem("Выйти", delegate { quit = true; Close(); }) });
    var force = Handle;   // нужен, чтобы принимать сообщения и со спрятанным окном
    Fill();
    try { new Server(store, stats, r => BeginInvoke((Action)(() => { Fill(); tray.ShowBalloonTip(5000, "Новое сообщение №" + r.id, Short(r.text, 120), ToolTipIcon.None); }))).Start(port); state.Text = "Работает. Адрес для cloudflared: http://localhost:" + port; }
    catch (SocketException) { state.Text = "Порт " + port + " занят другой программой. Запустите с другим: --port=8790"; state.ForeColor = Color.FromArgb(255, 143, 146); }
  }
  static void Table(DataGridView g, params string[] cols) {
    g.Dock = DockStyle.Fill; g.ReadOnly = true; g.AllowUserToAddRows = g.AllowUserToDeleteRows = g.AllowUserToResizeRows = g.RowHeadersVisible = false;
    g.SelectionMode = DataGridViewSelectionMode.FullRowSelect; g.MultiSelect = false; g.BorderStyle = BorderStyle.None; g.CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal; g.GridColor = Line; g.BackgroundColor = Bg;
    g.EnableHeadersVisualStyles = false; g.ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None; g.ColumnHeadersHeightSizeMode = DataGridViewColumnHeadersHeightSizeMode.DisableResizing; g.ColumnHeadersHeight = 34; g.RowTemplate.Height = 34;
    g.ColumnHeadersDefaultCellStyle = new DataGridViewCellStyle { BackColor = Bg, ForeColor = Dim, SelectionBackColor = Bg, SelectionForeColor = Dim };
    g.DefaultCellStyle = new DataGridViewCellStyle { BackColor = Bg, ForeColor = Fg, SelectionBackColor = Color.FromArgb(46, 36, 78), SelectionForeColor = Fg, Padding = new Padding(4, 0, 4, 0) };
    foreach (var c in cols) {
      var p = c.Split(':'); int w = int.Parse(p[1]); var col = new DataGridViewTextBoxColumn { HeaderText = p[0], SortMode = DataGridViewColumnSortMode.NotSortable };
      if (w > 0) col.Width = w; else col.AutoSizeMode = DataGridViewAutoSizeColumnMode.Fill; g.Columns.Add(col);
    }
  }
  void Tab(bool st) { numbers.Visible = st; mail.Visible = !st; tabStats.BackColor = st ? Accent : Panel; tabMail.BackColor = st ? Panel : Accent; if (st) FillStats(); }
  void BuildStats() {
    var cards = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(8, 8, 8, 4), BackColor = Bg };
    foreach (var c in new[] { "now:сейчас в программе", "open:из них с открытым окном", "today:открывали сегодня", "installs:всего людей", "launches:всего запусков", "setup:скачали установщик", "updates:скачали обновлений", "visits:открыли сайт сегодня" }) {
      var p = c.Split(':'); var box = new TableLayoutPanel { AutoSize = true, MinimumSize = new Size(196, 0), BackColor = Panel, Margin = new Padding(4), Padding = new Padding(10, 6, 10, 8), ColumnCount = 1 };
      var n = new Label { AutoSize = true, Font = new Font("Segoe UI Semibold", 20f), ForeColor = Fg, Text = "0" }; big[p[0]] = n; box.Controls.Add(n); box.Controls.Add(new Label { AutoSize = true, ForeColor = Dim, Text = p[1] }); cards.Controls.Add(box);
    }
    Table(live, "В программе с:120", "Версия:80", "Система:0", "Язык:64", "Окно:90"); Table(days, "День:110", "Людей:0", "Новых:0", "Запусков:0", "Сразу:0", "Сайт:0");
    var split = new SplitContainer { Dock = DockStyle.Fill, BackColor = Line, SplitterWidth = 2, Size = new Size(1060, 400) }; split.SplitterDistance = 520; split.Panel1.Controls.Add(live); split.Panel2.Controls.Add(days);
    var note = new Label { Dock = DockStyle.Bottom, AutoSize = false, Height = 44, Padding = new Padding(10, 5, 10, 0), ForeColor = Dim, BackColor = Bg, Text = "Имён здесь нет: программа присылает только версию, систему и язык. Люди и запуски считаются с версии 0.4.2, скачивания берутся с GitHub раз в полчаса. «Сразу»: больше всего людей одновременно." };
    numbers.Controls.Add(split); numbers.Controls.Add(note); numbers.Controls.Add(cards);
  }
  void FillStats() {
    var on = stats.Now(); var d = stats.Days(); var a = stats.All;
    foreach (var x in new Dictionary<string, int> { { "now", on.Length }, { "open", on.Count(s => s.Open) }, { "today", d[0].Value.people }, { "installs", a.installs }, { "launches", a.launches }, { "setup", a.setup }, { "updates", a.updates }, { "visits", d[0].Value.visits } }) big[x.Key].Text = x.Value.ToString("N0");
    int top1 = live.FirstDisplayedScrollingRowIndex, top2 = days.FirstDisplayedScrollingRowIndex;
    live.Rows.Clear(); foreach (var s in on.Take(500)) live.Rows.Add(s.Since.ToString(s.Since.Date == DateTime.Today ? "HH:mm" : "dd.MM HH:mm"), s.Version, s.Os, s.Lang, s.Open ? "открыто" : "в трее");
    days.Rows.Clear(); foreach (var x in d.Take(400)) days.Rows.Add(DateTime.ParseExact(x.Key, "yyyy-MM-dd", null).ToString("dd.MM.yyyy"), x.Value.people, x.Value.fresh, x.Value.launches, x.Value.peak, x.Value.visits);
    if (top1 > 0 && top1 < live.Rows.Count) live.FirstDisplayedScrollingRowIndex = top1; if (top2 > 0 && top2 < days.Rows.Count) days.FirstDisplayedScrollingRowIndex = top2;
    live.ClearSelection(); days.ClearSelection();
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
    stats.Save(); tray.Visible = false; base.OnFormClosing(e); Application.Exit();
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
    var store = new Store(dir); var w = new Win(store, new Stats(dir), port, hidden);
    new Thread(() => { while (true) { show.WaitOne(); w.BeginInvoke((Action)w.Open); } }) { IsBackground = true }.Start();
    Application.Run(w); GC.KeepAlive(mutex);
  }
}
