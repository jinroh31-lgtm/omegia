using System.IO;
using System.Text.Json.Nodes;
using Loriot.App.Ai;
using Loriot.App.Translation;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>
/// Assistance par IA (F-158, F-161, F-165, F-167, F-171). Rien n'est envoyé tant qu'aucun moteur n'est réglé, ni sans un clic sur
/// une action dont la page vient d'annoncer la destination et la quantité de texte.
/// </summary>
internal sealed partial class AppHost
{
    private AiSettings _ai = AiSettings.Load(AppPaths.Root); private readonly ISecretStore _secrets = new CredentialStore(); private readonly AiLog _aiLog = new(AppPaths.Root);
    private AiClient Engine() => new(_ai, _secrets.Get(_ai.SecretName), _aiLog);
    private string AiError(AiException e) => _s["ai.e." + e.Code, ("d", e.Detail), ("host", _ai.Host), ("model", _ai.Model)];
    private JsonObject AiState() => new() { ["type"] = "engine", ["ready"] = _ai.Ready && (_ai.Mode == AiMode.Local || _secrets.Get(_ai.SecretName) != null), ["local"] = _ai.Mode == AiMode.Local, ["host"] = _ai.Host, ["model"] = _ai.Model, ["settings"] = _ai.ToJson(), ["hasKey"] = _ai.Host.Length > 0 && _secrets.Get(_ai.SecretName) != null, ["presets"] = new JsonArray(AiSettings.Presets.Select(p => (JsonNode)new JsonObject { ["id"] = p.Id, ["mode"] = p.Mode.ToString().ToLowerInvariant(), ["api"] = p.Api == AiApi.Anthropic ? "anthropic" : "openai", ["url"] = p.Url }).ToArray()), ["log"] = _aiLog.File };
    private void PostAiState() { foreach (var (k, w) in _windows) if (w is WebWindow p && (k is "assistant" or "review" or "alt" || k.StartsWith("quiz:", StringComparison.Ordinal))) p.Post(AiState()); if (_windows.GetValueOrDefault("assistant") is WebWindow q) q.Post(ImageState()); }

    /// <summary>Une demande à la fois par fenêtre ; « Arrêter » ou la fermeture l'interrompt. Une réponse est toujours rendue à la page.</summary>
    private readonly Dictionary<WebWindow, CancellationTokenSource> _asking = new();
    private async Task AiRun(WebWindow w, JsonObject m, Func<IAiEngine, Action<int, int>, CancellationToken, Task<JsonObject>> work)
    {
        void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); } if (_asking.ContainsKey(w)) { Re(new() { ["error"] = _s["ai.e.already"] }); return; }
        var c = CancellationTokenSource.CreateLinkedTokenSource(_cts.Token); _asking[w] = c; void Stop(object? s, EventArgs e) => c.Cancel(); w.Closed += Stop;
        try { using var e = Engine(); Re(await work(e, (i, n) => w.Post(new JsonObject { ["type"] = "progress", ["i"] = i, ["n"] = n }), c.Token)); }
        catch (OperationCanceledException) { Re(new() { ["stopped"] = true }); }
        catch (AiException e) { Re(new() { ["error"] = AiError(e) }); }
        catch (Exception e) when (e is not OutOfMemoryException) { Log.Error("ia", e); Re(new() { ["error"] = _s["error.generic", ("e", e.GetType().Name)] }); }
        finally { _asking.Remove(w); w.Closed -= Stop; c.Dispose(); }
    }
    private string CourseLang => (string?)_session?.Document.Course["lang"] ?? _s.Lang;

    private void OpenAssistant(string? tab = null)
    {
        var w = (WebWindow)Window("assistant", () => { var x = new WebWindow(_s, _s["ribbon.cmdAssistant"], Page("assistant"), null, 980, 820); var dir = Path.Combine(AppPaths.Root, "import", "ia-" + Guid.NewGuid().ToString("N")); x.Closed += (_, _) => { try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch (IOException) { } }; x.Message += m => _ = Run("assistant", () => AssistantMessage(x, m, dir)); return x; });
        w.Post(AiState()); w.Post(ImageState()); w.Post(DraftState()); if (tab != null || !_ai.Ready) w.Post(new JsonObject { ["type"] = "tab", ["tab"] = tab ?? "engine" });
    }
    private JsonObject DraftState()
    {
        var o = new JsonObject { ["type"] = "course", ["open"] = LocalPresentation() != null, ["title"] = LocalPresentation() is { } p ? Path.GetFileNameWithoutExtension(p) : null, ["lang"] = CourseLang, ["slide"] = SlideNumber(ActiveKey(0)) }; var l = new JsonArray(); var n = 0;
        if (_session != null) foreach (var (k, v) in _session.Document.Slides) { n++; if ((bool?)v?["aiDraft"] == true) l.Add(new JsonObject { ["key"] = k, ["n"] = n }); } o["review"] = l; return o;
    }

    private async Task AssistantMessage(WebWindow w, JsonObject m, string dir)
    {
        void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); } if (ImageMessages.Contains((string?)m["type"] ?? "")) { await ImageMessage(w, m, dir); return; }
        switch ((string?)m["type"])
        {
            case "engineSave":
                {
                    var n = AiSettings.From(m["settings"] as JsonObject ?? new()); if (n.Problem() is { } bad) { Re(new() { ["error"] = _s["ai.e." + bad, ("d", ""), ("host", n.Host), ("model", n.Model)] }); break; }
                    n.Images = _ai.Images; _ai = n; if ((string?)m["key"] is { } key && n.Host.Length > 0) _secrets.Set(n.SecretName, key.Trim()); _ai.Save(AppPaths.Root); PostAiState(); Re(new() { ["ok"] = true }); break;
                }
            // Vérification : liste des modèles seulement, aucun texte du cours.
            case "engineCheck": await AiRun(w, m, async (e, _, ct) => new() { ["models"] = new JsonArray((await ((AiClient)e).Models(ct)).Select(x => (JsonNode)x).ToArray()) }); break;
            case "engineTry": await AiRun(w, m, async (e, _, ct) => { var t = System.Diagnostics.Stopwatch.StartNew(); await e.Ask("essai", "Reply with one word.", "Say: ready", ct); var s = t.Elapsed.TotalSeconds; return new() { ["text"] = _s[s > 20 && _ai.Mode == AiMode.Local ? "ai.trySlow" : "ai.tryOk", ("s", s.ToString("0.0")), ("model", _ai.Model)] }; }); break;
            case "engineLog": if (File.Exists(_aiLog.File)) Native.Open(Path.GetDirectoryName(_aiLog.File)!); else w.Say(_s["ai.noLog"]); break;
            case "stop": if (_asking.TryGetValue(w, out var c)) c.Cancel(); break;
            case "pickDocs":
                {
                    var d = new Microsoft.Win32.OpenFileDialog { Multiselect = true, Title = _s["ai.pickDocs"], Filter = "Documents|" + string.Join(';', DocText.Extensions.Select(x => "*" + x)) }; var list = new JsonArray(); if (d.ShowDialog(w) == true)
                        foreach (var f in d.FileNames)
                        {
                            var o = new JsonObject { ["name"] = Path.GetFileName(f) }; list.Add(o);
                            try { if (Path.GetExtension(f).Equals(".pdf", StringComparison.OrdinalIgnoreCase)) { Directory.CreateDirectory(dir); var name = Guid.NewGuid().ToString("N") + ".pdf"; File.Copy(f, Path.Combine(dir, name)); w.Map("import", dir); o["pdf"] = "/import/" + name; } else o["text"] = await Task.Run(() => DocText.Read(f)); }
                            catch (AiException e) { o["error"] = AiError(e); }
                            catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException or System.Xml.XmlException) { Log.Error("document", e); o["error"] = _s["ai.e.fileBad"]; }
                        }
                    Re(new() { ["docs"] = list }); break;
                }
            case "courseText": if (_session == null && !await Need()) { Re(new() { ["error"] = NeedReason() }); break; } Re(new() { ["text"] = await CourseText(null) }); break;
            case "plan":
                await AiRun(w, m, async (e, p, ct) => { var lang = (string?)m["lang"] ?? CourseLang; var t = await AiTasks.Condense(e, (string?)m["text"] ?? "", lang, p, ct); var plan = await AiTasks.Plan(e, t, (string?)m["wish"] ?? "", Math.Clamp((int?)m["parts"] ?? 5, 1, 20), lang, ct); return new() { ["text"] = t, ["plan"] = new JsonArray(plan.Select(x => (JsonNode)new JsonObject { ["title"] = x.Title, ["points"] = new JsonArray(x.Points.Select(y => (JsonNode)y).ToArray()) }).ToArray()) }; }); break;
            case "slides":
                await AiRun(w, m, async (e, p, ct) =>
                {
                    var plan = ((m["plan"] as JsonArray) ?? new()).OfType<JsonObject>().Select(x => new PlanPart((string?)x["title"] ?? "", ((x["points"] as JsonArray) ?? new()).Select(y => (string?)y ?? "").ToList())).ToList(); var res = new JsonArray(); var lang = (string?)m["lang"] ?? CourseLang;
                    for (var i = 0; i < plan.Count; i++) { p(i + 1, plan.Count); foreach (var s in await AiTasks.Slides(e, (string?)m["text"] ?? "", plan[i], plan, (string?)m["wish"] ?? "", lang, ct)) res.Add(new JsonObject { ["title"] = s.Title, ["bullets"] = new JsonArray(s.Bullets.Select(b => (JsonNode)b).ToArray()), ["notes"] = s.Notes }); }
                    return new() { ["slides"] = res };
                }); break;
            case "insert": if (_session == null && !await Need()) { Re(new() { ["error"] = NeedReason() }); break; } Re(await InsertDraft(((m["slides"] as JsonArray) ?? new()).OfType<JsonObject>().ToList())); w.Post(DraftState()); break;
            case "reviewed": if (_session is { } ses && _settings != null) { var keys = ((m["keys"] as JsonArray) ?? new()).Select(x => (string?)x).OfType<string>().ToList(); foreach (var k in keys) (ses.Document.Slides[k] as JsonObject)?.Remove("aiDraft"); ses.Save(); } w.Post(DraftState()); break;
            case "goto": await Goto((string?)m["slide"], null); break;
            case "rewrite": await AiRun(w, m, async (e, _, ct) => { var t = (string?)m["text"] ?? ""; if (t.Length > e.Chunk) throw new AiException("tooLong"); var k = (string?)m["kind"] ?? ""; return new() { ["versions"] = new JsonArray((await AiTasks.Rewrite(e, t, AiTasks.Rewrites.ContainsKey(k) ? k : "reword", ct)).Select(x => (JsonNode)x).ToArray()) }; }); break;
        }
    }

    /// <summary>Texte des diapositives (toutes, ou une sélection) et de leurs notes, tel qu'il sera montré à l'auteur avant l'envoi.</summary>
    private async Task<string> CourseText(IReadOnlySet<string>? only)
    {
        if (_session is not { } s || _pipe == null) return ""; if (_conv == null && !await Convert()) return ""; var b = new System.Text.StringBuilder(); var n = 0;
        foreach (var sl in ((_conv!.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>())
        {
            n++; if (only != null && !only.Contains((string)sl["key"]!)) continue; b.Append("# ").Append(_s["ai.slide", ("n", n)]).Append('\n'); foreach (var t in SlideTexts(sl["layers"])) b.Append(t).Append('\n'); if (NarrationContent.Notes(sl) is { Length: > 0 } notes) b.Append(notes).Append('\n'); b.Append('\n');
        }
        return DocText.Clean(b.ToString());
    }
    private static IEnumerable<string> SlideTexts(JsonNode? n)
    {
        if (n is JsonArray a) { foreach (var x in a) foreach (var t in SlideTexts(x)) yield return t; yield break; }
        if (n is not JsonObject o) yield break; if (o["paragraphs"] is JsonArray p) { foreach (var x in p) { var t = string.Concat(((x?["runs"] as JsonArray) ?? new()).Select(r => (string?)r?["text"] ?? "")).Trim(); if (t.Length > 0) yield return t; } yield break; }
        foreach (var (_, v) in o) foreach (var t in SlideTexts(v)) yield return t;
    }

    /// <summary>Diapositives relues par l'auteur, créées à la suite de la diapositive en cours avec le thème de la présentation ; marquées « brouillon de l'IA ».</summary>
    private async Task<JsonObject> InsertDraft(List<JsonObject> slides)
    {
        if (_link is not { } l || _session is not { } s) return new() { ["error"] = _s["error.noHost"] }; if (l.Tracker.SlideIds.Count > 0) _settings?.OnHostSlides(l.Tracker.SlideIds); var ids = s.Document.Slides.Select(k => long.Parse(k.Key[1..], System.Globalization.CultureInfo.InvariantCulture)).ToList();
        var after = l.Tracker.Selection.FirstOrDefault() is > 0 and var sel ? sel : ids.LastOrDefault(); if (after == 0) return new() { ["error"] = _s["quiz.noSlide"] }; var made = 0;
        foreach (var d in slides)
        {
            var id = await l.Gateway.InsertContentSlideAsync(after, (string?)d["title"] ?? "", ((d["bullets"] as JsonArray) ?? new()).Select(x => (string?)x ?? "").Where(x => x.Trim().Length > 0).ToList(), (string?)d["notes"] ?? "", _cts.Token); if (id == null) break;
            ids = s.Document.Slides.Select(k => long.Parse(k.Key[1..], System.Globalization.CultureInfo.InvariantCulture)).ToList(); if (!ids.Contains(id.Value)) { ids.Insert(ids.IndexOf(after) + 1, id.Value); s.Document.SyncSlideOrder(ids); }
            s.Document.Slide(ProjectDocument.SlideKey(id.Value))["aiDraft"] = true; after = id.Value; made++;
        }
        _conv = null; if (made > 0) { s.Save(); _settings?.Push(); Post("preview", new JsonObject { ["type"] = "stale" }); } return made < slides.Count ? new() { ["made"] = made, ["error"] = _s["ai.inserted.some", ("n", made), ("t", slides.Count)] } : new() { ["made"] = made };
    }

    /// <summary>`Eapsilon.exe --diagnostic-ia &lt;adresse&gt; &lt;modèle&gt; &lt;dossier&gt;` : les quatre fonctions sur un texte d'essai, avec un modèle local seulement ; réglages de l'auteur inchangés.</summary>
    public void DiagnoseAi(string url, string model, string dir) => _ = Task.Run(async () =>
    {
        dir = Path.GetFullPath(dir); Directory.CreateDirectory(dir); var o = new JsonObject { ["modele"] = model }; var set = new AiSettings { Mode = AiMode.Local, Url = url.TrimEnd('/'), Model = model };
        const string text = "Le compostage transforme les déchets de cuisine et de jardin en terreau. Il faut mélanger des matières vertes, humides et riches en azote (épluchures, tontes), et des matières brunes, sèches et riches en carbone (feuilles mortes, carton brun), à peu près deux volumes de brun pour un de vert. Le tas doit rester humide comme une éponge essorée et être brassé toutes les deux semaines pour laisser entrer l'air. On évite la viande, le poisson et les produits laitiers, qui attirent les rongeurs. Le compost est mûr après six à douze mois : il est sombre, friable et sent la forêt.";
        async Task Step(string name, Func<IAiEngine, Task<JsonNode>> f) { var t = System.Diagnostics.Stopwatch.StartNew(); JsonNode r; try { using var e = new AiClient(set, null, _aiLog); r = await f(e); } catch (AiException e) { r = AiError(e); } catch (Exception e) { r = e.ToString(); } o[name] = new JsonObject { ["secondes"] = Math.Round(t.Elapsed.TotalSeconds, 1), ["resultat"] = r }; }
        await Step("modeles", async e => new JsonArray((await ((AiClient)e).Models(_cts.Token)).Select(x => (JsonNode)x).ToArray())); List<PlanPart> plan = new();
        await Step("plan", async e => { plan = await AiTasks.Plan(e, text, "Public : débutants", 3, "fr", _cts.Token); return new JsonArray(plan.Select(p => (JsonNode)(p.Title + " : " + string.Join(" ; ", p.Points))).ToArray()); });
        if (plan.Count > 0) await Step("diapositives", async e => new JsonArray((await AiTasks.Slides(e, text, plan[0], plan, "", "fr", _cts.Token)).Select(s => (JsonNode)new JsonObject { ["titre"] = s.Title, ["puces"] = new JsonArray(s.Bullets.Select(b => (JsonNode)b).ToArray()), ["notes"] = s.Notes }).ToArray()));
        await Step("redaction", async e => new JsonArray((await AiTasks.Rewrite(e, text[..190], "simplify", _cts.Token)).Select(x => (JsonNode)x).ToArray()));
        await Step("questions", async e => new JsonArray((await AiTasks.Questions(e, text, 5, new[] { "single", "multiple", "truefalse", "sequence" }, "fr", Array.Empty<string>(), null, _cts.Token)).Select(q => (JsonNode)string.Join(" ¦ ", q.Take(6))).ToArray()));
        await Step("traduction", async e =>
        {
            Unit U(string id, params Tok[] t) => new(id, t); Tok T(string s) => new(TokKind.Text, s); Tok O = new(TokKind.Open, "1"), C = new(TokKind.Close, "1"); var docs = new[] { new TextDoc("d", "Essai", new[] { U("1", T("Le "), O, T("compost"), C, T(" est mûr après six à douze mois.")), U("2", T("Brassez le tas "), new(TokKind.Ph, "1", "**"), T("toutes les deux semaines"), new(TokKind.Ph, "2", "**"), T(".")), U("3", T("Deux volumes de brun pour un de vert")), U("4", T("Bravo, c'est exact !")), U("5", T("Suivant")) }) };
            return new JsonArray((await AiTasks.Translate(e, docs, "fr", "en", "compost = compost\ntas = heap", null, _cts.Token)).Select(x => (JsonNode)(x.Target == null ? "(à traduire) " + AiTasks.Marked(x.Unit.Source) : AiTasks.Marked(x.Target))).ToArray());
        });
        File.WriteAllText(Path.Combine(dir, "ia.json"), o.ToJsonString(new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping })); _wpf.Dispatcher.Invoke(() => _wpf.Shutdown());
    });

    // ------------------------------------------------------------------ questions, depuis l'éditeur de quiz
    private async Task QuizAi(QuizEditing q, JsonObject m)
    {
        var w = q.Window; void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); }
        switch ((string?)m["type"])
        {
            case "aiEngine": w.Post(AiState()); break; case "aiSettings": OpenAssistant("engine"); break; case "aiStop": if (_asking.TryGetValue(w, out var c)) c.Cancel(); break;
            case "aiText": Re(new() { ["text"] = q.Session != null && q.Session == _session ? await CourseText(null) : "" }); break;
            case "aiQuestions": await AiRun(w, m, async (e, p, ct) => new() { ["rows"] = new JsonArray((await AiTasks.Questions(e, (string?)m["text"] ?? "", Math.Clamp((int?)m["count"] ?? 5, 1, 20), ((m["types"] as JsonArray) ?? new()).Select(x => (string?)x ?? "").ToList(), (string?)m["lang"] ?? CourseLang, ((m["existing"] as JsonArray) ?? new()).Select(x => (string?)x ?? ""), p, ct)).Select(r => (JsonNode)new JsonArray(r.Select(x => (JsonNode)x).ToArray())).ToArray()) }); break;
        }
    }

    // ------------------------------------------------------------------ traduction relue côte à côte
    private void OpenReview(ProjectSession s, string src, string trg)
    {
        if (_windows.TryGetValue("review", out var old)) { old.Front(); return; } Extraction? x = null; IReadOnlyList<Translated> done = Array.Empty<Translated>();
        var w = (WebWindow)Window("review", () => new WebWindow(_s, _s["tr.ai"], Page("review"), null, 1180, 820)); var glossary = (string?)(s.Document.Course["glossary"] as JsonObject)?[trg] ?? "";
        w.Message += m => _ = Run("traduction", async () =>
        {
            void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); }
            switch ((string?)m["type"])
            {
                case "ready":
                    {
                        s.Save(); var copy = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "traduction-ia.pptx"); await CopyPresentation(s, _link, copy); x = await Task.Run(() => CourseTexts.Extract(copy, s.DataDir, src)); try { File.Delete(copy); } catch (IOException) { }
                        w.Post(AiState()); w.Post(new JsonObject { ["type"] = "texts", ["src"] = LangName(src), ["trg"] = LangName(trg), ["trgTag"] = trg, ["n"] = x.Docs.Sum(d => d.Units.Count), ["chars"] = x.Docs.Sum(d => d.Units.Sum(u => Inline.Plain(u.Source).Length)), ["glossary"] = glossary, ["out"] = x.Out.Count == 0 ? null : _s["tr.out"] + " " + string.Join(", ", x.Out.Select(o => _s["tr.out." + o.Key, ("n", o.Value)])) + "." }); break;
                    }
                case "stop": if (_asking.TryGetValue(w, out var c)) c.Cancel(); break; case "aiSettings": OpenAssistant("engine"); break;
                case "translate":
                    {
                        if (x == null) return; glossary = (string?)m["glossary"] ?? ""; var g = s.Document.Course["glossary"] as JsonObject; if (g == null) s.Document.Course["glossary"] = g = new JsonObject(); if (glossary.Trim().Length > 0) g[trg] = glossary; else g.Remove(trg); if (g.Count == 0) s.Document.Course.Remove("glossary"); if (_session == s) s.Save();
                        await AiRun(w, m, async (e, p, ct) => { done = await AiTasks.Translate(e, x.Docs, src, trg, glossary, p, ct); return new() { ["rows"] = new JsonArray(done.Select((t, i) => (JsonNode)new JsonObject { ["i"] = i, ["where"] = t.Name, ["note"] = t.Unit.Note, ["s"] = AiTasks.Marked(t.Unit.Source), ["t"] = t.Target == null ? "" : AiTasks.Marked(t.Target), ["same"] = t.Target != null && Inline.Key(t.Target) == Inline.Key(t.Unit.Source) }).ToArray()) }; }); break;
                    }
                case "create": case "xliff":
                    {
                        if (_session != s) { Re(new() { ["error"] = _s["tr.otherCourse"] }); return; } var units = new Dictionary<(string, string), XliffUnit>(); var bad = new JsonArray(); for (var i = 0; i < done.Count; i++) units[(done[i].Doc, done[i].Unit.Id)] = new(done[i].Unit.Source, null);
                        foreach (var r in ((m["rows"] as JsonArray) ?? new()).OfType<JsonObject>()) { var i = (int?)r["i"] ?? -1; if (i < 0 || i >= done.Count) continue; var t = AiTasks.Unmark((string?)r["t"] ?? "", done[i].Unit.Source); if (Inline.Plain(t).Trim().Length == 0 && t.Count == 0) continue; if (!AiTasks.Sound(done[i].Unit.Source, t)) { bad.Add(i); continue; } units[(done[i].Doc, done[i].Unit.Id)] = new(done[i].Unit.Source, t); }
                        if (bad.Count > 0) { Re(new() { ["bad"] = bad, ["error"] = _s["tr.ai.marks", ("n", bad.Count)] }); return; } if (units.Values.All(u => u.Target == null)) { Re(new() { ["error"] = _s["tr.empty"] }); return; }
                        _said.Clear(); _made = null; await CreateTranslated(s, new XliffFile(s.Document.ProjectId, src, trg, units)); Re(new() { ["said"] = new JsonArray(_said.Select(t => (JsonNode)t).ToArray()), ["file"] = _made }); if (_windows.TryGetValue("translate", out var p)) (p as PanelWindow)?.Refresh(); break;
                    }
                case "open": if (_made is { } made) Guard("ouverture", () => Native.Open(made)); break;
            }
        });
    }
}
