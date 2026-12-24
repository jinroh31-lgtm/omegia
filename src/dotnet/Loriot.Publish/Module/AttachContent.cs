using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loriot.Project;

namespace Loriot.Publish.Module;

/// <summary>Documents et liens d'accompagnement (F-060) : rangés dans `media/` du projet, copiés sous `files/_documents/` du module.</summary>
public static class DocsContent
{
    /// <summary>Programmes et scripts : bloqués par les plateformes et les messageries, jamais joints.</summary>
    public static readonly string[] Refused = { ".exe", ".msi", ".bat", ".cmd", ".com", ".scr", ".ps1", ".vbs", ".js", ".jse", ".wsf", ".lnk", ".dll", ".reg", ".hta", ".jar" };
    public static IEnumerable<JsonObject> Items(ProjectDocument p) => ((p.Course["docs"] as JsonArray) ?? new()).OfType<JsonObject>();
    public static bool IsWeb(string? u) => Uri.TryCreate(u, UriKind.Absolute, out var a) && a.Scheme is "https" or "http" && a.Host.Length > 0;
    public static JsonArray Clean(JsonArray? l)
    {
        var o = new JsonArray(); foreach (var d in (l ?? new()).OfType<JsonObject>().Take(300))
        {
            if (S(d, "id") is not { } id || !Regex.IsMatch(id, "^[A-Za-z0-9_-]{1,40}$")) continue; var x = new JsonObject { ["id"] = id, ["title"] = (S(d, "title") ?? "").Trim() };
            if (S(d, "ref") is { } r) { if (!r.StartsWith("media/", StringComparison.Ordinal) || !ProjectArchive.IsSafe(r)) continue; x["ref"] = r; x["name"] = S(d, "name") ?? Path.GetFileName(r); if (d["size"] is JsonValue v && v.TryGetValue<double>(out var n) && n >= 0) x["size"] = (long)n; }
            else { x["url"] = (S(d, "url") ?? "").Trim(); if (S(d, "check") is "ok" or "gone" or "unreachable") x["check"] = S(d, "check"); } o.Add(x);
        }
        return o;
    }
    /// <summary>Un lien de PowerPoint vers un fichier voisin disparu retrouve la pièce jointe du même nom.</summary>
    public static string? Find(ProjectDocument p, string? contentDir, string rel)
    {
        if (contentDir == null) return null; var name = Uri.UnescapeDataString(rel.Replace('\\', '/').Split('/')[^1]); return Items(p).Where(d => string.Equals(S(d, "name"), name, StringComparison.OrdinalIgnoreCase)).Select(d => QuizContent.MediaFile(contentDir, S(d, "ref") ?? "")).FirstOrDefault(f => f != null);
    }
    internal static JsonArray Config(ProjectDocument p, string? contentDir, SortedDictionary<string, byte[]> files, List<string> notes)
    {
        var o = new JsonArray(); var used = new HashSet<string>(files.Keys, StringComparer.OrdinalIgnoreCase);
        foreach (var d in Items(p))
        {
            var t = S(d, "title") ?? ""; if (S(d, "ref") is not { } r) { if (IsWeb(S(d, "url"))) o.Add(new JsonObject { ["title"] = t, ["url"] = S(d, "url") }); continue; }
            if (contentDir == null || QuizContent.MediaFile(contentDir, r) is not { } f) { notes.Add("mediaIntrouvable:" + r); continue; }
            var name = S(d, "name") ?? Path.GetFileName(r); var ext = ModulePublisher.SafeName(Path.GetExtension(name)); var stem = ModulePublisher.SafeName(Path.GetFileNameWithoutExtension(name)); if (stem.Length > 60) stem = stem[..60]; var n = 1; var path = $"_documents/{stem}{ext}"; while (!used.Add("files/" + path)) path = $"_documents/{stem}-{++n}{ext}";
            var b = File.ReadAllBytes(f); files["files/" + path] = b; o.Add(new JsonObject { ["title"] = t, ["path"] = path, ["name"] = name, ["size"] = b.Length });
        }
        return o;
    }
    internal static string? S(JsonObject? o, string k) => o?[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}

/// <summary>
/// Contenus web posés sur les diapositives (F-062) : adresse, fichier HTML (seul ou avec son dossier) ou code d'intégration.
/// Le module ne les montre que dans un cadre privé de son origine : ils ne peuvent ni lire ni modifier le lecteur.
/// </summary>
public static class WebContent
{
    public const long Heavy = 50_000_000, Max = 300_000_000; public const int MaxFiles = 5000;
    /// <summary>Mêmes droits que le lecteur (`attach.ts`) : scripts et formulaires, jamais l'origine du module.</summary>
    private const string Sandbox = "allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-presentation";
    public static IEnumerable<JsonObject> Items(ProjectDocument p, string key) => ((p.Slides[key]?["web"] as JsonArray) ?? new()).OfType<JsonObject>();
    public static string DirOf(string contentDir, string dir) => Path.Combine(contentDir, "web", dir);
    public static bool HasRemote(ProjectDocument p) => p.Slides.Any(s => Items(p, s.Key).Any(i => Mode(i) == "url" && S(i, "show") != "window"));
    public static string Mode(JsonObject i) => S(i, "mode") is "file" or "code" ? S(i, "mode")! : "url";

    public static JsonArray Clean(JsonArray? l)
    {
        var o = new JsonArray(); static double N(JsonObject x, string k, double d, double a, double b) => x[k] is JsonValue v && v.TryGetValue<double>(out var n) && double.IsFinite(n) ? Math.Round(Math.Clamp(n, a, b), 2) : d;
        foreach (var i in (l ?? new()).OfType<JsonObject>().Take(20))
        {
            if (!Id(S(i, "id"))) continue; var m = Mode(i); var x = new JsonObject { ["id"] = S(i, "id"), ["title"] = (S(i, "title") ?? "").Trim(), ["mode"] = m };
            if (m == "url") { x["url"] = (S(i, "url") ?? "").Trim(); if (S(i, "check") is "ok" or "refused" or "gone" or "unreachable") x["check"] = S(i, "check"); }
            else if (m == "code") { var c = S(i, "code") ?? ""; x["code"] = c.Length > 200_000 ? c[..200_000] : c; }
            else { if (Id(S(i, "dir")) && S(i, "entry") is { Length: > 0 } e && ProjectArchive.IsSafe(e)) { x["dir"] = S(i, "dir"); x["entry"] = e; x["count"] = (int)N(i, "count", 1, 0, 1e6); x["bytes"] = (long)N(i, "bytes", 0, 0, 1e12); } }
            x["show"] = S(i, "show") == "window" ? "window" : "frame"; if (S(i, "win") is "full" or "tab") x["win"] = S(i, "win"); x["ww"] = (int)N(i, "ww", 1024, 200, 4000); x["wh"] = (int)N(i, "wh", 720, 150, 4000);
            var w = N(i, "w", 60, 4, 100); var h = N(i, "h", 60, 4, 100); x["x"] = N(i, "x", 20, 0, 100 - w); x["y"] = N(i, "y", 25, 0, 100 - h); x["w"] = w; x["h"] = h; if (N(i, "delay", 0, 0, 3600) is > 0 and var d) x["delay"] = d; o.Add(x);
        }
        return o;
    }

    /// <summary>Contenus lus par le lecteur ; un contenu incomplet est laissé de côté (le contrôle l'a signalé).</summary>
    internal static JsonArray Config(ProjectDocument p, string key, string? contentDir, SortedDictionary<string, byte[]> files, List<string> notes, JsonObject? model = null, JsonObject? slide = null)
    {
        var o = new JsonArray(Hosted(model, slide).Select(x => (JsonNode)x).ToArray());
        foreach (var i in Items(p, key))
        {
            var t = S(i, "title") ?? ""; var x = new JsonObject { ["id"] = S(i, "id"), ["title"] = t }; string? src = null;
            switch (Mode(i))
            {
                case "url": if (!DocsContent.IsWeb(S(i, "url"))) continue; x["url"] = S(i, "url"); break;
                case "code":
                    {
                        var c = S(i, "code") ?? ""; if (c.Trim().Length == 0) continue; var b = Encoding.UTF8.GetBytes(Page(c)); src = $"c{Hash(b)}/index.html"; files["web/" + src] = b; x["code"] = true; break;
                    }
                default:
                    {
                        if (contentDir == null || S(i, "dir") is not { } dir || S(i, "entry") is not { } e || !File.Exists(Path.Combine(DirOf(contentDir, dir), e.Replace('/', Path.DirectorySeparatorChar)))) { notes.Add("mediaIntrouvable:web/" + S(i, "dir")); continue; }
                        var root = DirOf(contentDir, dir); foreach (var f in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories)) files[$"web/{dir}/{Path.GetRelativePath(root, f).Replace('\\', '/')}"] = File.ReadAllBytes(f); src = $"{dir}/{e}"; break;
                    }
            }
            var win = S(i, "show") == "window"; x["show"] = win ? "window" : "frame"; if (src != null) x["src"] = "web/" + src;
            if (win)
            {
                if (src != null) { var b = Encoding.UTF8.GetBytes(Alone(t, src)); var a = $"web/fenetre-{Hash(b)}.html"; files[a] = b; x["alone"] = a; }
                if (S(i, "win") == "full") x["full"] = true; else if (S(i, "win") != "tab") x["size"] = new JsonArray((int?)i["ww"] ?? 1024, (int?)i["wh"] ?? 720);
            }
            foreach (var k in new[] { "x", "y", "w", "h", "delay" }) if (i[k] != null) x[k] = i[k]!.DeepClone(); o.Add(x);
        }
        return o;
    }
    /// <summary>Vidéos en ligne insérées dans PowerPoint (F-063) : montrées par le lecteur du service, à la place de l'objet.</summary>
    public static IEnumerable<JsonObject> Hosted(JsonObject? model, JsonObject? slide)
    {
        if (model == null || slide == null) yield break; double cx = (double?)model["slideSize"]?["cx"] ?? 0, cy = (double?)model["slideSize"]?["cy"] ?? 0; if (cx <= 0 || cy <= 0) yield break;
        foreach (var n in ((slide["layers"] as JsonArray) ?? new()).OfType<JsonObject>())
        {
            if ((string?)n["kind"] != "media" || (bool?)n["hidden"] == true || n["xfrm"] is not JsonObject f || S(n, "media") is not { } id || (model["media"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(m => S(m, "id") == id)?["source"]?["online"] is not JsonValue u || !u.TryGetValue<string>(out var url) || !DocsContent.IsWeb(url)) continue;
            double P(string k, double of) => Math.Round(((double?)f[k] ?? 0) * 100 / of, 2); yield return new JsonObject { ["id"] = "hote-" + (S(n, "id") ?? "").Replace('/', '-'), ["title"] = S(n, "altText") is { Length: > 0 } t ? t : S(n, "name") ?? "", ["url"] = url, ["show"] = "frame", ["x"] = P("x", cx), ["y"] = P("y", cy), ["w"] = P("cx", cx), ["h"] = P("cy", cy) };
        }
    }
    /// <summary>Code d'intégration rangé dans une page complète, en UTF-8 ; une page déjà complète est gardée.</summary>
    private static string Page(string code) => Regex.IsMatch(code, @"^\s*(<!doctype|<html)", RegexOptions.IgnoreCase) ? code : "<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<style>html,body{margin:0;height:100%}</style>\n</head>\n<body>\n" + code + "\n</body>\n</html>\n";
    /// <summary>Fenêtre séparée : la page s'y affiche dans le même cadre isolé que sur la diapositive.</summary>
    private static string Alone(string title, string src) => $"<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<title>{WebUtility.HtmlEncode(title)}</title>\n<style>html,body{{margin:0;height:100%}}iframe{{display:block;width:100%;height:100%;border:0}}</style>\n</head>\n<body>\n<iframe title=\"{WebUtility.HtmlEncode(title)}\" sandbox=\"{Sandbox}\" allow=\"fullscreen\" src=\"{WebUtility.HtmlEncode(string.Join('/', src.Split('/').Select(Uri.EscapeDataString)))}\"></iframe>\n</body>\n</html>\n";
    private static string Hash(byte[] b) => Convert.ToHexString(SHA256.HashData(b))[..10].ToLowerInvariant();
    private static bool Id(string? s) => s != null && Regex.IsMatch(s, "^[A-Za-z0-9_-]{1,40}$");
    private static string? S(JsonObject? o, string k) => DocsContent.S(o, k);
}
