using System.ComponentModel;
using System.IO;
using System.Text;
using System.Text.Json.Nodes;
using System.Windows;
using Loriot.App.Core;
using Loriot.App.Ui;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Quiz (lot L3) : éditeur, rattachement à une diapositive, quiz autonome, import de tableau, export PDF.</summary>
internal sealed partial class AppHost
{
    /// <summary>Un éditeur ouvert. `Draft` : dernier état reçu de la page (enregistré si le projet se ferme).</summary>
    private sealed class QuizEditing
    {
        public required QuizStore Store { get; init; }
        public required WebWindow Window { get; init; }
        public ProjectSession? Session { get; init; }       // null : quiz autonome
        public string? Id;
        public string? SlideKey;                            // diapositive qui porte le quiz, ou près de laquelle l'insérer
        public bool Placed;
        public JsonObject? Draft, Attach;
        public bool Dirty;
        public TaskCompletionSource<bool>? PrintReady;
        public bool Closing, Asked;
        public Task? Saving;                                // un enregistrement en cours : publier l'attend
        public string? Picked;                              // document déjà choisi (livre)
    }
    private readonly List<QuizEditing> _quizzes = new();

    private static string ThemeFile => Path.Combine(AppPaths.Root, "quiz.theme.json");
    private int SlideNumber(string? key) => key == null ? 0 : (_session?.Document.Slides.Select(k => k.Key).ToList().IndexOf(key) ?? -1) + 1;
    private string? ActiveKey(long id) => id > 0 && _session != null ? ProjectDocument.SlideKey(id) : _link?.Tracker.Selection.FirstOrDefault() is > 0 and var s ? ProjectDocument.SlideKey(s) : null;

    private void OpenSlideContent(long active, ContentKind kind)
    {
        var key = ActiveKey(active); if (key == null) { Tell(_s["quiz.noSlide"]); return; }
        if (_link is { Tracker.SlideIds.Count: > 0 } l) _settings?.OnHostSlides(l.Tracker.SlideIds);
        var id = (string?)_session!.Document.Slides[key]?["content"]?[kind.Prop]; var store = new QuizStore(_session.DataDir, kind);
        EditQuiz(store, _session, id, key, id != null);
    }

    private void EditQuiz(QuizStore store, ProjectSession? session, string? id, string? slideKey, bool placed, string? where = null)
    {
        if (id != null && _quizzes.FirstOrDefault(x => x.Id == id && x.Store.ContentDir == store.ContentDir && x.Store.Kind == store.Kind) is { } open) { open.Window.Front(); return; }
        var kind = store.Kind.Prop; var quiz = id == null ? null : store.Load(id);
        if (id != null && quiz == null) { Tell(_s[kind + ".badFile"]); id = null; placed = false; }
        var win = Window(kind + ":" + (id ?? Guid.NewGuid().ToString("N")), () => new WebWindow(_s, _s[kind + ".title"], Page(kind), null, 1280, 820));
        win.Map("content", store.ContentDir);
        var e = new QuizEditing { Store = store, Window = win, Session = session, Id = id, SlideKey = slideKey, Placed = placed }; _quizzes.Add(e);
        win.Message += m => _ = Run("quiz", () => QuizMessage(e, m));
        win.Closing += (_, a) => QuizClosing(e, a); win.Closed += (_, _) => _quizzes.Remove(e);
        e.Attach = AttachOf(e); if (where != null && e.Attach != null) e.Attach["where"] = where; win.Post(Init(e, quiz, quiz == null));
    }

    private JsonObject? AttachOf(QuizEditing e)
    {
        if (e.Session == null || e.SlideKey == null) return null;
        var c = e.Placed ? e.Session.Document.Slides[e.SlideKey]?["content"] as JsonObject : null; JsonNode Next() => new JsonObject { ["kind"] = "next" };
        return new JsonObject
        {
            ["slide"] = e.SlideKey, ["n"] = Math.Max(1, SlideNumber(e.SlideKey)), ["placed"] = e.Placed, ["where"] = "new", ["gate"] = (string?)c?["gate"] ?? "none",
            ["onPass"] = c?["onPass"]?.DeepClone() ?? Next(), ["onFail"] = c?["onFail"]?.DeepClone() ?? Next(),
        };
    }

    private JsonObject Init(QuizEditing e, JsonObject? quiz, bool isNew)
    {
        var slides = new JsonArray(); var n = 0;
        if (e.Session != null)
            foreach (var (key, set) in e.Session.Document.Slides)
            {
                var m = (_conv?.Model["slides"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(x => (string?)x["key"] == key);
                slides.Add(new JsonObject { ["key"] = key, ["n"] = ++n, ["title"] = (string?)set?["titleOverride"] ?? (string?)m?["title"]?["auto"] ?? "" });
            }
        return new JsonObject { ["type"] = "init", ["file"] = quiz?.DeepClone(), ["slides"] = slides, ["attach"] = e.Attach?.DeepClone(), ["standalone"] = e.Session == null, ["readOnly"] = quiz != null && QuizStore.ReadOnly(quiz) || e.Session?.ReadOnly == true, ["isNew"] = isNew, ["hostTheme"] = e.Session == null ? null : QuizTheme.FromPresentation(_conv?.Model), ["defaultTheme"] = QuizTheme.Load(ThemeFile), ["models"] = e.Store.Kind == ContentKind.Activity ? CustomModels() : null, ["voices"] = e.Store.Kind == ContentKind.Dialogue ? Speech.Voices() : null };
    }

    private async Task QuizMessage(QuizEditing e, JsonObject m)
    {
        var w = e.Window; void Say(string t) => w.Post(new JsonObject { ["type"] = "notice", ["text"] = t });
        if (IsSpeech(m)) { await SpeechMessage(w, m); return; }
        switch ((string?)m["type"])
        {
            // Sous-titres d'un son ou d'une vidéo (F-203)
            case "pickText": { var d = new Microsoft.Win32.OpenFileDialog { Filter = "WebVTT|*.vtt" }; w.Post(new JsonObject { ["type"] = "cueText", ["text"] = d.ShowDialog(w) == true && new FileInfo(d.FileName).Length < 4_000_000 ? await Task.Run(() => TableReader.ReadText(File.ReadAllBytes(d.FileName))) : null }); break; }
            case "saveText": { var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName((string?)m["name"] ?? "sous-titres") + ".vtt", Filter = "WebVTT|*.vtt" }; if (d.ShowDialog(w) == true) await File.WriteAllTextAsync(d.FileName, (string?)m["text"] ?? "", new System.Text.UTF8Encoding(false)); break; }
            case "draft": e.Draft = m["file"]?.DeepClone() as JsonObject; e.Attach = m["attach"]?.DeepClone() as JsonObject; e.Dirty = true; break;
            case "save": e.Draft = m["file"]?.DeepClone() as JsonObject; e.Attach = m["attach"]?.DeepClone() as JsonObject; e.Saving = SaveQuiz(e); await e.Saving; break;
            case "close": e.Asked = false; var how = (string?)m["answer"]; if (how is "save" or "discard") await CloseQuiz(e, how == "save"); break;
            case "detach":
                if (e is { Session: { } s, SlideKey: { } key } && _session == s) { _settings!.Service.Undo.Do("action.quiz", _ => (s.Document.Slides[key] as JsonObject)?.Remove("content")); _settings.Push(); PushScenario(); e.Placed = false; e.Attach = AttachOf(e); w.Post(new JsonObject { ["type"] = "saved", ["attach"] = e.Attach?.DeepClone() }); Post("preview", new JsonObject { ["type"] = "stale" }); }
                break;
            case "pickMedia":
                {
                    var kinds = (m["kinds"] as JsonArray)?.Select(x => (string?)x).ToList() ?? new();
                    var ext = (kinds.Contains("image") ? QuizStore.Images : Array.Empty<string>()).Concat(kinds.Contains("audio") ? QuizStore.Audio : Array.Empty<string>()).Concat(kinds.Contains("video") ? QuizStore.Video : Array.Empty<string>());
                    var d = new Microsoft.Win32.OpenFileDialog { Filter = "Média|" + string.Join(';', ext.Select(x => "*" + x)) };
                    if (d.ShowDialog(w) != true) return;
                    if (QuizStore.KindOf(d.FileName) is not { } kind || !kinds.Contains(kind)) { Say(_s["quiz.mediaBad"]); return; }
                    var r = await Task.Run(() => e.Store.ImportMedia(d.FileName)); w.Post(new JsonObject { ["type"] = "media", ["ref"] = r, ["kind"] = kind });
                    break;
                }
            case "image": try { var data = System.Convert.FromBase64String((string?)m["data"] ?? ""); var r = await Task.Run(() => e.Store.SaveImage(data)); w.Post(new JsonObject { ["type"] = "media", ["ref"] = r, ["kind"] = "image" }); } catch (InvalidDataException) { Say(_s["quiz.mediaBad"]); } break;
            case "tts":
                try { var wav = await Speech.Wav((string?)m["voice"] ?? "", (string?)m["ssml"] ?? "", _cts.Token); var bytes = await Speech.ToM4a(wav, _cts.Token); var r = await Task.Run(() => e.Store.SaveSound(bytes ?? wav, bytes != null ? ".m4a" : ".wav")); w.Post(new JsonObject { ["type"] = "media", ["ref"] = r, ["kind"] = "audio" }); }
                catch (Exception x) when (x is not OperationCanceledException) { Log.Error("synthèse", x); w.Post(new JsonObject { ["type"] = "mediaFailed", ["text"] = x.Message }); }
                break;
            case "pickSounds":
                {
                    var d = new Microsoft.Win32.OpenFileDialog { Multiselect = true, Filter = "Sons|" + string.Join(';', QuizStore.Audio.Select(x => "*" + x)) }; if (d.ShowDialog(w) != true) return; var files = new JsonArray();
                    foreach (var f in d.FileNames) try { files.Add(new JsonObject { ["name"] = Path.GetFileNameWithoutExtension(f), ["ref"] = await Task.Run(() => e.Store.ImportMedia(f)) }); } catch (Exception x) when (x is IOException or InvalidDataException or UnauthorizedAccessException) { Log.Error("import", x); }
                    w.Post(new JsonObject { ["type"] = "sounds", ["files"] = files }); break;
                }
            case "castSave":
                {
                    if (m["cast"] is not JsonObject cast) return; var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName((string?)cast["name"] ?? "personnage") + ".personnage.json", Filter = "Personnage Omegia|*.personnage.json" }; if (d.ShowDialog(w) != true) return;
                    await Task.Run(() => e.Store.ExportCast(d.FileName, cast)); Say(_s["dialogue.castSaved", ("file", d.FileName)]); break;
                }
            case "castLoad":
                {
                    var d = new Microsoft.Win32.OpenFileDialog { Filter = "Personnage Omegia|*.personnage.json" }; if (d.ShowDialog(w) != true) return;
                    if (await Task.Run(() => e.Store.ImportCast(d.FileName)) is { } c) w.Post(new JsonObject { ["type"] = "cast", ["cast"] = c }); else Say(_s["dialogue.castBad"]); break;
                }
            case "voice": { var data = System.Convert.FromBase64String((string?)m["data"] ?? ""); var r = await Task.Run(() => e.Store.SaveVoice(data)); w.Post(new JsonObject { ["type"] = "media", ["ref"] = r, ["kind"] = "audio" }); break; }
            case "themeDefault": QuizTheme.Save(ThemeFile, m["theme"] as JsonObject ?? new()); Say(_s["quiz.themeDefault"]); break;
            case "themeSave":
                {
                    var d = new Microsoft.Win32.SaveFileDialog { FileName = "mon-theme.theme.json", Filter = "Thème|*.theme.json" }; if (d.ShowDialog(w) != true) return;
                    QuizTheme.Save(d.FileName, m["theme"] as JsonObject ?? new()); Say(_s["quiz.themeSaved", ("file", d.FileName)]); break;
                }
            case "themeLoad":
                {
                    var d = new Microsoft.Win32.OpenFileDialog { Filter = "Thème|*.theme.json" }; if (d.ShowDialog(w) != true) return;
                    if (QuizTheme.Load(d.FileName) is { } t) w.Post(new JsonObject { ["type"] = "theme", ["theme"] = t }); else Say(_s["quiz.themeBad"]); break;
                }
            case "pickTable":
                {
                    var d = new Microsoft.Win32.OpenFileDialog { Filter = "Excel, CSV|*.xlsx;*.xlsm;*.csv;*.txt" }; if (d.ShowDialog(w) != true) return;
                    try
                    {
                        var o = new JsonObject { ["type"] = "table" };
                        if (Path.GetExtension(d.FileName).ToLowerInvariant() is ".csv" or ".txt") o["csv"] = await Task.Run(() => TableReader.ReadText(File.ReadAllBytes(d.FileName)));
                        else o["rows"] = new JsonArray((await Task.Run(() => TableReader.ReadWorkbook(d.FileName))).Select(l => (JsonNode)new JsonArray(l.Select(c => (JsonNode)c).ToArray())).ToArray());
                        w.Post(o);
                    }
                    catch (Exception x) when (x is IOException or InvalidDataException or System.Xml.XmlException or UnauthorizedAccessException) { Log.Error("tableau", x); Say(_s["quiz.tableFailed", ("e", x.Message)]); }
                    break;
                }
            case "template":
                {
                    var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName(Path.GetFileNameWithoutExtension((string?)m["name"] ?? "modele-quiz")) + ".csv", Filter = "CSV|*.csv" }; if (d.ShowDialog(w) != true) return;
                    await File.WriteAllTextAsync(d.FileName, ((string?)m["csv"] ?? "").TrimStart('\uFEFF'), new UTF8Encoding(true)); Say(_s[e.Store.Kind == ContentKind.Dialogue ? "dialogue.scriptDone" : "quiz.templateDone", ("file", d.FileName)]);
                    break;
                }
            case "pdf": await QuizPdf(e, (string?)m["title"] ?? "quiz", (int?)m["count"] ?? 1, (bool?)m["review"] == true); break;
            case "open": await QuizOpen(e, m["file"] as JsonObject); break;
            case "printReady": e.PrintReady?.TrySetResult(true); break;
            case "aiEngine": case "aiSettings": case "aiStop": case "aiText": case "aiQuestions": await QuizAi(e, m); break;
            case "pickBook": case "bookPage": case "bookDone": await BookMessage(e, m); break;
            case "publish": if (e.Saving is { } saving) await saving; if (e.Session == null && e.Id != null) PublishStandalone(e); break;
        }
    }

    private async Task<bool> SaveQuiz(QuizEditing e)
    {
        if (e.Draft == null) return true;
        var fresh = e.Id == null; e.Id ??= QuizStore.NewId(); e.Draft["id"] = e.Id; var title = (string?)e.Draft["title"] is { Length: > 0 } t ? t : _s[e.Store.Kind.Prop + ".title"]; var draft = (JsonObject)e.Draft.DeepClone();
        await Task.Run(() => e.Store.Save(draft));
        if (e.Session is { } s && _session == s && e.Attach is { } a && e.SlideKey is { } key)
        {
            if (!e.Placed && (string?)a["where"] == "new")
            {
                var id = _link is { } l && long.TryParse(key[1..], out var after) ? await l.Gateway.InsertSlideAfterAsync(after, title, _cts.Token) : null;
                if (id == null) { e.Dirty = false; e.Window.Post(new JsonObject { ["type"] = "saved", ["id"] = e.Id }); e.Window.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["quiz.insertFailed"] }); return true; }
                e.SlideKey = key = ProjectDocument.SlideKey(id.Value);
                // La liste de l'hôte peut arriver après : la nouvelle diapositive est placée tout de suite à son rang.
                var ids = s.Document.Slides.Select(k => long.Parse(k.Key[1..], System.Globalization.CultureInfo.InvariantCulture)).ToList();
                if (!ids.Contains(id.Value)) { var at = ids.IndexOf(long.Parse(((string)a["slide"]!)[1..], System.Globalization.CultureInfo.InvariantCulture)); ids.Insert(at < 0 ? ids.Count : at + 1, id.Value); s.Document.SyncSlideOrder(ids); }
                _conv = null;
            }
            AttachQuiz(s, key, e.Store.Kind, e.Id, a); e.Placed = true;
        }
        e.Dirty = false; e.Attach = AttachOf(e);
        if (fresh) { var old = _windows.FirstOrDefault(x => x.Value == e.Window); if (old.Key != null) { _windows.Remove(old.Key); var wk = e.Store.Kind.Prop + ":" + e.Id; _windows[wk] = e.Window; e.Window.Closed += (_, _) => _windows.Remove(wk); } }
        e.Window.Post(new JsonObject { ["type"] = "saved", ["id"] = e.Id, ["attach"] = e.Attach?.DeepClone() }); Post("preview", new JsonObject { ["type"] = "stale" });
        return true;
    }

    private void AttachQuiz(ProjectSession s, string key, ContentKind kind, string id, JsonObject? a) 
    {
        _settings!.Service.Undo.Do("action.quiz", _ => s.Document.Slide(key)["content"] = new JsonObject
        { ["kind"] = kind.Prop, [kind.Prop] = id, ["gate"] = (string?)a?["gate"] ?? "none", ["onPass"] = a?["onPass"]?.DeepClone() ?? new JsonObject { ["kind"] = "next" }, ["onFail"] = a?["onFail"]?.DeepClone() ?? new JsonObject { ["kind"] = "next" } });
        s.Save(); _settings.Push(); PushScenario();
    }

    /// <summary>Fermeture avec des modifications : la page demande (jamais de boîte modale, F-205). Seconde demande : on enregistre et on ferme.</summary>
    private void QuizClosing(QuizEditing e, CancelEventArgs a)
    {
        if (!e.Dirty || e.Closing) return;
        a.Cancel = true;
        if (!e.Asked) { e.Asked = true; e.Window.Post(new JsonObject { ["type"] = "askClose", ["text"] = _s[e.Store.Kind.Prop + ".saveAsk", ("title", (string?)e.Draft?["title"] ?? "")] }); return; }
        _ = Run("quiz", () => CloseQuiz(e, true));
    }
    private async Task CloseQuiz(QuizEditing e, bool save) { if (save) await SaveQuiz(e); e.Closing = true; e.Window.Close(); }

    /// <summary>Présentation fermée pendant l'édition : le brouillon est gardé dans le projet, sans question (F-059).</summary>
    private void SaveQuizDrafts()
    {
        foreach (var e in _quizzes.Where(x => x.Session != null && x.Session == _session).ToList())
        {
            if (e is { Dirty: true, Draft: { } d }) Guard("brouillon du quiz", () => { e.Id ??= QuizStore.NewId(); d["id"] = e.Id; e.Store.Save(d); if (e.Placed && e.SlideKey != null) AttachQuiz(e.Session!, e.SlideKey, e.Store.Kind, e.Id, e.Attach); });
            e.Closing = true; e.Window.Close();
        }
    }

    /// <summary>Export au format ouvert de contenus interactifs, avec la liste de ce qui n'a pas d'équivalent (F-213).</summary>
    private async Task QuizOpen(QuizEditing e, JsonObject? file)
    {
        if (file == null) return; var title = (string?)file["title"] ?? "quiz"; var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName(title) + ".h5p", Filter = $"{_s["quiz.openTypes"]}|*.h5p|{_s["quiz.openOlder"]}|*.h5p" }; if (d.ShowDialog(e.Window) != true) return; var older = d.FilterIndex == 2; var copy = (JsonObject)file.DeepClone(); OpenExportReport r;
        try { r = await Task.Run(() => new OpenExport(e.Store.ContentDir, _s.Lang == "en" && copy["lang"] == null ? "en" : (string?)copy["lang"] ?? "fr", older).Write(copy, d.FileName)); }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException) { e.Window.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["quiz.openFailed", ("e", x.Message)] }); return; }
        e.Window.Post(new JsonObject { ["type"] = "notice", ["text"] = r.Done == 0 ? _s["quiz.openNone"] : _s["quiz.openDone", ("n", r.Done), ("file", Path.GetFileName(d.FileName))] }); if (_windows.TryGetValue("open-export", out var before)) before.Close();
        Window("open-export", () => new PanelWindow(_s, _s["quiz.openTitle"], w =>
        {
            w.Text(r.Done == 0 ? _s["quiz.openNone"] : _s["quiz.openDone", ("n", r.Done), ("file", Path.GetFileName(d.FileName))]); if (r.Done > 0) w.Text(_s["quiz.openHow"]);
            if (r.Left.Count > 0) { w.Heading(_s["quiz.openLeft"]); foreach (var (t, why) in r.Left) w.Text("• " + (t.Length > 90 ? t[..90] + "…" : t) + " — " + why); } if (r.Notes.Count > 0) { w.Heading(_s["quiz.openNotes"]); foreach (var t in r.Notes) w.Text("• " + t); }
        }, 620, 520));
    }

    private async Task QuizPdf(QuizEditing e, string title, int count, bool review)
    {
        var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName(title) + ".pdf", Filter = "PDF|*.pdf" }; if (d.ShowDialog(e.Window) != true) return;
        for (var v = 1; v <= count; v++)
        {
            var file = count == 1 ? d.FileName : Path.Combine(Path.GetDirectoryName(d.FileName)!, Path.GetFileNameWithoutExtension(d.FileName) + " - version " + (char)('A' + v - 1) + ".pdf");
            e.PrintReady = new(TaskCreationOptions.RunContinuationsAsynchronously); e.Window.Post(new JsonObject { ["type"] = "print", ["review"] = review, ["version"] = v, ["count"] = count });
            var ok = await Task.WhenAny(e.PrintReady.Task, Task.Delay(15_000)) == e.PrintReady.Task && await e.Window.PrintPdf(file);
            e.Window.Post(new JsonObject { ["type"] = "notice", ["text"] = ok ? _s["quiz.pdfDone", ("file", file)] : _s["quiz.pdfFailed"] }); if (!ok) return;
        }
        Native.Open(Path.GetDirectoryName(d.FileName)!);
    }

    // ------------------------------------------------------------------ joindre un quiz existant
    private void ShowAttach(long active)
    {
        var key = ActiveKey(active); if (key == null) { Tell(_s["quiz.noSlide"]); return; }
        if (_windows.TryGetValue("attach", out var before)) before.Close();
        var s = _session!; var n = Math.Max(1, SlideNumber(key));
        Window("attach", () => new PanelWindow(_s, _s["quiz.attachTitle"], w =>
        {
            w.Text(_s["quiz.attachHelp", ("n", n)]); var stores = ContentKind.All.Select(k => new QuizStore(s.DataDir, k)).ToList(); if (stores.All(x => x.List().Count == 0)) w.Text(_s["quiz.none"]);
            void Do(ContentKind k, string id, string title) => Guard("contenu", () => { if (_session != s) return; var c = s.Document.Slides[key]?["content"] as JsonObject; AttachQuiz(s, key, k, id, ContentKind.Of(c) == k ? c : null); Post("preview", new JsonObject { ["type"] = "stale" }); w.Say(_s[k.Prop + ".attached", ("title", title), ("n", n)]); });
            foreach (var st in stores) foreach (var (id, title, count) in st.List()) w.Action(_s[st.Kind.Prop + ".attachOne", ("title", title), ("n", count), ("s", n)], () => Do(st.Kind, id, title));
            foreach (var st in stores) w.Action(_s[st.Kind.Prop + ".fromFile"], () => Guard("contenu", () =>
            {
                if (PickQuiz(w, st.Kind) is not { } p) return;
                var q = st.CopyFrom(new QuizStore(p.Dir, st.Kind), p.Id); st.Save(q); Do(st.Kind, (string)q["id"]!, (string?)q["title"] ?? ""); w.Refresh();
            }));
        }, 620, 480));
    }

    private (string Dir, string Id)? PickQuiz(Window owner, ContentKind kind)
    {
        var d = new Microsoft.Win32.OpenFileDialog { Filter = _s[kind.Prop + ".title"] + " Omegia|*" + kind.Suffix }; if (d.ShowDialog(owner) != true) return null;
        var folder = Path.GetDirectoryName(d.FileName)!; var name = Path.GetFileName(d.FileName);
        if (!name.EndsWith(kind.Suffix, StringComparison.OrdinalIgnoreCase) || !string.Equals(Path.GetFileName(folder), "contents", StringComparison.OrdinalIgnoreCase) || Path.GetDirectoryName(folder) is not { } dir || new QuizStore(dir, kind).Load(name[..^kind.Suffix.Length]) == null) { (owner as ToolWindow)?.Say(_s[kind.Prop + ".badFile"]); return null; }
        return (dir, name[..^kind.Suffix.Length]);
    }

    /// <summary>Modèles d'activité ajoutés par configuration : un fichier JSON par modèle, contrôlé par la page (F-097).</summary>
    private static JsonArray CustomModels()
    {
        var a = new JsonArray(); var dir = Path.Combine(AppPaths.Root, "modeles"); if (!Directory.Exists(dir)) return a;
        foreach (var f in Directory.EnumerateFiles(dir, "*.json").OrderBy(x => x, StringComparer.Ordinal).Take(50)) try { if (JsonNode.Parse(File.ReadAllText(f)) is JsonObject o) a.Add(o); } catch (Exception x) when (x is IOException or System.Text.Json.JsonException) { Log.Error("modèle d'activité " + Path.GetFileName(f), x); }
        return a;
    }

    // ------------------------------------------------------------------ quiz autonome (F-185)
    private void NewStandalone(Window owner, ContentKind kind)
    {
        if (kind == ContentKind.Book) { NewBook(owner); return; }
        var d = new Microsoft.Win32.SaveFileDialog { FileName = _s[kind.Prop + ".newName"], Filter = _s[kind.Prop + ".title"] + "|*.*", OverwritePrompt = false, AddExtension = false }; if (d.ShowDialog(owner) != true) return;
        var dir = FreeFolder(d.FileName, kind); Directory.CreateDirectory(dir); EditQuiz(new QuizStore(dir, kind), null, null, null, false);
    }
    /// <summary>Le nom choisi est celui d'un fichier existant : le dossier prend un nom voisin, le fichier n'est pas touché.</summary>
    private string FreeFolder(string p, ContentKind kind) => File.Exists(p) ? Fresh(Path.Combine(Path.GetDirectoryName(p)!, Path.GetFileNameWithoutExtension(p) + " - " + _s[kind.Prop + ".title"].ToLowerInvariant())) : p;
    private static string Fresh(string p) { var q = p; for (var i = 2; Directory.Exists(q) || File.Exists(q); i++) q = $"{p} ({i})"; return q; }
    private void OpenStandalone(Window owner, ContentKind kind) { if (PickQuiz(owner, kind) is { } p) EditQuiz(new QuizStore(p.Dir, kind), null, p.Id, null, false); }

    private void PublishStandalone(QuizEditing e)
    {
        var (model, project) = QuizContent.Standalone(e.Store.Load(e.Id!)!, e.Store.Kind); var dir = e.Store.ContentDir;
        if (_windows.TryGetValue("publish-quiz", out var old)) old.Close();
        Window("publish-quiz", () =>
        {
            var ctl = new PublishPageController(() => model, project, new Loriot.Publish.Scene.SceneCompiler(_ => null), AppPaths.Web("player-runtime"), _s.Lang) { ContentDir = dir };
            var w = new WebWindow(_s, _s["publish.title"], Page("publish"), null, 900, 760); ctl.Post += w.Post;
            w.Post(new JsonObject { ["type"] = "init", ["title"] = (string?)project.Course["title"], ["outputDir"] = Path.Combine(dir, "module") });
            w.Message += m => _ = Run("publication", async () => { if ((string?)m["type"] is "check" or "publish") await ctl.HandleAsync(m, dir, _cts.Token); else if ((string?)m["type"] == "after" && ctl.Last != null) await After((string?)m["action"], ctl.Last, w); });
            return w;
        });
    }

    // ------------------------------------------------------------------ réussite du module (F-147)
    private void QuizCriteria(PanelWindow w, ProjectDocument doc, Action<string, JsonNode?> set)
    {
        var quizzes = doc.Slides.Where(k => QuizContent.GradedContent(_session!.DataDir, k.Value?["content"] as JsonObject)).Select(k => (k.Key, Title: (string?)QuizContent.Attached(_session!.DataDir, k.Value!["content"] as JsonObject)?["title"] ?? "")).ToList();
        if (quizzes.Count == 0) return;
        var now = doc.Course["success"] as JsonObject; string kind = (string?)now?["kind"] ?? "all", pre = (string?)now?["pretest"] ?? ""; var pct = (double?)now?["percent"] ?? 80;
        void Write() { var o = new JsonObject { ["kind"] = kind, ["percent"] = pct }; if (pre.Length > 0) o["pretest"] = pre; set("success", o); }
        w.Choice(_s["module.success"], kind, new[] { ("all", _s["module.success.all"]), ("average", _s["module.success.average"]) }, v => { kind = v; Write(); });
        var i = w.Input(_s["module.successPct"], pct.ToString(System.Globalization.CultureInfo.CurrentCulture)); i.LostFocus += (_, _) => { if (double.TryParse(i.Text, out var n)) { pct = Math.Clamp(n, 0, 100); Write(); } };
        w.Choice(_s["module.pretest"], pre, new[] { ("", _s["module.pretest.none"]) }.Concat(quizzes.Select(q => (q.Key, $"{SlideNumber(q.Key)}. {q.Title}"))).ToArray(), v => { pre = v; Write(); });
    }
}
