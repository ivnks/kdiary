// Окно загрузчика: логотип из точек и та же волна, что на заставке kDiary (js/lib/loader.js).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using Shapes = System.Windows.Shapes;

class Dots : FrameworkElement {
  protected static readonly Color Accent = Color.FromRgb(167, 139, 250), Bright = Color.FromRgb(196, 181, 253);
  static readonly Dictionary<Color, Brush> Cache = new Dictionary<Color, Brush>();
  protected static Brush B(Color c, double a) {
    c.A = (byte)((int)(Math.Max(0, Math.Min(1, a)) * 63) * 4); Brush b;
    if (!Cache.TryGetValue(c, out b)) { b = new SolidColorBrush(c); b.Freeze(); Cache[c] = b; }
    return b;
  }
}

class Logo : Dots {
  static readonly string[][] G = {
    new[] { "10000", "10000", "10010", "10100", "11000", "10100", "10010" }, new[] { "11110", "10001", "10001", "10001", "10001", "10001", "11110" },
    new[] { "1", "0", "1", "1", "1", "1", "1" }, new[] { "00000", "00000", "01110", "00001", "01111", "10001", "01111" },
    new[] { "0000", "0000", "1011", "1100", "1000", "1000", "1000" }, new[] { "00000", "10001", "10001", "10001", "01111", "00001", "11110" } };
  const double P = 11;
  readonly Stopwatch w = new Stopwatch();
  public Logo() { Width = G.Sum(g => g[0].Length + 1) * P - P; Height = 7 * P; Loaded += delegate { w.Start(); CompositionTarget.Rendering += Tick; }; }
  void Tick(object s, EventArgs e) { InvalidateVisual(); if (w.Elapsed.TotalSeconds > 2) CompositionTarget.Rendering -= Tick; }
  protected override void OnRender(DrawingContext d) {
    int x = 0; double t = w.Elapsed.TotalSeconds;
    for (int i = 0; i < G.Length; i++) {
      int cols = G[i][0].Length;
      for (int r = 0; r < 7; r++) for (int c = 0; c < cols; c++) {
        var p = new Point((x + c + 0.5) * P, (r + 0.5) * P);
        d.DrawEllipse(B(Colors.White, 0.06), null, p, 3.9, 3.9);
        // точки зажигаются волной слева направо
        double k = Math.Max(0, Math.Min(1, (t - 0.15 - (x + c) * 0.022 - ((r * 7 + c * 5) % 6) * 0.03) / 0.3));
        if (G[i][r][c] == '1' && k > 0) d.DrawEllipse(B(i == 0 ? Colors.White : Bright, k), null, p, 3.1 + k, 3.1 + k);
      }
      x += cols + 1;
    }
  }
}

class Wave : Dots {
  const int Cols = 51, Rows = 7; const double Step = 8;
  readonly Stopwatch w = Stopwatch.StartNew(); double last, p, amp = 1;
  public double Target; public bool Calm;
  public Wave() { Width = Cols * Step; Height = Rows * Step; CompositionTarget.Rendering += delegate { if (IsVisible) InvalidateVisual(); }; }
  public void Reset() { p = Target = 0; Calm = false; }
  protected override void OnRender(DrawingContext d) {
    double t = w.Elapsed.TotalSeconds, dt = Math.Min(0.05, t - last); last = t;
    p += (Target - p) * Math.Min(1, dt * 6); amp += ((Calm ? 0 : 1) - amp) * Math.Min(1, dt * 7);
    for (int c = 0; c < Cols; c++) {
      double u = c / (Cols - 1.0), edge = Math.Pow(Math.Max(0, Math.Sin(Math.PI * u)), 0.7);
      double y = (Math.Sin(u * 8.5 - t * 3.4) * 1.7 + Math.Sin(u * 15 + t * 2.1) * 0.7) * edge * amp;
      double lit = p < 0.002 ? 0 : Math.Max(0, Math.Min(1, (p - u) * 14 + 0.5)), head = Math.Exp(-Math.Pow((u - p) * 11, 2)) * amp;
      for (int r = 0; r < Rows; r++) {
        double q = r - (Rows - 1) / 2.0 - y, on = Math.Exp(-q * q / 0.55), tail = Math.Exp(-q * q / 3.2), a = lit * (on * 0.95 + tail * 0.16);
        var pt = new Point((c + 0.5) * Step, (r + 0.5) * Step);
        d.DrawEllipse(B(Colors.White, 0.05 * edge + 0.02 + on * 0.13 * (1 - lit)), null, pt, 1.7, 1.7);
        if (a > 0.02) d.DrawEllipse(B(Accent, a), null, pt, 1.7 + on * 0.7, 1.7 + on * 0.7);
        if (head > 0.05 && on > 0.15) { d.DrawEllipse(B(Bright, head * on * 0.28), null, pt, 5.1, 5.1); d.DrawEllipse(B(Bright, head * on), null, pt, 2.7, 2.7); }
      }
    }
  }
}

class SetupWindow : Window {
  readonly bool removing, updating;
  readonly Wave wave = new Wave { HorizontalAlignment = HorizontalAlignment.Center };
  readonly TextBlock status = Text(13, "#a8a8b3"), sub = Text(13, "#a8a8b3"), hint = Text(11.5, "#7d7d88"), buttonText = Text(15, "#ffffff");
  readonly Border button;
  readonly Check first, autostart;
  readonly StackPanel start = new StackPanel(), work = new StackPanel(), langs = new StackPanel { Orientation = Orientation.Horizontal };
  bool busy, done;
  public string Failed;

  static SolidColorBrush C(string s) { return (SolidColorBrush)new BrushConverter().ConvertFromString(s); }
  static TextBlock Text(double size, string color) { return new TextBlock { FontSize = size, Foreground = C(color), TextAlignment = TextAlignment.Center, TextWrapping = TextWrapping.Wrap, HorizontalAlignment = HorizontalAlignment.Center }; }
  static Shapes.Path Line(string data, Brush b, double w) { return new Shapes.Path { Data = Geometry.Parse(data), Stroke = b, StrokeThickness = w }; }

  // Строка с галочкой
  class Check : StackPanel {
    readonly Border box; readonly TextBlock text = Text(12.5, "#a8a8b3"); bool on;
    public bool On { get { return on; } set { on = value; box.Background = C(on ? "#8b5cf6" : "#0dffffff"); box.BorderBrush = C(on ? "#a78bfa" : "#30ffffff"); box.Child.Visibility = on ? Visibility.Visible : Visibility.Hidden; } }
    public string Label { set { text.Text = value; } }
    public Check(bool ticked) {
      text.TextAlignment = TextAlignment.Left; text.MaxWidth = 400; text.VerticalAlignment = VerticalAlignment.Center;
      box = new Border { Width = 18, Height = 18, CornerRadius = new CornerRadius(5), BorderThickness = new Thickness(1), Margin = new Thickness(0, 0, 9, 0), VerticalAlignment = VerticalAlignment.Center, Child = Line("M3.5,8 L6.5,11 L12,4.5", Brushes.White, 1.8) };
      Orientation = Orientation.Horizontal; Margin = new Thickness(0, 0, 0, 9); Cursor = Cursors.Hand; Background = Brushes.Transparent;
      Children.Add(box); Children.Add(text); MouseLeftButtonDown += Stop; MouseLeftButtonUp += delegate { On = !On; }; On = ticked;
    }
  }

  public SetupWindow(bool remove, bool update) {
    removing = remove; updating = update;
    first = new Check(!remove); autostart = new Check(!remove && Installer.Autostart);
    Title = Config.Name; Width = 640; Height = 440; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.CanMinimize; AllowsTransparency = true; Background = Brushes.Transparent;
    WindowStartupLocation = WindowStartupLocation.CenterScreen; FontFamily = new FontFamily("Segoe UI Variable Text, Segoe UI"); UseLayoutRounding = true;
    var root = new Grid();

    var glow = new Shapes.Ellipse { Width = 560, Height = 460, Margin = new Thickness(0, -120, 0, 0), VerticalAlignment = VerticalAlignment.Top, IsHitTestVisible = false,
      Fill = new RadialGradientBrush(Color.FromArgb(92, 139, 92, 246), Color.FromArgb(0, 139, 92, 246)) };
    glow.BeginAnimation(OpacityProperty, new DoubleAnimation(0.65, 1, TimeSpan.FromSeconds(3)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut } });
    root.Children.Add(glow);

    var mid = new StackPanel { VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 84, 0, 0) };
    sub.Margin = new Thickness(0, 18, 0, 0);
    mid.Children.Add(new Logo { HorizontalAlignment = HorizontalAlignment.Center }); mid.Children.Add(sub); root.Children.Add(mid);

    // Экран 1: кнопка, галочка, пояснение
    buttonText.FontWeight = FontWeights.SemiBold; buttonText.VerticalAlignment = VerticalAlignment.Center;
    button = new Border { Width = 250, Height = 48, CornerRadius = new CornerRadius(14), Cursor = Cursors.Hand, Child = buttonText,
      Background = new LinearGradientBrush(Color.FromRgb(159, 124, 248), Color.FromRgb(124, 77, 235), 90), Effect = new DropShadowEffect { Color = Color.FromRgb(139, 92, 246), BlurRadius = 28, ShadowDepth = 4, Opacity = 0.5 } };
    button.MouseEnter += delegate { button.Opacity = 0.9; }; button.MouseLeave += delegate { button.Opacity = 1; };
    button.MouseLeftButtonDown += Stop; button.MouseLeftButtonUp += delegate { Run(); };
    var rows = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 16, 0, 0) };
    rows.Children.Add(first); if (!remove) rows.Children.Add(autostart);
    if (update) rows.Visibility = Visibility.Hidden;
    hint.Margin = new Thickness(0, 5, 0, 0); hint.MaxWidth = 460;
    start.Children.Add(button); start.Children.Add(rows); start.Children.Add(hint);
    start.VerticalAlignment = VerticalAlignment.Bottom; start.Margin = new Thickness(0, 0, 0, 34); root.Children.Add(start);

    // Экран 2: волна и этап
    status.Margin = new Thickness(0, 14, 0, 0); work.Children.Add(wave); work.Children.Add(status);
    work.VerticalAlignment = VerticalAlignment.Bottom; work.Margin = new Thickness(0, 0, 0, 62); work.Visibility = Visibility.Hidden; root.Children.Add(work);

    langs.HorizontalAlignment = HorizontalAlignment.Left; langs.VerticalAlignment = VerticalAlignment.Top; langs.Margin = new Thickness(18, 16, 0, 0);
    string[] names = { "RU", "LV", "EN" };
    for (int i = 0; i < 3; i++) {
      int n = i; var t = Text(11.5, "#7d7d88"); t.Text = names[i]; t.FontWeight = FontWeights.SemiBold; t.Padding = new Thickness(7, 4, 7, 4); t.Cursor = Cursors.Hand; t.Background = Brushes.Transparent;
      t.MouseLeftButtonDown += Stop; t.MouseLeftButtonUp += delegate { T.Lang = n; Texts(); }; langs.Children.Add(t);
    }
    root.Children.Add(langs);
    var close = new Border { Width = 34, Height = 34, CornerRadius = new CornerRadius(10), Background = Brushes.Transparent, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 10, 10, 0), Cursor = Cursors.Hand, Child = Line("M12,12 L22,22 M22,12 L12,22", C("#a8a8b3"), 1.4) };
    close.MouseEnter += delegate { close.Background = C("#1effffff"); }; close.MouseLeave += delegate { close.Background = Brushes.Transparent; };
    close.MouseLeftButtonDown += Stop; close.MouseLeftButtonUp += delegate { Close(); }; root.Children.Add(close);

    Content = new Border { CornerRadius = new CornerRadius(18), Background = C("#09090b"), BorderBrush = C("#24ffffff"), BorderThickness = new Thickness(1), Margin = new Thickness(10), Child = root };
    root.SizeChanged += delegate { root.Clip = new RectangleGeometry(new Rect(0, 0, root.ActualWidth, root.ActualHeight), 17, 17); };
    MouseLeftButtonDown += delegate { DragMove(); };
    KeyDown += delegate(object s, KeyEventArgs e) { if (e.Key == Key.Enter) Run(); if (e.Key == Key.Escape) Close(); };
    // Посреди установки окно не закрывается, чтобы не оставить половину файлов
    Closing += delegate(object s, System.ComponentModel.CancelEventArgs e) { if (busy) e.Cancel = true; };
    // Обновление начинается само. Если оно не удалось, при закрытии окна вернётся прежняя версия.
    if (updating) { Loaded += delegate { Run(); }; Closed += delegate { if (!done && !Config.Test) Installer.Launch(); }; }
    Texts();
  }
  static void Stop(object s, MouseButtonEventArgs e) { e.Handled = true; }   // не начинать перетаскивание окна

  void Texts() {
    sub.Text = T._("sub"); buttonText.Text = T._(removing ? "remove" : "install"); first.Label = T._(removing ? "wipe" : "desktop"); autostart.Label = T._("autostart");
    hint.Text = removing ? "" : T._("hint"); hint.Foreground = C("#7d7d88");
    for (int i = 0; i < 3; i++) ((TextBlock)langs.Children[i]).Foreground = C(i == T.Lang ? "#f5f5f7" : "#66666f");
  }
  void Working(bool on) { work.Visibility = on ? Visibility.Visible : Visibility.Hidden; start.Visibility = langs.Visibility = on ? Visibility.Hidden : Visibility.Visible; }

  public async void Run() {
    if (busy) return;
    busy = true; Failed = null; wave.Reset(); status.Text = ""; Working(true);
    bool tick = first.On, auto = autostart.On; string shown = null; double at = 0;
    Action<string, double> step = delegate(string s, double p) {
      if (s == shown && p - at < 0.004) return;
      shown = s; at = p;
      Dispatcher.BeginInvoke((Action)delegate { status.Text = s; wave.Target = p; });
    };
    try {
      if (removing) { status.Text = T._("removing"); wave.Target = 0.7; await Task.WhenAll(Task.Run(delegate { Installer.Uninstall(tick); }), Task.Delay(900)); }
      else if (updating) await Task.Run(delegate { Installer.WaitClosed(step); Installer.Install(false, null, true, step); });
      else await Task.Run(delegate { Installer.Install(tick, auto, false, step); });
      status.Text = T._(removing ? "removed" : "done"); wave.Target = 1; wave.Calm = true;
      await Task.Delay(1300);
      busy = false; done = true;
      if (!removing && !Config.Test) Installer.Launch();
      Close();
    } catch (Exception e) {
      busy = false; Failed = e is UserError ? e.Message : T._("edisk", e.Message);
      Working(false); hint.Text = Failed; hint.Foreground = C("#fbbf6a"); buttonText.Text = T._("retry");
    }
  }
}
