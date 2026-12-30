using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using Loriot.Ipc;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Loriot.App.Ui;

/// <summary>Thème : dictionnaires de jetons générés (design/out/xaml) + styles de contrôles qui ne citent que des jetons.</summary>
internal static class Theme
{
    public static string Current = Themes.Light;
    public static bool Dark => Current is Themes.Dark or Themes.HighContrastDark;
    private const string Styles = """
<ResourceDictionary xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
  <Style x:Key="Focus"><Setter Property="Control.Template"><Setter.Value><ControlTemplate>
    <Border BorderBrush="{DynamicResource C.FocusExt}" BorderThickness="3" Margin="-4"><Border BorderBrush="{DynamicResource C.FocusInt}" BorderThickness="1"/></Border>
  </ControlTemplate></Setter.Value></Setter></Style>
  <Style TargetType="Button">
    <Setter Property="Background" Value="{DynamicResource C.Surface}"/><Setter Property="Foreground" Value="{DynamicResource C.Texte}"/>
    <Setter Property="BorderBrush" Value="{DynamicResource C.BordureForte}"/><Setter Property="FocusVisualStyle" Value="{StaticResource Focus}"/>
    <Setter Property="Padding" Value="12,6"/><Setter Property="Margin" Value="0,4,8,4"/><Setter Property="HorizontalAlignment" Value="Left"/>
    <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
      <Border x:Name="b" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="1" CornerRadius="4" Padding="{TemplateBinding Padding}">
        <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
      <ControlTemplate.Triggers>
        <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="{DynamicResource C.Marque}"/><Setter TargetName="b" Property="BorderThickness" Value="2"/></Trigger>
        <Trigger Property="IsEnabled" Value="False"><Setter Property="Opacity" Value="0.55"/></Trigger>
      </ControlTemplate.Triggers></ControlTemplate></Setter.Value></Setter>
  </Style>
  <Style TargetType="TextBlock"><Setter Property="Foreground" Value="{DynamicResource C.Texte}"/><Setter Property="TextWrapping" Value="Wrap"/></Style>
  <Style TargetType="RadioButton"><Setter Property="Foreground" Value="{DynamicResource C.Texte}"/><Setter Property="Margin" Value="0,3"/><Setter Property="FocusVisualStyle" Value="{StaticResource Focus}"/></Style>
  <Style TargetType="CheckBox"><Setter Property="Foreground" Value="{DynamicResource C.Texte}"/><Setter Property="Margin" Value="0,4"/><Setter Property="FocusVisualStyle" Value="{StaticResource Focus}"/></Style>
  <Style TargetType="TextBox"><Setter Property="Background" Value="{DynamicResource C.Surface}"/><Setter Property="Foreground" Value="{DynamicResource C.Texte}"/><Setter Property="CaretBrush" Value="{DynamicResource C.Texte}"/>
    <Setter Property="BorderBrush" Value="{DynamicResource C.BordureForte}"/><Setter Property="Padding" Value="6,4"/><Setter Property="FocusVisualStyle" Value="{StaticResource Focus}"/></Style>
</ResourceDictionary>
""";

    public static void Apply(Application app, string theme)
    {
        Current = theme;
        var file = theme switch { Themes.Dark => "Tokens.Sombre.xaml", Themes.HighContrastLight or Themes.HighContrastDark => "Tokens.ContrasteEleve.xaml", _ => "Tokens.Clair.xaml" };
        app.Resources.MergedDictionaries.Clear();
        using (var fs = File.OpenRead(Path.Combine(AppPaths.Bin, "theme", file))) app.Resources.MergedDictionaries.Add((ResourceDictionary)XamlReader.Load(fs));
        app.Resources.MergedDictionaries.Add((ResourceDictionary)XamlReader.Parse(Styles));
        foreach (Window w in app.Windows) (w as ToolWindow)?.OnTheme();
    }
    public static FontFamily Font(string family) => new(new Uri("file:///" + Path.Combine(AppPaths.Bin, "fonts").Replace('\\', '/') + "/"), "./#" + family + ", Segoe UI");
}

/// <summary>
/// Fenêtre de l'outil : premier niveau, jamais modale, jamais possédée par une fenêtre de l'hôte (F-205, §1.2) ;
/// « garder au premier plan » à la demande.
/// </summary>
internal class ToolWindow : Window
{
    /// <summary>Logo de l'application, à côté de l'exécutable ; absent : icône par défaut, jamais d'échec.</summary>
    protected static class Logo
    {
        public static readonly ImageSource? Icon = Load("omegia.ico"), Big = Load("omegia-144.png");
        private static ImageSource? Load(string f) { try { var i = System.Windows.Media.Imaging.BitmapFrame.Create(new Uri(Path.Combine(AppPaths.Bin, "theme", f)), System.Windows.Media.Imaging.BitmapCreateOptions.None, System.Windows.Media.Imaging.BitmapCacheOption.OnLoad); i.Freeze(); return i; } catch (Exception e) when (e is IOException or NotSupportedException or UriFormatException or UnauthorizedAccessException) { Log.Error("logo", e); return null; } }
    }
    protected readonly Strings S;
    protected readonly DockPanel Dock = new();
    private readonly TextBlock _status = new() { Margin = new Thickness(16, 6, 16, 6) };

    public ToolWindow(Strings s, string title, double w, double h)
    {
        S = s; Icon = Logo.Icon; Title = title + " — " + s["app.name"]; Width = w; Height = h; MinWidth = 420; MinHeight = 320;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        FontFamily = Theme.Font("Atkinson Hyperlegible Next"); FontSize = 14;
        SetResourceReference(BackgroundProperty, "C.Fond");
        var bar = new DockPanel(); bar.SetResourceReference(Panel.BackgroundProperty, "C.Surface");
        var pin = new CheckBox { Content = s["window.pin"], Margin = new Thickness(16, 6, 16, 6) };
        pin.Checked += (_, _) => Topmost = true; pin.Unchecked += (_, _) => Topmost = false;
        DockPanel.SetDock(pin, System.Windows.Controls.Dock.Right); bar.Children.Add(pin); bar.Children.Add(_status);
        AutomationProperties.SetLiveSetting(_status, AutomationLiveSetting.Polite);
        DockPanel.SetDock(bar, System.Windows.Controls.Dock.Bottom); Dock.Children.Add(bar);
        Content = Dock;
        SourceInitialized += (_, _) => OnTheme();
    }
    public void Say(string t) => _status.Text = t;
    /// <summary>Petite barre de pilotage : sans bandeau du bas, sans taille minimale.</summary>
    public void Compact(bool on) { Dock.Children[0].Visibility = on ? Visibility.Collapsed : Visibility.Visible; MinWidth = on ? 200 : 420; MinHeight = on ? 80 : 320; }
    public virtual void OnTheme()
    {
        var h = new WindowInteropHelper(this).Handle; if (h == IntPtr.Zero) return;
        var v = Theme.Dark ? 1 : 0; Native.DwmSetWindowAttribute(h, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, ref v, 4);
    }
    public void Front() { if (!IsVisible) Show(); if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal; Activate(); Native.Front(new WindowInteropHelper(this).Handle); }

    // ---- petites fabriques
    protected StackPanel Body()
    {
        var p = new StackPanel { Margin = new Thickness(24, 16, 24, 16) };
        Dock.Children.Add(new ScrollViewer { Content = p, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Focusable = false });
        return p;
    }
    protected static TextBlock H(string t, double size = 19)
    {
        var b = new TextBlock { Text = t, FontSize = size, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 14, 0, 6) };
        AutomationProperties.SetHeadingLevel(b, size > 20 ? AutomationHeadingLevel.Level1 : AutomationHeadingLevel.Level2); return b;
    }
    protected static TextBlock P(string t) => new() { Text = t, Margin = new Thickness(0, 4, 0, 4) };
    protected static Button B(string t, Action a) { var b = new Button { Content = new TextBlock { Text = t } }; AutomationProperties.SetName(b, t); b.Click += (_, _) => a(); return b; }
    protected static TextBox Field(Panel p, string label, string value)
    {
        var t = new TextBox { Text = value, MaxWidth = 520, HorizontalAlignment = HorizontalAlignment.Left, MinWidth = 260 };
        AutomationProperties.SetName(t, label); p.Children.Add(P(label)); p.Children.Add(t); return t;
    }
    protected static void Radios(Panel p, string title, string current, (string Value, string Label)[] options, Action<string> set)
    {
        p.Children.Add(H(title, 16)); var group = Guid.NewGuid().ToString("N");
        foreach (var (v, l) in options) { var r = new RadioButton { Content = new TextBlock { Text = l }, GroupName = group, IsChecked = v == current }; AutomationProperties.SetName(r, title + " : " + l); r.Checked += (_, _) => set(v); p.Children.Add(r); }
    }
    protected static void Check(Panel p, string label, bool v, Action<bool> set)
    { var c = new CheckBox { Content = new TextBlock { Text = label }, IsChecked = v }; AutomationProperties.SetName(c, label); c.Checked += (_, _) => set(true); c.Unchecked += (_, _) => set(false); p.Children.Add(c); }
}

/// <summary>Fenêtre composée d'un contenu décrit par l'appelant (accueil, préférences, module, historique, réassociation, aide).</summary>
internal sealed class PanelWindow : ToolWindow
{
    private readonly StackPanel _p; private readonly Action<PanelWindow> _fill; private readonly bool _brand;
    public PanelWindow(Strings s, string title, Action<PanelWindow> fill, double w = 640, double h = 640, bool brand = false) : base(s, title, w, h) { _p = Body(); _fill = fill; _brand = brand; Refresh(); }
    public void Refresh() { _p.Children.Clear(); if (_brand && Logo.Big != null) { var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 4, 0, 4) }; row.Children.Add(new Image { Source = Logo.Big, Width = 56, Height = 56, Margin = new Thickness(0, 0, 14, 0) }); var name = H(S["app.name"], 28); name.VerticalAlignment = VerticalAlignment.Center; name.Margin = new Thickness(0); row.Children.Add(name); _p.Children.Add(row); } else _p.Children.Add(H(Title.Split(" — ")[0], 23)); _fill(this); }
    public void Text(string t) => _p.Children.Add(P(t));
    public void Heading(string t) => _p.Children.Add(H(t));
    public Button Action(string t, Action a, bool enabled = true) { var b = B(t, a); b.IsEnabled = enabled; _p.Children.Add(b); return b; }
    public TextBox Input(string label, string value) => Field(_p, label, value);
    public void Choice(string t, string cur, (string, string)[] o, Action<string> set) => Radios(_p, t, cur, o, set);
    public void Toggle(string t, bool v, Action<bool> set) => Check(_p, t, v, set);
}

/// <summary>
/// Écran riche dans WebView2 : une seule origine locale (LocalRouter), toute autre requête refusée (F-193) ; accélérateurs du
/// navigateur, menu contextuel et outils de développement coupés (jury T-4) ; notifications rendues dans la page (T-3).
/// </summary>
internal sealed class WebWindow : ToolWindow
{
    private static Task<CoreWebView2Environment>? _env;
    public static Task<CoreWebView2Environment> Env() => _env ??= CoreWebView2Environment.CreateAsync(null, Path.Combine(AppPaths.Root, "webview2"), new CoreWebView2EnvironmentOptions("--disable-background-networking --disable-component-update --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"));

    private readonly WebView2 _view = new();
    /// <summary>Processus du moteur web de cette fenêtre (ses fenêtres de service lui appartiennent).</summary>
    public uint? BrowserPid { get { try { return _view.CoreWebView2?.BrowserProcessId; } catch (InvalidOperationException) { return null; } } }
    private readonly LocalRouter _router = new();
    private readonly string _path;
    private readonly List<JsonObject> _early = new();
    private bool _ready;
    public event Action<JsonObject>? Message;
    /// <summary>La page ne répond plus ou s'est arrêtée ; sans abonné, elle est simplement rechargée.</summary>
    public event Action? Crashed;

    public WebWindow(Strings s, string title, string path, string? moduleDir, double w = 1180, double h = 780) : base(s, title, w, h)
    {
        _path = path;
        _router.Map("ui", AppPaths.Web("app-ui")); _router.Map("sim", AppPaths.Web("lms-sim"));
        if (moduleDir != null) _router.Map("module", moduleDir);
        AutomationProperties.SetName(_view, title);
        Dock.Children.Add(_view);
        Loaded += async (_, _) => { try { await Init(); } catch (Exception e) { Log.Error("webview2", e); Say(S["error.generic", ("e", e.GetType().Name)]); } };
        Closed += (_, _) => _view.Dispose();
    }

    private async Task Init()
    {
        await _view.EnsureCoreWebView2Async(await Env());
        var core = _view.CoreWebView2; var set = core.Settings;
        set.AreBrowserAcceleratorKeysEnabled = false; set.AreDefaultContextMenusEnabled = false; set.AreDevToolsEnabled = false;
        set.IsStatusBarEnabled = false; set.IsReputationCheckingRequired = false; set.IsPasswordAutosaveEnabled = false; set.IsGeneralAutofillEnabled = false;
        OnTheme();
        // « All » : sans lui, les fichiers demandés depuis un cadre isolé (contenu web, F-062) échappent à l'application, donc au refus du réseau.
        try { core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All); }
        catch (Exception e) when (e is NotImplementedException or InvalidCastException or MissingMethodException) { Log.Error("webview2 ancien : filtre réduit", e); core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All); }
        core.WebResourceRequested += (_, e) =>
        {
            if (e.Request.Uri.StartsWith("data:", StringComparison.Ordinal) || e.Request.Uri.StartsWith("blob:", StringComparison.Ordinal)) return;
            var range = e.Request.Headers.Contains("Range") ? e.Request.Headers.GetHeader("Range") : null;
            if (e.ResourceContext == CoreWebView2WebResourceContext.Document && Uri.TryCreate(e.Request.Uri, UriKind.Absolute, out var far) && far.Host != LocalRouter.Host && far.Scheme is "http" or "https")
            {
                // page en ligne posée sur une diapositive : annoncée, jamais chargée depuis l'outil (F-193)
                var html = "<!DOCTYPE html><meta charset=utf-8><body style='font:16px sans-serif;display:grid;place-content:center;height:90vh;margin:0 24px;text-align:center'><p><b>" + System.Net.WebUtility.HtmlEncode(far.Host) + "</b></p><p>" + System.Net.WebUtility.HtmlEncode(S["web.preview"]) + "</p>";
                e.Response = core.Environment.CreateWebResourceResponse(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(html)), 200, "OK", "Content-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'"); return;
            }
            LocalResponse r;
            try { r = _router.Handle(e.Request.Uri, range); } catch (IOException) { r = new LocalResponse(500, "Error", Array.Empty<byte>(), ""); }
            e.Response = core.Environment.CreateWebResourceResponse(new MemoryStream(r.Body), r.Status, r.Reason, r.Headers);
        };
        core.NavigationStarting += (_, e) => { if (!e.Uri.StartsWith(LocalRouter.Origin + "/", StringComparison.Ordinal)) e.Cancel = true; };
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true; // lien externe du module essayé : navigateur de l'utilisateur, après son clic seulement
            if (e.IsUserInitiated && Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) && u.Host != LocalRouter.Host && u.Scheme is "http" or "https" or "mailto") Native.Open(e.Uri);
        };
        core.WebMessageReceived += (_, e) =>
        {
            if (!e.Source.StartsWith(LocalRouter.Origin + "/ui/", StringComparison.Ordinal)) return;
            if (JsonNode.Parse(e.WebMessageAsJson) is not JsonObject m) return;
            if ((string?)m["type"] == "ready") { _ready = true; foreach (var x in _early) core.PostWebMessageAsJson(x.ToJsonString()); _early.Clear(); }
            Message?.Invoke(m);
        };
        // Micro : seulement pour l'éditeur (/ui/), sur action de l'auteur ; toute autre demande de la page est refusée.
        // aperçu en plein écran : la fenêtre suit, puis retrouve sa taille
        (WindowStyle, WindowState, ResizeMode)? was = null; core.ContainsFullScreenElementChanged += (_, _) => { if (core.ContainsFullScreenElement) { was ??= (WindowStyle, WindowState, ResizeMode); WindowState = WindowState.Normal; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; WindowState = WindowState.Maximized; } else if (was is { } x) { was = null; WindowState = WindowState.Normal; WindowStyle = x.Item1; ResizeMode = x.Item3; WindowState = x.Item2; } };
        core.PermissionRequested += (_, e) => { e.Handled = true; e.State = (e.PermissionKind == CoreWebView2PermissionKind.Microphone && (e.IsUserInitiated || DateTime.UtcNow < _micUntil) || e.PermissionKind == CoreWebView2PermissionKind.Camera && _path.StartsWith("/ui/narration.", StringComparison.Ordinal) || e.PermissionKind is CoreWebView2PermissionKind.Camera or CoreWebView2PermissionKind.Microphone && _path.StartsWith("/ui/video.", StringComparison.Ordinal)) && e.Uri.StartsWith(LocalRouter.Origin + "/", StringComparison.Ordinal) && (_path.StartsWith("/ui/quiz.", StringComparison.Ordinal) || _path.StartsWith("/ui/narration.", StringComparison.Ordinal) || _path.StartsWith("/ui/video.", StringComparison.Ordinal)) ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny; };
        core.ProcessFailed += (_, e) => { Log.Write("webview2 : processus " + e.ProcessFailedKind); if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.GpuProcessExited or CoreWebView2ProcessFailedKind.UtilityProcessExited or CoreWebView2ProcessFailedKind.FrameRenderProcessExited) return; _ready = false; if (Crashed != null) { Dispatcher.InvokeAsync(() => Crashed?.Invoke()); return; } if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) core.Reload(); };
        core.Navigate(LocalRouter.Origin + _path);
    }

    private DateTime _micUntil;
    /// <summary>« Enregistrer la voix » cliqué dans le ruban : ce clic vaut action de l'auteur pour le micro, pendant une minute.</summary>
    public void AllowMicOnce() => _micUntil = DateTime.UtcNow.AddMinutes(1);

    /// <summary>Dossier servi sous /préfixe/ (médias du quiz en cours).</summary>
    public void Map(string prefix, string dir) => _router.Map(prefix, dir);
    /// <summary>Commande du protocole de pilotage du moteur web (captures, taille de page).</summary>
    public async Task<JsonNode?> Cdp(string method, JsonObject args) { if (_view.CoreWebView2 is not { } c) throw new InvalidOperationException("moteur web pas encore prêt"); return JsonNode.Parse(await c.CallDevToolsProtocolMethodAsync(method, args.ToJsonString())); }
    /// <summary>Évalue une expression dans la page et attend sa promesse.</summary>
    public async Task<JsonNode?> Evaluate(string expression)
    {
        var r = await Cdp("Runtime.evaluate", new JsonObject { ["expression"] = expression, ["awaitPromise"] = true, ["returnByValue"] = true });
        if (r?["exceptionDetails"] is { } e) throw new InvalidOperationException((string?)e["exception"]?["description"] ?? (string?)e["text"] ?? "erreur de la page"); return r?["result"]?["value"];
    }
    /// <summary>Page courante imprimée en PDF (A4, règles d'impression de la page).</summary>
    public async Task<bool> PrintPdf(string file)
    {
        var p = _view.CoreWebView2.Environment.CreatePrintSettings();
        (p.PageWidth, p.PageHeight, p.MarginTop, p.MarginBottom, p.MarginLeft, p.MarginRight) = (8.27, 11.69, .6, .6, .6, .6);
        p.ShouldPrintBackgrounds = false; p.ShouldPrintHeaderAndFooter = false;
        return await _view.CoreWebView2.PrintToPdfAsync(file, p);
    }

    public void Post(JsonObject m) => Dispatcher.InvokeAsync(() => { if (_ready) _view.CoreWebView2.PostWebMessageAsJson(m.ToJsonString()); else _early.Add((JsonObject)m.DeepClone()); });
    public override void OnTheme()
    {
        base.OnTheme();
        if (_view?.CoreWebView2 is { } c) c.Profile.PreferredColorScheme = Theme.Dark ? CoreWebView2PreferredColorScheme.Dark : CoreWebView2PreferredColorScheme.Light;
    }
}
