using System.IO;
using System.Text.Json.Nodes;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Fenêtre « Ordre de lecture » (F-189) : l'ordre dans lequel un lecteur d'écran annonce les objets ; gardé dans le projet, PowerPoint n'est pas touché.</summary>
internal sealed partial class AppHost
{
    private async Task ShowReading(long active)
    {
        if (_session is not { } s) return; var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "lecture"); Directory.CreateDirectory(dir); var turn = 0; var slide = ActiveKey(active);
        if (slide != null && _windows.TryGetValue("reading", out var open)) open.Dispatcher.Invoke(() => (open as WebWindow)?.Post(new JsonObject { ["type"] = "slide", ["slide"] = slide }));
        Window("reading", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdReading"], Page("reading"), null, 1280, 800); w.Map("img", dir);
            w.Message += m => _ = Run("ordre de lecture", async () =>
            {
                if (_session != s) return;
                switch ((string?)m["type"])
                {
                    case "ready": case "refresh": await List(); break;
                    case "picture": await Picture((string?)m["slide"] ?? ""); break;
                    case "describe": await ShowAlt(long.TryParse(((string?)m["slide"] ?? "").TrimStart('s'), out var a) ? a : 0); break;
                    case "goto": await Goto((string?)m["slide"], null); break;
                    case "save":
                        if (s.ReadOnly || (string?)m["slide"] is not { } key) break; if (s.Document.Slides[key] is not JsonObject set) s.Document.Slides[key] = set = new JsonObject();
                        ReadingOrder.Save(set, (m["order"] as JsonArray)?.Select(x => (string?)x ?? "").Where(x => x.Length > 0).ToList()); s.Save(); Post("preview", new JsonObject { ["type"] = "stale" }); break;
                }
            });
            async Task List()
            {
                turn++; w.Post(new JsonObject { ["type"] = "loading" }); if (!await Convert() || _conv is not { } conv || _session != s) { w.Post(new JsonObject { ["type"] = "failed" }); return; }
                foreach (var f in Directory.EnumerateFiles(dir)) try { File.Delete(f); } catch (IOException) { }
                double cx = (double?)conv.Model["slideSize"]?["cx"] ?? 12192000, cy = (double?)conv.Model["slideSize"]?["cy"] ?? 6858000; var l = new JsonArray(); var n = 0;
                foreach (var sl in ((conv.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>())
                {
                    n++; var key = (string)sl["key"]!; var set = s.Document.Slides[key] as JsonObject; var items = ReadingItems.Of(sl, cx, cy);
                    l.Add(new JsonObject
                    {
                        ["key"] = key, ["n"] = n, ["title"] = PlayerConfigBuilder.SlideTitle(sl, set), ["order"] = ReadingOrder.Saved(set) == null ? null : new JsonArray(ReadingOrder.Of(sl, set).Select(x => (JsonNode)x).ToArray()),
                        ["items"] = new JsonArray(items.Select(i => (JsonNode)new JsonObject { ["id"] = i.Id, ["name"] = i.Name, ["role"] = i.Role, ["text"] = i.Text, ["quiet"] = i.Quiet, ["theme"] = i.Theme, ["noAlt"] = i.NoAlt, ["x"] = i.X, ["y"] = i.Y, ["w"] = i.W, ["h"] = i.H }).ToArray()),
                    });
                }
                w.Post(new JsonObject { ["type"] = "init", ["slides"] = l, ["ratio"] = cx / Math.Max(1, cy), ["lang"] = CourseLang, ["readOnly"] = s.ReadOnly, ["active"] = slide });
            }
            async Task Picture(string key)
            {
                var file = $"{turn}-{key}.png"; var path = Path.Combine(dir, file); var ok = File.Exists(path);
                if (!ok && _link is { } k && long.TryParse(key.TrimStart('s'), out var id)) try { var r = await k.Gateway.ExportSlideAsync(id, path, 1280, _cts.Token); ok = r.Status == WriteStatus.Written && File.Exists(path); } catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException) { Log.Error("image de la diapositive", e); }
                w.Post(new JsonObject { ["type"] = "picture", ["slide"] = key, ["src"] = ok ? "/img/" + file : null });
            }
            return w;
        });
        await Task.CompletedTask;
    }
}
