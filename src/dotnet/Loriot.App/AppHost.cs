using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using Loriot.App.Core;
using Loriot.App.Ui;
using Loriot.Convert.Fallback;
using Loriot.HostBridge;
using Loriot.Ipc;
using Loriot.Model;
using Loriot.Project;
using Loriot.Publish.Module;
using Theme = Loriot.App.Ui.Theme;

namespace Loriot.App;

/// <summary>Liaison avec une instance de l'hôte (une par complément connecté).</summary>
internal sealed class HostLink
{
    public required IpcServerSession Session { get; init; }
    public required HostHello Hello { get; init; }
    public HostTracker Tracker { get; } = new();
    public RibbonStateBuilder Ribbon { get; } = new();
    public HostGatewayCore Gateway { get; }
    public string? RawName;
    public Task LastPush = Task.CompletedTask;
    private object? _app;

    public HostLink(HostHello hello, Action<HostWriteAnnouncement> announce)
    {
        var c = new ReflectionComInvoker();
        object App() => _app ??= HostLocator.Find(hello.Pid, c) ?? throw new InvalidOperationException("hôte introuvable");
        var guard = new Win32HostGuard(hello.Pid, () => _app, c);
        Gateway = new HostGatewayCore(c, App, () => RawName ?? "", guard.Check, new DedicatedWorker(true, onStart: MessageFilter.Register), announce, Log.Write);
    }
}

/// <summary>
/// Cœur de l'application : canal, ruban, projet courant, conversion, fenêtres. Tout l'état est tenu sur le fil d'interface ;
/// les appels à l'hôte passent par le fil STA de chaque liaison ; conversion et publication en tâche de fond.
/// </summary>
internal sealed partial class AppHost : IAppHandlers
{
    private readonly Application _wpf;
    private readonly Dispatcher _ui;
    private readonly CancellationTokenSource _cts = new();
    private readonly ProjectStore _store = new(AppPaths.Root);
    private readonly Preferences _prefs = Preferences.Load(AppPaths.Root);
    private readonly List<HostLink> _links = new();
    private readonly Dictionary<string, ToolWindow> _windows = new(StringComparer.Ordinal);
    private readonly DispatcherTimer _autosave = new();
    private readonly bool _safe;
    private Strings _s;
    private HostLink? _link;
    private ProjectSession? _session;
    private SettingsPageController? _settings;
    private ConversionPipeline? _pipe;
    private ConversionOutput? _conv;
    private FallbackQueue? _fallback;
    private bool _converting;
    private string _device = "desktop";
    private string _theme = Themes.Light;
    private readonly Dictionary<long, string> _light = new();

    public AppHost(Application wpf, bool safeMode)
    {
        _wpf = wpf; _ui = wpf.Dispatcher; _safe = safeMode;
        _s = Strings.For(Strings.Resolve(_prefs.Language, System.Globalization.CultureInfo.CurrentUICulture.LCID));
    }

    public void Start(bool showHome)
    {
        RefreshTheme();
        Microsoft.Win32.SystemEvents.UserPreferenceChanged += (_, _) => _ui.InvokeAsync(RefreshTheme);
        new IpcListener(this).Start(_cts.Token);
        _autosave.Interval = TimeSpan.FromMinutes(_prefs.AutosaveMinutes);
        _autosave.Tick += (_, _) => Guard("autosauvegarde", () => _session?.AutosaveTick(_s.Lang == "fr" ? "sauvegarde automatique" : "autosave"));
        _autosave.Start();
        _ = Run("préchauffage", async () => await WebWindow.Env()); // objectif « fenêtre < 1 s »
        if (showHome || _safe) { ShowHome(); if (_prefs.Tutorial && !_safe) ShowTutorial(); }
    }

    public void Stop()
    {
        Guard("fermeture", () => _session?.Dispose());
        _cts.Cancel();
        try { File.Delete(SessionFile.PathIn(AppPaths.LocalAppData)); } catch (IOException) { }
    }

    // ------------------------------------------------------------------ outils
    private void Guard(string where, Action a) { try { a(); } catch (Exception e) when (e is not OutOfMemoryException) { Log.Error(where, e); Tell(_s["error.generic", ("e", e.GetType().Name)]); } }
    private async Task Run(string where, Func<Task> a) { try { await a(); } catch (OperationCanceledException) { } catch (Exception e) when (e is not OutOfMemoryException) { Log.Error(where, e); Tell(_s["error.generic", ("e", e.GetType().Name)]); } }
    private void Tell(string t) { var any = _windows.Values.Any(w => w.IsActive); foreach (var w in _windows.Values) if (w.IsActive || !any) w.Say(t); if (_windows.Count == 0) { ShowHome(); _windows["home"].Say(t); } }

    private void RefreshTheme()
    {
        var hc = SystemParameters.HighContrast; var b = SystemColors.ControlColor;
        var darkBg = 0.2126 * b.R + 0.7152 * b.G + 0.0722 * b.B < 128;
        var o = JsonNode.Parse(File.ReadAllText(Path.Combine(AppPaths.Bin, "host-theme.json")))!;
        var map = o["map"]!.AsObject().ToDictionary(k => int.Parse(k.Key), k => (string)k.Value!);
        _theme = OfficeTheme.Read(new OfficeTheme.Table((string)o["valueName"]!, map), hc, darkBg);
        Theme.Apply(_wpf, _theme); PushRibbon();
    }

    private T Window<T>(string key, Func<T> make) where T : ToolWindow
    {
        if (_windows.TryGetValue(key, out var w)) { w.Front(); return (T)w; }
        var n = make(); _windows[key] = n; n.Closed += (_, _) => { _windows.Remove(key); if (_windows.Count == 0 && _links.Count == 0) _wpf.Shutdown(); }; n.Front(); return n;
    }

    private void PushRibbon()
    {
        if (_link == null) return;
        var nav = (string?)_session?.Document.Course["navigation"] ?? "free";
        var ctx = new AppRibbonContext(_link.Tracker.Presentation != null, _link.Tracker.ReadOnly, nav, _conv == null ? null : ConversionPipeline.Counts(_conv.Report), _device, _theme);
        var st = _link.Ribbon.Diff(ctx, _s); if (st == null) return;
        // Envois chaînés : deux `ui.state` successifs ne doivent jamais se doubler (sinon le ruban garde un état périmé).
        var session = _link.Session; var before = _link.LastPush;
        _link.LastPush = Task.Run(async () => { await before; try { await session.PushUiState(st); } catch (Exception e) when (e is IOException or ObjectDisposedException) { } });
    }

    // ------------------------------------------------------------------ canal (fils d'arrière-plan → fil d'interface)
    public void OnHello(HostHello h, IpcServerSession s) => _ui.InvokeAsync(() => Guard("hello", () =>
    {
        var l = new HostLink(h, OnWrite) { Session = s, Hello = h };
        l.Gateway.BusyChanged += b => _ui.InvokeAsync(() => { if (b != HostBusyReason.None) foreach (var w in _windows.Values) w.Say(_s["ribbon.tip.hostBusy", ("reason", b)]); });
        l.Tracker.SlideListChanged += ids => { if (l == _link) { _settings?.OnHostSlides(ids); PushScenario(); } };
        l.Tracker.SlideLeft += id => _ = Run("empreinte", () => CheckSlide(l, id));
        l.Tracker.PresentationClosing += _ => { if (_imports.Count > 0) return; Guard("enregistrement", () => _session?.AutosaveTick()); };
        _links.Add(l); _link = l;
        _s = Strings.For(Strings.Resolve(_prefs.Language, h.HostUiLcid));
        PushRibbon();
    }));

    public void OnHostEvent(HostEvent e, IpcServerSession s) => _ui.InvokeAsync(() => Guard("événement", () =>
    {
        var l = _links.FirstOrDefault(x => x.Session == s); if (l == null) return;
        if (e.PresentationFullName.Length > 0) l.RawName = e.PresentationFullName;
        if (!l.Tracker.Apply(e)) return;
        _link = l;
        // annoncé quand la présentation de l'auteur est vraiment partie, pas quand une copie sans fenêtre se ferme
        if (l.Tracker.Presentation == null) { var had = _session != null; CloseProject(); if (had) foreach (var w in _windows.Values) w.Say(_s["host.closing"]); } else OpenExisting();
        PushRibbon();
    }));

    public void OnDisconnected(IpcServerSession s) => _ui.InvokeAsync(() =>
    {
        var l = _links.FirstOrDefault(x => x.Session == s); if (l == null) return;
        l.Gateway.Dispose(); _links.Remove(l);
        if (_link == l) { Guard("enregistrement", () => _session?.AutosaveTick()); _link = _links.LastOrDefault(); }
        if (_links.Count == 0 && _windows.Count == 0) _wpf.Shutdown();
    });

    public void OnCommand(UiCommand c, IpcServerSession s) => _ui.InvokeAsync(() =>
    {
        _link = _links.FirstOrDefault(x => x.Session == s) ?? _link;
        if (_link != null && c.PresentationFullName.Length > 0) _link.RawName = c.PresentationFullName;
        _ = Run("commande " + c.CommandId, () => Command(c));
    });

    private void OnWrite(HostWriteAnnouncement a) => _ui.InvokeAsync(() =>
    {
        var key = a.Status switch { WriteStatus.Written => "host.write.written", WriteStatus.Queued => "host.write.queued", _ => "host.write.refused" };
        foreach (var w in _windows.Values) w.Say(_s[key, ("what", _s["host.write." + a.Kind]), ("reason", a.Reason ?? "")]);
    });

    // ------------------------------------------------------------------ projet
    private string? LocalPresentation() => _link?.RawName is { Length: > 0 } n ? CloudPath.Resolve(n, OneDriveMounts.Read(), File.Exists) : null;

    /// <summary>Ouvre le projet s'il existe déjà ; n'écrit rien pour une présentation inconnue.</summary>
    private void OpenExisting()
    {
        var p = LocalPresentation();
        if (p == null || !File.Exists(p)) { if (_session != null) CloseProject(); return; }
        if (_session != null && string.Equals(_session.PresentationPath, p, StringComparison.OrdinalIgnoreCase)) return;
        CloseProject();
        if (Directory.Exists(ProjectStore.DataDirFor(p))) Adopt(_store.Open(p, CustomXmlLink.ReadProjectId(p, new SystemAttributesProbe())), p);
    }

    private void Adopt(OpenResult r, string p)
    {
        if (r.Session != null) Use(r.Session); if (r.StaleLink) _ = Run("lien du projet", WriteLink);
        foreach (var w in r.Warnings)
        {
            var t = w.Kind switch
            {
                WarningKind.ConflictCopy => _s["store.conflict", ("file", Path.GetFileName(w.Detail))], WarningKind.CloudOnly or WarningKind.OfflineFile => _s["store.cloudOnly", ("file", Path.GetFileName(w.Detail))],
                WarningKind.NewerVersionReadOnly => _s["store.newer", ("v", w.Detail)], WarningKind.AttachmentCopy => _s["store.attachment"],
                WarningKind.UncleanShutdown or WarningKind.CorruptRestored => _s["recovery.unclean"], _ => null,
            };
            if (t != null) Tell(t);
        }
        if (r.Situation == OpenSituation.Locked) Tell(_s["store.locked", ("machine", r.Holder?.Machine ?? "?"), ("at", r.Holder?.At.LocalDateTime.ToString("g") ?? "?")]);
        if (r.Situation is OpenSituation.DataElsewhere or OpenSituation.CopiedPresentation or OpenSituation.DataMissing) ShowReassociation(r, p);
    }

    private void Use(ProjectSession s)
    {
        _session = s; s.History.QuotaBytes = _prefs.HistoryQuotaMb * 1024L * 1024;
        _pipe = new ConversionPipeline(Path.Combine(AppPaths.Bin, "tables", "presets.csv"), AppPaths.Cache); _conv = null; _light.Clear();
        _settings = new SettingsPageController(s.Document, () => _conv?.Model, _s) { ContentDir = s.DataDir };
        _settings.Changed += PushRibbon;
        if (_link is { } l)
        {
            // Pas de décodeur vidéo sur le poste en L1 : la file reste inactive et le rapport dit « non pris en charge ».
            _fallback = new FallbackQueue(l.Gateway, null, Path.Combine(_pipe.CacheDir(s.Document.ProjectId), "repli"));
            if (l.Tracker.SlideIds.Count > 0) _settings.OnHostSlides(l.Tracker.SlideIds);
        }
        _prefs.Touch(s.PresentationPath); Guard("préférences", () => _prefs.Save(AppPaths.Root));
        PushRibbon();
    }

    private void CloseProject()
    {
        if (_session == null) return;
        SaveQuizDrafts(); SaveNarrationDraft();
        foreach (var k in new[] { "comments", "settings", "publish", "preview", "logic", "scenario", "look", "fidelity", "module", "history", "docs", "web", "people", "alt" }) if (_windows.TryGetValue(k, out var w)) w.Close();
        Guard("fermeture du projet", () => _session.Dispose());
        _session = null; _settings = null; _conv = null; _pipe = null; _fallback = null;
    }

    /// <summary>Projet requis par une commande : ouvert, ou créé à cette première action (partie XML personnalisée écrite dans l'hôte).</summary>
    private async Task<bool> Need()
    {
        _resume = _current; OpenExisting();
        if (_session != null) { _resume = null; return true; }
        var p = LocalPresentation();
        if (p == null || !File.Exists(p)) { _resume = null; Tell(_s[_link?.RawName?.StartsWith("http", StringComparison.OrdinalIgnoreCase) == true ? "error.cloudPath" : "error.saveFirst"]); return false; }
        var r = _store.Open(p, CustomXmlLink.ReadProjectId(p, new SystemAttributesProbe()));
        if (r.Situation != OpenSituation.NoProject) { Adopt(r, p); if (_session != null) _resume = null; return _session != null; }
        _resume = null; await CreateProject(p); return true;
    }

    /// <summary>Pourquoi `Need` a échoué : une question sur le projet attend dans sa propre fenêtre, ou la présentation n'est pas enregistrée.</summary>
    private string NeedReason() => _s[_resume != null ? "error.projectFirst" : "error.saveFirst"];

    private async Task CreateProject(string p)
    {
        Use(_store.Create(p, Path.GetFileNameWithoutExtension(p), _s.Lang));
        await WriteLink();
    }
    /// <summary>Identifiant du projet inscrit dans la présentation ouverte.</summary>
    private async Task WriteLink()
    {
        if (_link is { Tracker.ReadOnly: false } l) await l.Gateway.WriteCustomXmlPartAsync(CustomXmlLink.BuildPart(_session!.Document.ProjectId, Path.GetFileName(_session.DataDir)), _cts.Token);
    }

    // ------------------------------------------------------------------ conversion
    /// <summary>Copie de la présentation telle qu'elle est à l'écran, modifications non enregistrées comprises.</summary>
    private async Task CopyPresentation(ProjectSession session, HostLink? link, string copy)
    {
        var saved = link == null || await link.Gateway.IsSavedAsync(_cts.Token); if (await Task.Run(() => ConversionPipeline.TryCopyFromDisk(session.PresentationPath, copy, saved, new SystemAttributesProbe()))) return;
        if (link == null) throw new InvalidOperationException(_s["error.noHost"]); Directory.CreateDirectory(Path.GetDirectoryName(copy)!); await link.Gateway.SaveCopyAsAsync(copy, _cts.Token); // N3-b : action explicite de l'auteur
    }
    private async Task<bool> Convert()
    {
        if (_converting || _session == null || _pipe == null) return _conv != null;
        _converting = true;
        try
        {
            Post("preview", new JsonObject { ["type"] = "converting" }); foreach (var k in new[] { "logic", "scenario", "look", "web" }) Post(k, new JsonObject { ["type"] = "converting" });
            var (session, pipe, link) = (_session, _pipe, _link);
            var id = session.Document.ProjectId; var copy = Path.Combine(pipe.CacheDir(id), "travail.pptx");
            HostBridge.OmSnapshot? om = null;
            if (link != null) { om = await link.Gateway.ReadAsync(null, _cts.Token); }
            await CopyPresentation(session, link, copy);
            var conv = await Task.Run(() => pipe.Run(copy, id, om));
            if (_session != session) return false;
            _conv = conv; _light.Clear();
            _settings?.OnHostSlides(conv.Typed.Slides.Select(s => long.Parse(s.Key[1..], System.Globalization.CultureInfo.InvariantCulture)).ToList());
            if (_fallback is { Available: true } q) { q.Enqueue(FallbackPlanner.Plan(conv.Typed, new HashSet<string>())); _ = Run("repli", () => q.RunAsync(copy, _cts.Token)); }
            PushRibbon(); PostReport(); return true;
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            Log.Error("conversion", e); foreach (var k in new[] { "preview", "logic", "scenario", "look", "web" }) Post(k, new JsonObject { ["type"] = "error", ["detail"] = e.GetType().Name });
            Tell(_s["error.generic", ("e", e.GetType().Name)]); return false;
        }
        finally { _converting = false; }
    }

    private async Task CheckSlide(HostLink l, long left)
    {
        // N2 : empreinte de la diapositive quittée comparée à celle relevée à son arrivée.
        var active = l.Tracker.Selection.FirstOrDefault();
        var ids = new List<long> { left }; if (active != 0 && active != left) ids.Add(active);
        foreach (var f in await l.Gateway.LightFingerprintsAsync(ids, _cts.Token))
        {
            if (f.SlideId == left && _light.TryGetValue(left, out var old) && old != f.Hash)
            {
                var n = l.Tracker.SlideIds.ToList().IndexOf(left) + 1;
                _settings?.Notify(new Notice("settings.slideChanged", new Dictionary<string, object> { ["n"] = n }));
                Post("preview", new JsonObject { ["type"] = "stale" }); foreach (var k in new[] { "logic", "scenario", "look", "web" }) Post(k, new JsonObject { ["type"] = "stale" });
            }
            _light[f.SlideId] = f.Hash;
        }
    }

    private void Post(string window, JsonObject m) { if (_windows.TryGetValue(window, out var w)) (w as WebWindow)?.Post(m); }
    private void PostReport() { if (_conv != null) Post("fidelity", new JsonObject { ["type"] = "report", ["report"] = JsonNode.Parse(ModelJson.Serialize(_conv.Report)) }); }

    // ------------------------------------------------------------------ commandes
    /// <summary>Commande en cours, reprise d'elle-même une fois le projet retrouvé, dupliqué ou créé (l'auteur ne reclique pas).</summary>
    private UiCommand? _current, _resume;
    private void Resume() { if (_resume is { } c) { _resume = null; _ = Run("reprise " + c.CommandId, () => Command(c)); } }

    private async Task Command(UiCommand c)
    {
        _current = c; if (_link?.Tracker is { } tk && c.ActiveSlideId > 0 && string.Equals(tk.Presentation, c.PresentationFullName, StringComparison.OrdinalIgnoreCase)) tk.Select(c.SelectedSlideIds, c.ActiveSlideId);
        switch (c.CommandId)
        {
            case "cmdHome": ShowHome(); break;
            case "cmdPreferences": ShowPreferences(); break;
            case "cmdAssistant": if (_link != null) OpenExisting(); OpenAssistant(); break;
            case "cmdHelp": ShowHelp(); break;
            case "cmdProjectImport": ImportArchive(); break;
            case "tglDeviceDesktop": SetDevice("desktop"); break;
            case "tglDeviceTablet": SetDevice("tablet"); break;
            case "tglDevicePhone": SetDevice("phone"); break;
            default:
                if (!await Need()) return;
                switch (c.CommandId)
                {
                    case "cmdSlideSettings":
                        ShowSettings();
                        if (_conv == null && await Convert()) _settings?.Push(); // titres et avancement de PowerPoint
                        break;
                    case "cmdModuleSettings": case "cmdNavigationType": ShowModule(); break;
                    case "cmdPreview": case "cmdPreviewAll": await Preview(null, null); break;
                    case "cmdPreviewFromCurrent": await Preview(null, c.ActiveSlideId); break;
                    case "cmdPreviewSelection": await Preview(c.SelectedSlideIds.Select(ProjectDocument.SlideKey).ToList(), null); break;
                    case "cmdFidelity": await ShowFidelity(); break;
                    case "cmdSkin": await ShowLook(); break;
                    case "cmdAltText": await ShowAlt(c.ActiveSlideId); break;
                    case "cmdReview": ShowComments(); break;
                    case "cmdResources": ShowResources(); break;
                    case "cmdReading": await ShowReading(c.ActiveSlideId); break;
                    case "cmdSpeakers": await ShowPeople(); break;
                    case "cmdDocuments": ShowDocs(); break;
                    case "cmdWebPage": await ShowWeb(c.ActiveSlideId); break;
                    case "cmdLogic": await ShowLogic(null); break;
                    case "cmdScenario": await ShowScenario(); break;
                    case "cmdCheck": await ShowPublish(true); break;
                    case "cmdPublish": await ShowPublish(false); break;
                    case "cmdCourseVideo": await OpenCourseVideo(); break;
                    case "cmdTranslate": ShowTranslate(); break;
                    case "cmdNarration": case "cmdSubtitles": await OpenNarration(c.ActiveSlideId, null); break;
                    case "cmdRecordVoice": await OpenNarration(c.ActiveSlideId, "rec"); break;
                    case "cmdTts": await OpenNarration(c.ActiveSlideId, "tts"); break;
                    case "cmdQuiz": OpenSlideContent(c.ActiveSlideId, ContentKind.Quiz); break;
                    case "cmdDialogue": OpenSlideContent(c.ActiveSlideId, ContentKind.Dialogue); break;
                    case "cmdActivity": OpenSlideContent(c.ActiveSlideId, ContentKind.Activity); break;
                    case "cmdBook": OpenSlideContent(c.ActiveSlideId, ContentKind.Book); break;
                    case "cmdCapture": await OpenVideo(c.ActiveSlideId, null); break;
                    case "cmdAttach": ShowAttach(c.ActiveSlideId); break;
                    case "cmdProjectExport": ExportArchive(); break;
                    case "cmdProjectHistory": ShowHistory(); break;
                }
                break;
        }
    }

    private void SetDevice(string d) { _device = d; PushRibbon(); Post("preview", new JsonObject { ["type"] = "device", ["device"] = d }); }

    private async Task Goto(string? slideKey, long? shape)
    {
        if (_link == null || slideKey == null || !long.TryParse(slideKey.TrimStart('s'), out var id)) { Tell(_s["error.noHost"]); return; }
        var r = shape is > 0 ? await _link.Gateway.SelectShapeAsync(id, (int)shape, _cts.Token) : await _link.Gateway.GotoSlideAsync(id, _cts.Token);
        if (r.Status == WriteStatus.Written) Native.Front(HostWindows.Of(_link.Hello.Pid).FirstOrDefault()); else Tell(_s["error.generic", ("e", r.Reason ?? "")]);
    }

    private string Page(string p) => $"/ui/{p}.{_s.Lang}.html";

    private void ShowSettings()
    {
        var ctl = _settings!;
        Window("settings", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdSlideSettings"], Page("settings"), null);
            void Send(JsonObject m) => w.Post(m);
            ctl.Post += Send; w.Closed += (_, _) => ctl.Post -= Send;
            w.Message += m => Guard("réglages", () => { ctl.Handle(m); PushRibbon(); });
            return w;
        });
    }

    private async Task Preview(IReadOnlyList<string>? only, long? from)
    {
        var dir = Path.Combine(_pipe!.CacheDir(_session!.Document.ProjectId), "apercu");
        Window("preview", () =>
        {
            var w = new WebWindow(_s, _s["preview.title"], Page("preview"), dir);
            w.Post(new JsonObject { ["type"] = "device", ["device"] = _device });
            w.Message += m => _ = Run("aperçu", async () =>
            {
                switch ((string?)m["type"])
                {
                    case "refresh": await BuildPreview(dir, only, (string?)m["slide"]); break;
                    case "goto": await Goto((string?)m["slide"], null); break;
                    case "device": _device = (string?)m["device"] ?? _device; PushRibbon(); break;
                    case "open": await ShowFidelity(); break;
                }
            });
            return w;
        });
        await BuildPreview(dir, only, from is > 0 ? ProjectDocument.SlideKey(from.Value) : null);
    }

    private async Task BuildPreview(string dir, IReadOnlyList<string>? only, string? start, string window = "preview")
    {
        if (!await Convert() || _conv == null || _session == null) return;
        var conv = _conv; var doc = ProjectDocument.Parse(_session.Document.ToBytes()); doc.Course["resume"] = "off";
        await Task.Run(() => new ModulePublisher(ConversionPipeline.Scene(conv)).Publish(conv.Model, doc, new PublishOptions { OutputDir = dir, RuntimeDir = AppPaths.Web("player-runtime"), SlideSelection = only, PresentationDir = Path.GetDirectoryName(_session.PresentationPath), ContentDir = _session.DataDir }, _cts.Token));
        Post(window, new JsonObject { ["type"] = "preview", ["reconverted"] = conv.Reconverted.Count, ["start"] = start });
    }

    private async Task ShowFidelity()
    {
        Window("fidelity", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdFidelity"], Page("fidelity"), null, 860, 680);
            w.Message += m => { if ((string?)m["type"] == "goto") _ = Run("sélection", () => Goto((string?)m["slide"], (long?)m["shapeId"])); };
            return w;
        });
        if (_conv == null) await Convert(); else PostReport();
    }

    private async Task ShowPublish(bool check)
    {
        var session = _session!; var presDir = Path.GetDirectoryName(session.PresentationPath)!;
        var root = _prefs.PublishFolder.Length > 0 ? _prefs.PublishFolder : presDir;
        var outDir = Path.Combine(root, Path.GetFileNameWithoutExtension(session.PresentationPath) + " - module");
        Window("publish", () =>
        {
            var ctl = new PublishPageController(() => _conv?.Model, session.Document, new LateScene(() => _conv!), AppPaths.Web("player-runtime"), _s.Lang, new WindowsSpellChecker()) { Shrinker = ImageShrinker.For, ContentDir = session.DataDir, Versions = ct => LoadVersions(session.PresentationPath, session.Document, ct) };
            var w = new WebWindow(_s, _s["publish.title"], Page("publish"), null, 900, 760);
            ctl.Post += w.Post; var servers = new ServersController(new ServerBook(AppPaths.Root), _secrets, _s, w.Post);
            w.Post(servers.State()); w.Post(new JsonObject { ["type"] = "init", ["quality"] = (string?)session.Document.Course["quality"], ["title"] = (string?)session.Document.Course["title"], ["outputDir"] = outDir }); w.Post(VersionsMessage(session)); w.Post(ProtectionSettings.State(session.Document));
            w.Message += m => _ = Run("publication", async () =>
            {
                switch ((string?)m["type"])
                {
                    case "check": await Convert(); await ctl.HandleAsync(m, presDir, _cts.Token); break;
                    case "publish": session.RestorePoint(_s["publish.title"]); await Convert(); await ctl.HandleAsync(m, presDir, _cts.Token); break;
                    case "goto": await Goto((string?)m["slide"], ShapeId((string?)m["object"])); break;
                    case "version": case "addVersion": ChangeVersions(session, w, m); break;
                    case "password": case "protect": case "pickMark": ChangeProtection(session, w, m); break;
                    case "server": await servers.HandleAsync(m, ctl.Last?.ModuleDir, ctl.Last?.ZipPath, _cts.Token); break;
                    case "mail": Native.Open("mailto:?subject=" + Uri.EscapeDataString((string?)session.Document.Course["title"] ?? Path.GetFileNameWithoutExtension(session.PresentationPath)) + "&body=" + Uri.EscapeDataString(_s["mail.body", ("link", (string?)m["link"] ?? _s["mail.here"])])); break;
                    case "after": if (ctl.Last != null) await After((string?)m["action"], ctl.Last, w); break;
                }
            });
            return w;
        });
        if (check) { await Convert(); }
    }

    private static long? ShapeId(string? o) { var i = o?.LastIndexOf("/o", StringComparison.Ordinal) ?? -1; return i >= 0 && long.TryParse(o![(i + 2)..], out var v) ? v : null; }

    private async Task After(string? action, PublishResult r, WebWindow w)
    {
        switch (action)
        {
            case "open-folder": Native.Open(r.ModuleDir); break;
            case "launch": Native.Open(Path.Combine(r.ModuleDir, "index.html")); break;
            case "zip":
                var zip = r.ModuleDir + ".zip";
                await Task.Run(() => { File.Delete(zip); System.IO.Compression.ZipFile.CreateFromDirectory(r.ModuleDir, zip); });
                w.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["zip.done", ("file", zip)] }); break;
            case "exe":
                {
                    var exe = r.ModuleDir + ".exe"; w.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["exe.busy"] });
                    try { await Task.Run(() => ExePackage.Build(Path.Combine(AppPaths.Bin, "lanceur", "module.exe"), r.ModuleDir, exe)); w.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["exe.done", ("file", exe)] }); Native.Show(exe); }
                    catch (InvalidDataException) { w.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["exe.big"] }); } break;
                }
            case "sim":
                var std = File.ReadAllText(Path.Combine(r.ModuleDir, "imsmanifest.xml")).Contains("<schemaversion>1.2<", StringComparison.Ordinal) ? "scorm12" : "scorm2004";
                if (_windows.TryGetValue("sim", out var old)) old.Close();
                Window("sim", () => new WebWindow(_s, _s["sim.title"], $"/sim/lms-sim.html?std={std}&module=/module/index.html", r.ModuleDir)); break;
        }
    }

    // ------------------------------------------------------------------ fenêtres WPF
    /// <summary>Guide complet, hors ligne (F-187).</summary>
    private void ShowHelp() => Window("help", () =>
    {
        var w = new WebWindow(_s, _s["help.title"], Page("help"), null, 1100, 780);
        w.Message += m => Guard("aide", () => { switch ((string?)m["type"]) { case "tutorial": ShowTutorial(); break; case "pdf": Native.Open(Path.Combine(AppPaths.Web("app-ui"), "help", _s.Lang == "fr" ? "Guide-Omegia.pdf" : "Omegia-Guide.pdf")); break; case "news": ShowUpdates(); break; case "log": if (File.Exists(Log.File)) Native.Open(Log.File); else w.Say(_s["help.noLog"]); break; } });
        return w;
    });

    /// <summary>Mises à jour signées, à la demande (F-188).</summary>
    private void ShowUpdates()
    {
        var up = new Updates(Path.Combine(AppPaths.Root, "installateurs")); var here = typeof(AppHost).Assembly.GetName().Version ?? new(0, 0); Release? found = null; string? note = null; var busy = false;
        Window("updates", () => new PanelWindow(_s, _s["update.title"], w =>
        {
            void Tell(string t) { note = t; w.Refresh(); }
            void Install(string file) { if (!up.Verify(file)) { Tell(_s["update.refused"]); return; } if (System.Diagnostics.Process.GetProcessesByName("POWERPNT").Length > 0) { Tell(_s["update.ppt"]); return; } Tell(_s["update.start"]); System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file) { UseShellExecute = true }); _wpf.Shutdown(); }
            w.Text(_s["update.now", ("v", here.ToString(3))]); w.Text(_s["update.help"]); if (note != null) w.Text(note);
            if (found is { } f) w.Action(_s["update.get", ("v", f.Version)], () => _ = Run("mise à jour", async () => { if (busy) return; busy = true; try { var last = -1; var file = await up.DownloadAsync(f, new Progress<double>(p => { var k = (int)(p * 100); if (k / 5 != last / 5) { last = k; Tell(_s["update.getting", ("p", k)]); } }), _cts.Token); Install(file); } catch (UpdateException e) { Tell(_s[e.Key]); } finally { busy = false; } }));
            else w.Action(_s["update.search"], () => _ = Run("mise à jour", async () => { if (busy) return; busy = true; Tell(_s["update.searching"]); try { var r = await up.LatestAsync(_cts.Token); if (r != null && Updates.Newer(r.Version, here)) found = r; Tell(r == null ? _s["update.unsigned"] : found != null ? _s["update.found", ("v", r.Version)] : _s["update.none"]); } catch (UpdateException e) { Tell(_s[e.Key]); } finally { busy = false; } }));
            w.Action(_s["update.file"], () => { var d = new Microsoft.Win32.OpenFileDialog { Filter = "Omegia|Omegia-Setup-*.exe" }; if (d.ShowDialog(w) == true) Install(d.FileName); }); w.Text(_s["update.fileHelp"]);
            var old = up.Kept().Where(x => Updates.Newer(here, x.Version)).ToList(); if (old.Count > 0) { w.Heading(_s["update.back"]); foreach (var o in old) w.Action(_s["update.backTo", ("v", o.Version)], () => Install(o.Path)); }
            w.Action(_s["update.page"], () => Native.Open(Updates.Page));
        }, 560, 480));
    }

    /// <summary>Cours d'accueil fait avec Omegia : ouvert au démarrage tant qu'il n'est ni fini ni décoché.</summary>
    private void ShowTutorial() => Window("tutorial", () =>
    {
        var w = new WebWindow(_s, _s["tutorial.title"], Page("tutorial"), AppPaths.Web(_s.Lang == "fr" ? "tutoriel" : "tutorial"), 1180, 820); w.Post(new JsonObject { ["type"] = "init", ["again"] = _prefs.Tutorial });
        w.Message += m => Guard("cours d'accueil", () => { switch ((string?)m["type"]) { case "again": _prefs.Tutorial = (bool?)m["on"] ?? false; _prefs.Save(AppPaths.Root); break; case "help": ShowHelp(); break; case "close": w.Close(); break; } });
        return w;
    });

    private void ShowHome() => Window("home", () => new PanelWindow(_s, _s["home.title"], w =>
    {
        if (_safe) w.Text(_s["recovery.safeMode"]);
        if (_prefs.CorruptBackup != null) w.Text(_s["prefs.corrupt", ("file", _prefs.CorruptBackup)]);
        w.Action(_s["tutorial.open"], ShowTutorial); w.Action(_s["help.title"], ShowHelp); w.Heading(_s["home.create"]);
        var host = OneDriveMounts.HostInstalled();
        foreach (var t in EditorCatalog.Discover(Path.Combine(AppPaths.Bin, "editors"), Loriot.AddIn.RibbonModel.Delivered, _safe))
            w.Action(_s.Lang == "fr" ? t.LabelFr : t.LabelEn, () => { if (t.Id == "course") PickPresentation(w); }, t.Id == "course" && host);
        foreach (var k in ContentKind.All) { w.Action(_s[k.Prop + ".new"], () => Guard("contenu", () => NewStandalone(w, k))); w.Action(_s[k.Prop + ".open"], () => Guard("contenu", () => OpenStandalone(w, k))); }
        w.Action(_s["video.new"], () => _ = Run("vidéo", () => OpenVideo(0, null))); w.Action(_s["video.open"], () => PickVideo(w));
        if (!host) w.Text(_s["home.course.noHost"]);
        w.Action(_s["home.importArchive"], ImportArchive);
        w.Heading(_s["home.recent"]);
        foreach (var gone in _prefs.PruneRecent(File.Exists)) w.Text(_s["home.recent.removed", ("name", Path.GetFileNameWithoutExtension(gone))]);
        if (_prefs.Recent.Count == 0) w.Text(_s["home.empty"]);
        foreach (var r in _prefs.Recent) w.Action(Path.GetFileNameWithoutExtension(r) + " — " + _s["home.open"], () => Guard("ouverture", () => Native.Open(r)), host);
    }, brand: true));

    private void PickPresentation(Window owner)
    {
        var d = new Microsoft.Win32.OpenFileDialog { Filter = "PowerPoint|*.pptx" };
        if (d.ShowDialog(owner) == true) Guard("ouverture", () => Native.Open(d.FileName)); // propriétaire : fenêtre de l'outil (jury M-7)
    }

    private void ShowPreferences() => Window("prefs", () => new PanelWindow(_s, _s["prefs.title"], w =>
    {
        w.Choice(_s["prefs.language"], _prefs.Language, new[] { ("host", _s["prefs.language.host"]), ("fr", _s["prefs.language.fr"]), ("en", _s["prefs.language.en"]) }, v => _prefs.Language = v);
        var auto = w.Input(_s["prefs.autosave"], _prefs.AutosaveMinutes.ToString()); var quota = w.Input(_s["prefs.historyQuota"], _prefs.HistoryQuotaMb.ToString());
        var folder = w.Input(_s["prefs.publishFolder"], _prefs.PublishFolder);
        w.Text(_s["prefs.telemetry"]); w.Action(_s["ai.engineButton"], () => Guard("assistant", () => OpenAssistant("engine")));
        void Save()
        {
            if (int.TryParse(auto.Text, out var a)) _prefs.AutosaveMinutes = Math.Clamp(a, 1, 60);
            if (int.TryParse(quota.Text, out var q)) _prefs.HistoryQuotaMb = Math.Clamp(q, 10, 10_000);
            _prefs.PublishFolder = folder.Text.Trim(); ApplyPrefs(); w.Say(_s["prefs.saved"]);
        }
        w.Action(_s["prefs.save"], () => Guard("préférences", Save));
        w.Action(_s["prefs.export"], () => { var d = new Microsoft.Win32.SaveFileDialog { FileName = "omegia-preferences.json" }; if (d.ShowDialog(w) == true) Guard("export", () => _prefs.Export(d.FileName)); });
        w.Action(_s["prefs.import"], () => { var d = new Microsoft.Win32.OpenFileDialog { Filter = "JSON|*.json" }; if (d.ShowDialog(w) == true) Guard("import", () => { var i = Preferences.Import(d.FileName); (_prefs.Language, _prefs.AutosaveMinutes, _prefs.HistoryQuotaMb, _prefs.PublishFolder, _prefs.Quality) = (i.Language, i.AutosaveMinutes, i.HistoryQuotaMb, i.PublishFolder, i.Quality); ApplyPrefs(); w.Refresh(); }); });
    }));

    private void ApplyPrefs()
    {
        _prefs.Save(AppPaths.Root); _autosave.Interval = TimeSpan.FromMinutes(_prefs.AutosaveMinutes);
        _s = Strings.For(Strings.Resolve(_prefs.Language, _link?.Hello.HostUiLcid ?? System.Globalization.CultureInfo.CurrentUICulture.LCID)); PushRibbon(); // fenêtres ouvertes : nouvelle langue à leur réouverture
    }

    private void ShowModule()
    {
        var doc = _session!.Document; var undo = _settings!.Service.Undo;
        void Set(string k, JsonNode? v) { undo.Do("action.course", _ => doc.Course[k] = v); PushRibbon(); }
        string Get(string k, string d) => (string?)doc.Course[k] ?? d; bool Is(string k, bool d) => (bool?)doc.Course[k] ?? d;
        (string, string)[] O(string g, params string[] v) => v.Select(x => (x, _s[g + "." + x])).ToArray();
        Window("module", () => new PanelWindow(_s, _s["module.title"], w =>
        {
            var name = w.Input(_s["module.name"], Get("title", "")); name.LostFocus += (_, _) => Set("title", name.Text.Trim());
            w.Choice(_s["module.navigation"], Get("navigation", "free"), O("module.navigation", "free", "limited", "forward"), v => Set("navigation", v));
            w.Choice(_s["module.resume"], Get("resume", "prompt"), O("module.resume", "prompt", "auto", "off"), v => Set("resume", v));
            w.Choice(_s["module.state"], Get("stateOnReturn", "final"), O("module.state", "final", "initial"), v => Set("stateOnReturn", v));
            w.Toggle(_s["module.autoStart"], Is("autoStart", true), v => Set("autoStart", v));
            w.Toggle(_s["module.step"], Is("stepNavigation", true), v => Set("stepNavigation", v));
            w.Toggle(_s["module.speed"], Is("speed", true), v => Set("speed", v));
            w.Toggle(_s["module.noSkin"], Get("skin", "full") == "none", v => Set("skin", v ? "none" : "full"));
            w.Toggle(_s["module.singleKey"], (bool?)doc.Course["keyboard"]?["singleKey"] ?? true, v => Set("keyboard", new JsonObject { ["singleKey"] = v }));
            w.Toggle(_s["module.thumbs"], Is("thumbs", true), v => Set("thumbs", v));
            w.Toggle(_s["module.showNotes"], Is("showNotes", false), v => Set("showNotes", v));
            w.Toggle(_s["module.notes"], Is("indexNotes", false), v => Set("indexNotes", v));
            var pct = w.Input(_s["module.completion"], doc.Course["completion"]?["percent"]?.ToJsonString() ?? "100");
            pct.LostFocus += (_, _) => { if (int.TryParse(pct.Text, out var n)) Set("completion", new JsonObject { ["kind"] = "slides", ["percent"] = Math.Clamp(n, 1, 100) }); };
            w.Action(_s["module.scenario"], () => _ = Run("parcours", ShowScenario));
            w.Action(_s["module.logic"], () => _ = Run("variables", () => ShowLogic(null)));
            QuizCriteria(w, doc, Set);
            var u = w.Action(undo.CanUndo ? _s["undo.label", ("action", _s[undo.UndoLabel!])] : _s["undo.label", ("action", "—")], () => { undo.Undo(); w.Refresh(); PushRibbon(); });
            var r = w.Action(undo.CanRedo ? _s["redo.label", ("action", _s[undo.RedoLabel!])] : _s["redo.label", ("action", "—")], () => { undo.Redo(); w.Refresh(); PushRibbon(); });
            void State() { u.IsEnabled = undo.CanUndo; r.IsEnabled = undo.CanRedo; }
            State(); undo.Changed += State; w.Closed += (_, _) => undo.Changed -= State;
        }));
    }

    private void ShowHistory()
    {
        var session = _session!;
        Window("history", () => new PanelWindow(_s, _s["history.title"], w =>
        {
            var list = session.History.List(); if (list.Count == 0) w.Text(_s["history.none"]);
            foreach (var e in list.Take(50))
            {
                w.Heading(e.At.LocalDateTime.ToString("g")); w.Text(e.Reason + " : " + e.Summary);
                var missing = session.History.MissingMedia(e.File, session.DataDir); if (missing.Count > 0) w.Text(_s["history.missing", ("files", string.Join(", ", missing))]);
                w.Action(_s["history.replace"], () => Guard("restauration", () =>
                {
                    session.Restore(e.File, false); var p = session.PresentationPath; CloseProject(); Adopt(_store.Open(p, null), p); Tell(_s["history.restored"]);
                }));
                w.Action(_s["history.copy"], () => Guard("restauration", () => w.Say(_s["history.copied", ("file", session.Restore(e.File, true))])));
            }
        }));
    }

    private void ShowReassociation(OpenResult r, string p) => Window("reassoc", () => new PanelWindow(_s, _s["reassoc.title"], w =>
    {
        void Do(Func<ProjectSession> f) => Guard("réassociation", () => { Use(f()); w.Close(); Resume(); });
        switch (r.Situation)
        {
            case OpenSituation.DataElsewhere:
                w.Text(_s["store.moved"]); w.Text(r.FoundDataDir!);
                w.Action(_s["reassoc.move"], () => Do(() => _store.Reassociate(p, r.FoundDataDir!, false))); w.Action(_s["reassoc.copy"], () => Do(() => _store.Reassociate(p, r.FoundDataDir!, true))); break;
            case OpenSituation.CopiedPresentation: w.Text(_s["store.copied"]); w.Action(_s["reassoc.duplicate"], () => _ = Run("duplication", async () => { Use(_store.Duplicate(p, r.FoundDataDir!)); w.Close(); await WriteLink(); Resume(); })); break;
            default: w.Text(_s["store.missing"]); w.Action(_s["reassoc.new"], () => _ = Run("création", async () => { await CreateProject(p); w.Close(); Resume(); })); break;
        }
    }, 560, 380));

    private Window Owner() { if (_windows.Count == 0) ShowHome(); return _windows.Values.First(); }
    private void ExportArchive()
    {
        var s = _session!; s.Save(); var o = Owner();
        var d = new Microsoft.Win32.SaveFileDialog { FileName = Path.GetFileNameWithoutExtension(s.PresentationPath) + ".omegia.zip", Filter = "Omegia|*.omegia.zip" };
        if (d.ShowDialog(o) == true) _ = Run("archive", async () => { await Task.Run(() => ProjectArchive.Export(s.PresentationPath, s.DataDir, d.FileName)); Tell(_s["archive.exported", ("file", d.FileName)]); });
    }
    private void ImportArchive()
    {
        var o = Owner(); var d = new Microsoft.Win32.OpenFileDialog { Filter = "Omegia|*.zip" }; if (d.ShowDialog(o) != true) return;
        var f = new Microsoft.Win32.OpenFolderDialog(); if (f.ShowDialog(o) != true) return;
        _ = Run("import", async () =>
        {
            try { var p = await Task.Run(() => ProjectArchive.Import(d.FileName, f.FolderName, false)); _prefs.Touch(p); _prefs.Save(AppPaths.Root); Native.Open(p); }
            catch (InvalidDataException e) { Tell(_s["error.archive", ("e", e.Message)]); }
        });
    }

    /// <summary>Scène de la conversion courante (la fenêtre Publier reste ouverte pendant qu'on reconvertit).</summary>
    private sealed class LateScene(Func<ConversionOutput> current) : ISceneProvider
    {
        private ConversionOutput? _for; private ISceneProvider? _scene;
        public SlideOutput Compile(JsonObject model, JsonObject slide) { var c = current(); if (_for != c) { _scene = ConversionPipeline.Scene(c); _for = c; } return _scene!.Compile(model, slide); }
    }
}
