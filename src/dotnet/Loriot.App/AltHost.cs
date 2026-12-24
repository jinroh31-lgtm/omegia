using System.IO;
using System.Text.Json.Nodes;
using Loriot.App.Ai;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Descriptions des images (F-165, F-208) : lues dans PowerPoint, écrites dans PowerPoint ; le moteur d'IA propose, l'auteur choisit.</summary>
internal sealed partial class AppHost
{
    private static readonly HashSet<string> Shown = new(StringComparer.OrdinalIgnoreCase) { ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".bmp" };

    private async Task ShowAlt(long active)
    {
        if (_session is not { } s) return; var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "descriptions"); Directory.CreateDirectory(dir); var turn = 0;
        Window("alt", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdAltText"], Page("alt"), null, 1100, 800); w.Map("img", dir);
            w.Message += m => _ = Run("descriptions", async () =>
            {
                if (_session != s) return; void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); }
                switch ((string?)m["type"])
                {
                    case "ready": w.Post(AiState()); await List(); break;
                    case "refresh": await List(); break;
                    case "set":
                        {
                            if (_link is not { } l || s.ReadOnly || !long.TryParse(((string?)m["slide"] ?? "").TrimStart('s'), out var sl) || (int?)m["shape"] is not { } sh) { Re(new() { ["error"] = _s["error.noHost"] }); break; }
                            WriteResult? r = null; if ((bool?)m["decorative"] is { } deco) r = await l.Gateway.SetDecorativeAsync(sl, sh, deco, _cts.Token); if (r?.Status != WriteStatus.Refused && (string?)m["text"] is { } t) r = await l.Gateway.SetAltTextAsync(sl, sh, t.Trim(), _cts.Token);
                            if (r is { Status: WriteStatus.Refused }) Re(new() { ["error"] = _s["alt.refused", ("e", r.Reason ?? "")] }); else { Post("preview", new JsonObject { ["type"] = "stale" }); Re(new() { ["queued"] = r?.Status == WriteStatus.Queued }); } break;
                        }
                    case "see": await AiRun(w, m, async (e, _, ct) => new() { ["text"] = await AiTasks.See(e, Bytes(m), ct) }); break;
                    case "describe": await AiRun(w, m, async (e, _, ct) => { var (l, deco) = await AiTasks.Describe(e, Bytes(m), (string?)m["context"] ?? "", CourseLang, ct); return new() { ["versions"] = new JsonArray(l.Select(x => (JsonNode)x).ToArray()), ["decorative"] = deco }; }); break;
                    case "stop": if (_asking.TryGetValue(w, out var c)) c.Cancel(); break;
                    case "aiSettings": OpenAssistant("engine"); break;
                    case "goto": await Goto((string?)m["slide"], (long?)m["shape"]); break;
                }
            });
            async Task List()
            {
                var mine = ++turn; w.Post(new JsonObject { ["type"] = "loading" }); if (!await Convert() || _conv is not { } conv || _session != s) { w.Post(new JsonObject { ["type"] = "failed" }); return; } var l = new JsonArray(); var todo = new List<(string Slide, int Shape, string? Image)>(); var n = 0;
                foreach (var sl in ((conv.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>())
                {
                    n++; var key = (string)sl["key"]!; var title = PlayerConfigBuilder.SlideTitle(sl, s.Document.Slides[key] as JsonObject); var text = string.Join(" ", SlideTexts(sl["layers"])); if (text.Length > 500) text = text[..500];
                    foreach (var x in AltText.Of(sl)) { l.Add(new JsonObject { ["slide"] = key, ["n"] = n, ["title"] = title, ["context"] = text, ["shape"] = x.Shape, ["name"] = x.Name, ["kind"] = x.Kind, ["alt"] = x.Alt, ["decorative"] = x.Decorative }); todo.Add((key, x.Shape, x.Image)); }
                }
                w.Post(new JsonObject { ["type"] = "items", ["items"] = l, ["readOnly"] = s.ReadOnly || _link == null, ["active"] = ActiveKey(active) }); foreach (var f in Directory.EnumerateFiles(dir)) try { File.Delete(f); } catch (IOException) { }
                for (var i = 0; i < todo.Count && mine == turn && _session == s; i++)
                {
                    var (key, shape, image) = todo[i]; string? file = null;
                    try
                    {
                        if (image != null && conv.Assets.TryGetValue(image, out var a) && Shown.Contains(a.Ext)) { file = $"{mine}-{i}{a.Ext.ToLowerInvariant()}"; await File.WriteAllBytesAsync(Path.Combine(dir, file), a.Data, _cts.Token); }
                        else if (_link is { } k && long.TryParse(key.TrimStart('s'), out var id)) { file = $"{mine}-{i}.png"; var r = await k.Gateway.ExportShapeAsync(id, shape, Path.Combine(dir, file), false, _cts.Token); if (r.Status != WriteStatus.Written || !File.Exists(Path.Combine(dir, file))) file = null; }   // graphique, schéma, dessin : dessiné par PowerPoint
                    }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException) { Log.Error("vignette", e); file = null; }
                    w.Post(new JsonObject { ["type"] = "thumb", ["i"] = i, ["src"] = file == null ? null : "/img/" + file });
                }
            }
            return w;
        });
        await Task.CompletedTask;
    }
    private static byte[] Bytes(JsonObject m) { var t = (string?)m["image"] ?? ""; if (t.Length is 0 or > 6_000_000) throw new AiException("noImage"); try { return System.Convert.FromBase64String(t); } catch (FormatException) { throw new AiException("noImage"); } }
}
