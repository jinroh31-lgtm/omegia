using System.IO;
using System.Text.Json.Nodes;
using Loriot.App.Ui;
using Loriot.Project;

namespace Loriot.App;

/// <summary>Variables et conditions (F-200) : la page montre le vrai module (dossier temporaire à part de l'aperçu) et enregistre à chaque changement.</summary>
internal sealed partial class AppHost
{
    private async Task ShowLogic(string? slide)
    {
        if (_session == null && !await Need() || _session is not { } s) return; var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "logique"); slide ??= ActiveKey(0);
        Window("logic", () =>
        {
            var w = new WebWindow(_s, _s["module.logic"], Page("logic"), dir, 1360, 860);
            w.Message += m => _ = Run("variables", async () =>
            {
                if (_session != s) return;
                switch ((string?)m["type"])
                {
                    case "ready": w.Post(new JsonObject { ["type"] = "init", ["logic"] = s.Document.Course["logic"]?.DeepClone(), ["readOnly"] = s.ReadOnly }); await BuildPreview(dir, null, slide, "logic"); break;
                    case "refresh": await BuildPreview(dir, null, (string?)m["slide"], "logic"); break;
                    case "save": if (s.ReadOnly || m["logic"] is not JsonObject l) break; s.Document.Course["logic"] = l.DeepClone(); s.Save(); Post("scenario", new JsonObject { ["type"] = "vars", ["vars"] = l["vars"]?.DeepClone() }); Post("preview", new JsonObject { ["type"] = "stale" }); break;
                }
            });
            return w;
        });
    }
}
