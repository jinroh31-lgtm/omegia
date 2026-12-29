using System.IO;
using System.Globalization;
using System.Text.Json.Nodes;
using Loriot.App.Ui;
using Loriot.Project;
using Loriot.Publish.Checks;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Parcours scénarisé : schéma des diapositives et des blocs qui les relient ; enregistré à chaque changement, les diapositives sont créées dans PowerPoint.</summary>
internal sealed partial class AppHost
{
    private async Task ShowScenario()
    {
        if (_session == null && !await Need() || _session is not { } s) return; if (_link is { Tracker.SlideIds.Count: > 0 } l) _settings?.OnHostSlides(l.Tracker.SlideIds);
        var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "parcours");
        Window("scenario", () =>
        {
            var w = new WebWindow(_s, _s["module.scenario"], Page("scenario"), dir, 1480, 900);
            w.Message += m => _ = Run("parcours", () => ScenarioMessage(s, w, dir, m));
            return w;
        });
    }

    private JsonObject ScenarioSlides(ProjectSession s, string type)
    {
        var list = new JsonArray(); var model = ((_conv?.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>().ToList();
        foreach (var (key, set) in s.Document.Slides)
        {
            var m = model.FirstOrDefault(x => (string?)x["key"] == key); var o = new JsonObject { ["key"] = key, ["title"] = (string?)set?["titleOverride"] ?? (string?)m?["title"]?["auto"] ?? "", ["hidden"] = (bool?)m?["hidden"] ?? false };
            if (set?["content"] is JsonObject c && (ContentKind.All.FirstOrDefault(k => (string?)c["kind"] == k.Prop) ?? ContentKind.All.FirstOrDefault(k => c[k.Prop] != null)) is { } kind) o["content"] = new JsonObject { ["kind"] = kind.Prop, ["onPass"] = c["onPass"]?.DeepClone(), ["onFail"] = c["onFail"]?.DeepClone() };
            if (set?["nav"]?["next"] is { } next) o["next"] = next.DeepClone(); list.Add(o);
        }
        return new JsonObject { ["type"] = type, ["slides"] = list, ["jumps"] = new JsonArray(ScenarioCheck.Jumps(s.Document, model).Select(j => (JsonNode)new JsonArray(j.From, j.To)).ToArray()) };
    }
    /// <summary>Diapositive ajoutée, retirée ou garnie d'un quiz : le schéma ouvert se met à jour.</summary>
    private void PushScenario() { if (_session is { } s && _windows.ContainsKey("scenario")) Post("scenario", ScenarioSlides(s, "slides")); }

    private async Task ScenarioMessage(ProjectSession s, WebWindow w, string dir, JsonObject m)
    {
        if (_session != s) return; var key = (string?)m["slide"]; ContentKind? Kind() => ContentKind.All.FirstOrDefault(k => k.Prop == (string?)m["kind"]);
        switch ((string?)m["type"])
        {
            case "ready":
                var o = ScenarioSlides(s, "init"); o["scenario"] = s.Document.Course["scenario"]?.DeepClone(); o["vars"] = s.Document.Course["logic"]?["vars"]?.DeepClone() ?? new JsonArray(); o["only"] = (string?)s.Document.Course["navigation"] is "limited" or "forward"; o["readOnly"] = s.ReadOnly; o["host"] = _link != null;
                w.Post(o); await BuildPreview(dir, null, null, "scenario"); PushScenario(); break;
            case "refresh": await BuildPreview(dir, null, null, "scenario"); PushScenario(); break;
            case "save":
                if (s.ReadOnly || m["scenario"] is not JsonObject f) break; var course = s.Document.Course; course["scenario"] = f.DeepClone();
                if (m["vars"] is JsonArray v && !JsonNode.DeepEquals(v, course["logic"]?["vars"] ?? new JsonArray()))
                {
                    if (course["logic"] is not JsonObject g) course["logic"] = g = new JsonObject { ["on"] = false, ["vars"] = new JsonArray(), ["states"] = new JsonObject(), ["rules"] = new JsonArray() };
                    g["vars"] = v.DeepClone(); Post("logic", new JsonObject { ["type"] = "init", ["logic"] = g.DeepClone(), ["readOnly"] = false });
                }
                s.Save(); Post("preview", new JsonObject { ["type"] = "stale" }); break;
            case "only": if (s.ReadOnly) break; _settings!.Service.Undo.Do("action.course", _ => s.Document.Course["navigation"] = (bool?)m["on"] == true ? "limited" : "free"); s.Save(); _settings.Push(); PushRibbon(); break;
            case "open": if (key == null || s.Document.Slides[key] is not JsonObject set) break; if (Kind() is not { } k) { await Goto(key, null); break; } var id = (string?)set["content"]?[k.Prop]; EditQuiz(new QuizStore(s.DataDir, k), s, id, key, id != null, id == null ? "current" : null); break;
            case "create": if (key != null || (key = (string?)m["after"]) is { Length: > 0 }) await ScenarioCreate(s, key, Kind()); else w.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["quiz.noSlide"] }); break;
        }
    }

    private async Task ScenarioCreate(ProjectSession s, string after, ContentKind? kind)
    {
        if (kind != null) { EditQuiz(new QuizStore(s.DataDir, kind), s, null, after, false); return; }
        var id = _link is { } l && long.TryParse(after[1..], NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? await l.Gateway.InsertSlideAfterAsync(n, _s["scenario.newSlide"], _cts.Token) : null;
        if (id == null) { Post("scenario", new JsonObject { ["type"] = "notice", ["text"] = _s["quiz.insertFailed"] }); return; }
        Placed(s, id.Value, after); s.Save(); _settings?.Push(); PushScenario(); Post("preview", new JsonObject { ["type"] = "stale" });
    }
    /// <summary>La liste de l'hôte peut arriver après : la nouvelle diapositive est placée tout de suite à son rang.</summary>
    private void Placed(ProjectSession s, long id, string after)
    {
        var ids = s.Document.Slides.Select(k => long.Parse(k.Key[1..], CultureInfo.InvariantCulture)).ToList(); if (!ids.Contains(id)) { var at = ids.IndexOf(long.Parse(after[1..], CultureInfo.InvariantCulture)); ids.Insert(at < 0 ? ids.Count : at + 1, id); s.Document.SyncSlideOrder(ids); }
        _conv = null;
    }
}
