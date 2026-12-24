using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Checks;
using Loriot.Publish.Module;
using Loriot.Publish.Scorm;

namespace Loriot.App;

/// <summary>
/// Contrôleur de la page « Réglages des diapositives » (l1b, WebView2) : messages JSON page ↔ application.
/// Page → app : ready, select{keys}, set{keys, field, value}, undo, redo. App → page : state (diapositives, sélection,
/// valeurs ou « valeurs mixtes », annuler/rétablir, nombre et durée, bandeaux). Les bandeaux sont rendus dans la page (T-3).
/// </summary>
public sealed class SettingsPageController
{
    private readonly ProjectDocument _doc;
    private readonly Func<JsonObject?> _model;
    private readonly Strings _s;
    private List<string> _selection = new();
    private readonly List<Notice> _notices = new();
    /// <summary>Dossier de données du projet : titre des quiz attachés.</summary>
    public string? ContentDir { get; init; }
    public SlideSettingsService Service { get; }
    public event Action<JsonObject>? Post;
    public event Action? Changed;

    public SettingsPageController(ProjectDocument doc, Func<JsonObject?> model, Strings s)
    {
        _doc = doc; _model = model; _s = s;
        Service = new SlideSettingsService(doc)
        {
            HostAdvance = key =>
            {
                var a = (_model()?["slides"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(x => (string?)x["key"] == key)?["transition"]?["advance"] as JsonObject;
                var after = (long?)a?["afterMs"];
                return after == null ? ("click", null) : ((bool?)a!["onClick"] == false ? "auto" : "both", after);
            },
        };
        Service.Undo.Changed += () => Changed?.Invoke();
    }

    public void Notify(Notice n) { _notices.Add(n); if (_notices.Count > 5) _notices.RemoveAt(0); Push(); }

    public void OnHostSlides(IReadOnlyList<long> ids)
    {
        var (added, removed, moved) = Service.Follow(ids);
        var keys = _doc.Slides.Select(k => k.Key).ToList();
        if (added.Count < ids.Count) // première ouverture : tout est nouveau, rien à signaler
            foreach (var a in added) _notices.Add(new Notice("settings.slideAdded", new Dictionary<string, object> { ["n"] = keys.IndexOf(a) + 1 }));
        foreach (var r in removed) _notices.Add(new Notice("settings.slideRemoved", new Dictionary<string, object> { ["title"] = Title(r) }));
        if (moved) _notices.Add(new Notice("settings.slideMoved", new Dictionary<string, object>()));
        _selection = _selection.Where(keys.Contains).ToList();
        Push();
    }

    private string Title(string key)
    {
        var over = (string?)_doc.Slides[key]?["titleOverride"] ?? (string?)((_doc.Root["ext"] as JsonObject)?["orphanSlides"] as JsonObject)?[key]?["titleOverride"];
        if (!string.IsNullOrEmpty(over)) return over;
        var m = (_model()?["slides"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(s => (string?)s["key"] == key);
        return (string?)m?["title"]?["auto"] ?? key;
    }

    public void Handle(JsonObject msg)
    {
        switch ((string?)msg["type"])
        {
            case "ready": break;
            case "select": _selection = ((msg["keys"] as JsonArray) ?? new JsonArray()).Select(k => (string?)k).OfType<string>().Where(k => _doc.Slides.ContainsKey(k)).ToList(); break;
            case "set":
                var keys = ((msg["keys"] as JsonArray) ?? new JsonArray()).Select(k => (string?)k).OfType<string>().Where(k => _doc.Slides.ContainsKey(k)).ToList();
                var field = (string?)msg["field"];
                if (field != null && Array.IndexOf(SlideSettingsService.Fields, field) >= 0 && keys.Count > 0) Service.Set(keys, field, msg["value"]?.DeepClone());
                break;
            case "undo": Service.Undo.Undo(); break;
            case "redo": Service.Undo.Redo(); break;
            case "dismiss": _notices.Clear(); break;
        }
        Push();
    }

    public JsonObject State()
    {
        var slides = new JsonArray();
        var n = 0;
        var model = _model();
        foreach (var (key, node) in _doc.Slides)
        {
            n++;
            var o = (JsonObject)node!;
            var m = (model?["slides"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(s => (string?)s["key"] == key);
            slides.Add(new JsonObject
            {
                ["key"] = key, ["n"] = n, ["autoTitle"] = (string?)m?["title"]?["auto"] ?? "", ["title"] = (string?)o["titleOverride"],
                ["hidden"] = (bool?)o["hidden"] ?? false, ["mode"] = Service.Advance(key).Mode,
                ["afterMs"] = Service.Advance(key).AfterMs?.DeepClone(), ["locked"] = (bool?)o["locked"] ?? false,
                ["next"] = o["nav"]?["next"]?.DeepClone(), ["prev"] = o["nav"]?["prev"]?.DeepClone(), ["stateOnReturn"] = (string?)o["stateOnReturn"],
                ["quiz"] = o["content"] is JsonObject qc ? _s["settings." + Loriot.Publish.Module.ContentKind.Of(qc).Prop, ("title", (string?)Loriot.Publish.Module.QuizContent.Attached(ContentDir, qc)?["title"] ?? "?")] : null,
            });
        }
        var fields = new JsonObject();
        if (_selection.Count > 0)
            foreach (var f in SlideSettingsService.Fields)
            {
                var v = Service.Get(_selection, f);
                fields[f] = new JsonObject { ["mixed"] = v.Mixed, ["value"] = v.Value?.DeepClone(), ["count"] = v.Distinct.Count };
            }
        var u = Service.Undo;
        return new JsonObject
        {
            ["type"] = "state", ["slides"] = slides, ["selection"] = new JsonArray(_selection.Select(k => (JsonNode)k).ToArray()), ["fields"] = fields,
            ["undo"] = u.CanUndo ? _s["undo.label", ("action", _s[u.UndoLabel!])] : null,
            ["redo"] = u.CanRedo ? _s["redo.label", ("action", _s[u.RedoLabel!])] : null,
            ["count"] = _s["settings.count", ("n", Service.Count), ("h", Service.HiddenCount)],
            ["duration"] = _s["settings.duration", ("d", SlideSettingsService.FormatDuration(Service.EstimatedDuration()))],
            ["notices"] = new JsonArray(_notices.Select(x => (JsonNode)_s[x.Key, x.Args.Select(a => (a.Key, a.Value)).ToArray()]).ToArray()),
        };
    }

    public void Push() => Post?.Invoke(State());
}

/// <summary>Contrôleur de la page « Publier » (l1d/l1d2) : contrôle avant publication, publication, résultat.</summary>
public sealed class PublishPageController
{
    private readonly Func<JsonObject?> _model;
    private readonly ProjectDocument _doc;
    private readonly ISceneProvider _scene;
    private readonly string _runtimeDir;
    private readonly string _lang;
    private readonly ISpellChecker? _spell;
    /// <summary>Dossier de données du projet (quiz attachés).</summary>
    public string? ContentDir { get; init; }
    /// <summary>Autres langues à mettre dans le module (F-156), converties au moment du contrôle ou de la publication.</summary>
    public Func<CancellationToken, Task<IReadOnlyList<CourseVersion>>>? Versions { get; init; }
    /// <summary>Allègement des images (F-143) selon le préréglage : côté le plus long et qualité.</summary>
    public Func<int, int, Func<string, byte[], byte[]?>>? Shrinker { get; init; }
    public static (int Side, int Quality)? Preset(string? q) => q switch { "balanced" => (2560, 82), "light" => (1600, 68), _ => null };
    public event Action<JsonObject>? Post;
    public PublishResult? Last { get; private set; }

    public PublishPageController(Func<JsonObject?> model, ProjectDocument doc, ISceneProvider scene, string runtimeDir, string lang, ISpellChecker? spell = null)
    { _model = model; _doc = doc; _scene = scene; _runtimeDir = runtimeDir; _lang = lang; _spell = spell; }

    public static LmsTarget Target(string? s) => s switch
    {
        "scorm12" => LmsTarget.Scorm12, "xapi" => LmsTarget.Xapi, "cmi5" => LmsTarget.Cmi5, "aicc" => LmsTarget.Aicc, "scorm2004-2" => LmsTarget.Scorm2004Second, "scorm2004-3" => LmsTarget.Scorm2004Third, "scorm2004-4" => LmsTarget.Scorm2004Fourth, _ => LmsTarget.None,
    };

    public async Task HandleAsync(JsonObject msg, string presentationDir, CancellationToken ct)
    {
        var model = _model();
        if (model == null) { Post?.Invoke(new JsonObject { ["type"] = "error", ["code"] = "noModel" }); return; }
        var target = Target((string?)msg["target"]); if ((string?)msg["quality"] is { } q) { if (q is "balanced" or "light") _doc.Course["quality"] = q; else (_doc.Course as JsonObject)?.Remove("quality"); }
        var outDir = (string?)msg["outputDir"] ?? Path.Combine(presentationDir, "publication");
        var issues = PrePublishCheck.Run(model, _doc, new CheckContext { Lms = target, PresentationDir = presentationDir, OutputDir = outDir, Spell = _spell, ContentDir = ContentDir });
        var order = _doc.Slides.Select(kv => kv.Key).ToList();
        var list = new JsonArray(issues.Select(i => (JsonNode)new JsonObject { ["severity"] = i.Severity.ToString().ToLowerInvariant(), ["code"] = i.Code, ["slide"] = i.Slide, ["n"] = order.IndexOf(i.Slide ?? "") + 1, ["object"] = i.Object, ["message"] = i.Message(_lang) }).ToArray());
        var can = PrePublishCheck.CanPublish(issues); IReadOnlyList<CourseVersion> versions = Array.Empty<CourseVersion>();
        try { if (Versions != null) versions = await Versions(ct); }
        catch (PublishRefusedException e) { Post?.Invoke(new JsonObject { ["type"] = "refused", ["code"] = e.Code, ["detail"] = e.Detail }); return; }
        foreach (var v in versions)
        {
            // Mêmes contrôles que pour la langue principale ; ce qui ne dépend pas d'une diapositive (dossier, norme) est déjà dit.
            var more = PrePublishCheck.Run(v.Model, v.Project, new CheckContext { Lms = target, PresentationDir = v.PresentationDir, OutputDir = outDir, Spell = _spell, ContentDir = v.ContentDir }).Where(i => i.Slide != null).ToList(); can &= PrePublishCheck.CanPublish(more);
            var name = LanguagePack.NativeName((string?)v.Project.Course["lang"] ?? "fr"); var seq = v.Project.Slides.Select(kv => kv.Key).ToList();
            foreach (var i in more) list.Add(new JsonObject { ["severity"] = i.Severity.ToString().ToLowerInvariant(), ["code"] = i.Code, ["in"] = name, ["n"] = seq.IndexOf(i.Slide!) + 1, ["message"] = i.Message(_lang) });
        }
        if ((string?)msg["type"] == "check" || !can) { Post?.Invoke(new JsonObject { ["type"] = "issues", ["issues"] = list, ["canPublish"] = can }); return; }
        Post?.Invoke(new JsonObject { ["type"] = "progress", ["step"] = "publishing" });
        try
        {
            var sel = msg["slides"] is JsonArray a ? a.Select(x => (string?)x).OfType<string>().ToList() : null;
            Last = await Task.Run(() => new ModulePublisher(_scene).Publish(model, _doc, new PublishOptions
            {
                Versions = versions, Protect = true, Shrink = Preset((string?)_doc.Course["quality"]) is { } pre ? Shrinker?.Invoke(pre.Side, pre.Quality) : null,
                OutputDir = outDir, RuntimeDir = _runtimeDir, Lms = target, PresentationDir = presentationDir, SlideSelection = sel, ContentDir = ContentDir,
                Title = (string?)msg["title"], ConfirmNonEmpty = (bool?)msg["confirmNonEmpty"] ?? false,
            }, ct), ct).ConfigureAwait(false);
            Post?.Invoke(new JsonObject
            {
                ["type"] = "done", ["moduleDir"] = Last.ModuleDir, ["zip"] = Last.ZipPath, ["bytes"] = Last.Bytes, ["saved"] = Last.Saved, ["ms"] = (long)Last.Duration.TotalMilliseconds,
                ["written"] = Last.Written, ["unchanged"] = Last.Unchanged, ["issues"] = list, ["canZip"] = target == LmsTarget.None, ["canSim"] = target is not (LmsTarget.None or LmsTarget.Aicc) && !ActivityPackage.Is(target),
            });
        }
        catch (PublishRefusedException e) { Post?.Invoke(new JsonObject { ["type"] = "refused", ["code"] = e.Code, ["detail"] = e.Detail }); }
        catch (OperationCanceledException) { Post?.Invoke(new JsonObject { ["type"] = "cancelled" }); }
    }
}
