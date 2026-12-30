using System.IO;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Loriot.App.Ui;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Habillage du lecteur (F-136, F-056) : la page montre le vrai lecteur ; un habillage s'exporte et s'importe avec son logo.</summary>
internal sealed partial class AppHost
{
    private const string LookFormat = "omegia.look"; private const int LogoMax = 2_000_000, BackMax = 6_000_000;
    private static readonly Dictionary<string, string> LogoTypes = new(StringComparer.OrdinalIgnoreCase) { [".png"] = "image/png", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".svg"] = "image/svg+xml", [".webp"] = "image/webp", [".gif"] = "image/gif" };

    private static (string Ref, string Src) StoreLogo(ProjectSession s, byte[] data, string ext, string kind = "logo")
    {
        var r = $"media/{(kind == "logo" ? "logo" : "fond")}-" + System.Convert.ToHexString(SHA256.HashData(data))[..10].ToLowerInvariant() + ext.ToLowerInvariant(); var to = Path.Combine(s.DataDir, r.Replace('/', Path.DirectorySeparatorChar)); Directory.CreateDirectory(Path.GetDirectoryName(to)!); AtomicFile.Write(to, data); return (r, DataUri(data, ext));
    }
    private static string DataUri(byte[] d, string ext) => $"data:{LogoTypes[ext]};base64,{System.Convert.ToBase64String(d)}";
    /// <summary>Habillage tel que la page le montre : logo joint en données, jamais un chemin du poste.</summary>
    private static JsonObject? LookForPage(ProjectSession s)
    {
        if (s.Document.Course["look"] is not JsonObject k) return null; var o = (JsonObject)k.DeepClone(); o.Remove("low"); foreach (var n in new[] { "logo", "backdrop" }) if (o[n] is JsonObject g) { var f = QuizContent.MediaFile(s.DataDir, (string?)g["ref"] ?? ""); if (f == null || !LogoTypes.ContainsKey(Path.GetExtension(f))) o.Remove(n); else g["src"] = DataUri(File.ReadAllBytes(f), Path.GetExtension(f)); } return o;
    }

    private async Task ShowLook()
    {
        if (_session is not { } s) return; var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "habillage"); var slide = ActiveKey(0); var lang = CourseLang.Split('-')[0].ToLowerInvariant();
        Window("look", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdSkin"], Page("look"), dir, 1360, 860); void Said(string t, bool bad = false) => w.Post(new JsonObject { ["type"] = "said", ["text"] = t, ["bad"] = bad });
            async Task Show(string? at) { await BuildPreview(dir, null, at, "look"); w.Post(new JsonObject { ["type"] = "deck", ["deck"] = LookContent.Deck(_conv?.Model) }); }
            w.Message += m => _ = Run("habillage", async () =>
            {
                if (_session != s) return;
                switch ((string?)m["type"])
                {
                    case "ready":
                        {
                            var own = new JsonObject(); foreach (var (k, v) in s.Document.Slides) if ((string?)v?["look"] is { } l) own[k] = l;
                            w.Post(new JsonObject { ["type"] = "init", ["look"] = LookForPage(s), ["slides"] = own, ["words"] = (s.Document.Course["words"] as JsonObject)?[lang]?.DeepClone(), ["readOnly"] = s.ReadOnly }); await Show(slide); break;
                        }
                    case "refresh": await Show((string?)m["slide"]); break;
                    case "save": if (!s.ReadOnly) { SaveLook(s, m, lang); Post("preview", new JsonObject { ["type"] = "stale" }); } break;
                    case "pickLogo":
                        {
                            var d = new Microsoft.Win32.OpenFileDialog { Filter = "Images|" + string.Join(';', LogoTypes.Keys.Select(x => "*" + x)) }; if (s.ReadOnly || d.ShowDialog(w) != true) break; var back = (string?)m["what"] == "backdrop"; if (new FileInfo(d.FileName).Length > (back ? BackMax : LogoMax)) { Said(_s[back ? "look.backBig" : "look.logoBig"], true); break; }
                            var (r, src) = StoreLogo(s, File.ReadAllBytes(d.FileName), Path.GetExtension(d.FileName), back ? "backdrop" : "logo"); w.Post(new JsonObject { ["type"] = "logo", ["what"] = back ? "backdrop" : "logo", ["ref"] = r, ["src"] = src, ["name"] = Path.GetFileName(d.FileName) }); break;
                        }
                    case "export":
                        {
                            var d = new Microsoft.Win32.SaveFileDialog { FileName = _s["look.file"] + ".omegia-look", Filter = _s["look.type"] + "|*.omegia-look", InitialDirectory = Path.GetDirectoryName(s.PresentationPath) }; if (LookForPage(s) is not { } k || d.ShowDialog(w) != true) break;
                            (k["logo"] as JsonObject)?.Remove("ref"); (k["backdrop"] as JsonObject)?.Remove("ref"); AtomicFile.Write(d.FileName, DeterministicJson.ToBytes(new JsonObject { ["format"] = LookFormat, ["version"] = 1, ["look"] = k })); Said(_s["look.exported", ("file", d.FileName)]); break;
                        }
                    case "import":
                        {
                            var d = new Microsoft.Win32.OpenFileDialog { Filter = _s["look.type"] + "|*.omegia-look;*.eapsilon-look" }; if (s.ReadOnly || d.ShowDialog(w) != true) break; if (ReadLook(s, d.FileName) is not { } k) { Said(_s["look.bad"], true); break; }
                            w.Post(new JsonObject { ["type"] = "imported", ["look"] = k, ["said"] = _s["look.imported", ("file", Path.GetFileName(d.FileName))] }); break;
                        }
                }
            });
            return w;
        });
        await Task.CompletedTask;
    }

    private static void SaveLook(ProjectSession s, JsonObject m, string lang)
    {
        var c = s.Document.Course; if (m["look"] is JsonObject k)
        {
            var o = LookContent.Clean(k); if (k["logo"] is JsonObject g && (string?)g["ref"] is { } r && QuizContent.MediaFile(s.DataDir, r) != null) o["logo"] = LookContent.Image("logo", g, new JsonObject { ["ref"] = r, ["name"] = (string?)g["name"] ?? "", ["alt"] = (string?)g["alt"] ?? "", ["link"] = (string?)g["link"] ?? "" });
            if (k["backdrop"] is JsonObject b && (string?)b["ref"] is { } br && QuizContent.MediaFile(s.DataDir, br) != null) o["backdrop"] = LookContent.Image("backdrop", b, new JsonObject { ["ref"] = br, ["name"] = (string?)b["name"] ?? "" }); if ((int?)m["low"] is > 0 and var low) o["low"] = low; c["look"] = o;
        }
        else c.Remove("look");
        var own = m["slides"] as JsonObject; foreach (var (key, v) in s.Document.Slides.ToList()) if (v is JsonObject x) { if ((string?)own?[key] is { Length: > 0 } l) x["look"] = l; else x.Remove("look"); }
        var all = c["words"] as JsonObject ?? new(); var words = new JsonObject(); foreach (var (id, v) in (m["words"] as JsonObject) ?? new()) if (v is JsonValue j && j.TryGetValue<string>(out var t) && t.Trim().Length > 0) words[id] = t.Trim();
        if (words.Count > 0) all[lang] = words; else all.Remove(lang); if (all.Count == 0) c.Remove("words"); else if (all.Parent == null) c["words"] = all; s.Save();
    }
    /// <summary>Habillage importé, logo rangé dans le projet ; null si le fichier n'en est pas un.</summary>
    private static JsonObject? ReadLook(ProjectSession s, string file)
    {
        try
        {
            if (new FileInfo(file).Length > 2 * (LogoMax + BackMax) || JsonNode.Parse(File.ReadAllText(file)) is not JsonObject f || FormerName.Format(f) != LookFormat || f["look"] is not JsonObject k) return null; var o = LookContent.Clean(k);
            if (k["logo"] is JsonObject g && (string?)g["src"] is { } u && System.Text.RegularExpressions.Regex.Match(u, "^data:([a-z+/]+);base64,(.+)$") is { Success: true } x && LogoTypes.FirstOrDefault(t => t.Value == x.Groups[1].Value).Key is { } ext) { var (r, src) = StoreLogo(s, System.Convert.FromBase64String(x.Groups[2].Value), ext); o["logo"] = new JsonObject { ["ref"] = r, ["src"] = src, ["name"] = (string?)g["name"] ?? "", ["alt"] = (string?)g["alt"] ?? "", ["link"] = (string?)g["link"] ?? "" }; LookContent.Image("logo", g, (JsonObject)o["logo"]!); }
            if (k["backdrop"] is JsonObject b && (string?)b["src"] is { } bu && System.Text.RegularExpressions.Regex.Match(bu, "^data:([a-z+/]+);base64,(.+)$") is { Success: true } y && LogoTypes.FirstOrDefault(t => t.Value == y.Groups[1].Value).Key is { } bext) { var (r, src) = StoreLogo(s, System.Convert.FromBase64String(y.Groups[2].Value), bext, "backdrop"); o["backdrop"] = LookContent.Image("backdrop", b, new JsonObject { ["ref"] = r, ["src"] = src, ["name"] = (string?)b["name"] ?? "" }); }
            return o;
        }
        catch (Exception e) when (e is System.Text.Json.JsonException or FormatException or IOException or InvalidOperationException) { Log.Error("habillage importé", e); return null; }
    }
}
