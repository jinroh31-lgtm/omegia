using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.Publish.Checks;

/// <summary>Documents joints et contenus web (F-060, F-062) : fichiers absents, adresses à revoir, limites à connaître avant de publier.</summary>
internal static class AttachCheck
{
    public static void Run(ProjectDocument p, List<JsonObject> slides, string? dir, Action<Severity, string, string?, (string, string)[]> add)
    {
        var docs = DocsContent.Items(p).ToList(); static string T(JsonObject o) => DocsContent.S(o, "title") is { Length: > 0 } t ? t : DocsContent.S(o, "name") ?? DocsContent.S(o, "url") ?? "";
        foreach (var d in docs)
        {
            if (DocsContent.S(d, "ref") is { } r) { if (dir == null || QuizContent.MediaFile(dir, r) == null) add(Severity.Warning, "docMissing", null, new[] { ("title", T(d)) }); }
            else if (!DocsContent.IsWeb(DocsContent.S(d, "url"))) add(Severity.Warning, "docAddress", null, new[] { ("title", T(d)) }); else if (DocsContent.S(d, "check") == "gone") add(Severity.Warning, "docGone", null, new[] { ("title", T(d)) });
        }
        if (docs.Count > 0 && (string?)p.Course["skin"] == "none") add(Severity.Warning, "docsNoSkin", null, Array.Empty<(string, string)>());
        var people = SpeakerContent.Items(p).ToList();
        foreach (var s in people)
        {
            var who = new[] { ("name", DocsContent.S(s, "name") ?? "") }; if (who[0].Item2.Length == 0) add(Severity.Warning, "speakerName", null, Array.Empty<(string, string)>());
            if (new[] { "photo", "logo" }.Any(k => DocsContent.S(s, k) is { } r && (dir == null || QuizContent.MediaFile(dir, r) == null))) add(Severity.Warning, "speakerImage", null, who);
            if (DocsContent.S(s, "mail") is { Length: > 0 } m && !SpeakerContent.Mail(m) || DocsContent.S(s, "web") is { Length: > 0 } u && !DocsContent.IsWeb(u)) add(Severity.Warning, "speakerContact", null, who);
        }
        foreach (var s in slides) if (DocsContent.S(p.Slides[(string)s["key"]!] as JsonObject, "speaker") is { } id && id != SpeakerContent.None && people.All(x => DocsContent.S(x, "id") != id)) add(Severity.Warning, "speakerGone", (string)s["key"]!, Array.Empty<(string, string)>());
        var local = false; var weighed = new HashSet<string>(StringComparer.Ordinal);
        foreach (var s in slides)
        {
            var key = (string)s["key"]!; var items = WebContent.Items(p, key).ToList(); if (items.Count == 0) continue; void Add(Severity v, string c, JsonObject i) => add(v, c, key, new[] { ("title", T(i)) });
            if (p.Slides[key]?["content"] is JsonObject) { add(Severity.Warning, "webOnQuiz", key, Array.Empty<(string, string)>()); continue; }
            foreach (var i in items)
            {
                if ((DocsContent.S(i, "title") ?? "").Length == 0) Add(Severity.Warning, "webTitle", i);
                switch (WebContent.Mode(i))
                {
                    case "url":
                        {
                            var u = DocsContent.S(i, "url"); if (!DocsContent.IsWeb(u)) { Add(Severity.Warning, "webAddress", i); break; } var inside = DocsContent.S(i, "show") != "window"; var c = DocsContent.S(i, "check");
                            if (c == "refused" && inside) Add(Severity.Warning, "webRefused", i); else if (c == "gone") Add(Severity.Warning, "webGone", i); if (inside && u!.StartsWith("http:", StringComparison.OrdinalIgnoreCase)) Add(Severity.Warning, "webHttp", i); Add(Severity.Info, "webOnline", i); break;
                        }
                    case "code": if ((DocsContent.S(i, "code") ?? "").Trim().Length == 0) Add(Severity.Warning, "webEmpty", i); else local = true; break;
                    default:
                        {
                            local = true; var d = DocsContent.S(i, "dir"); if (dir == null || d == null || !File.Exists(Path.Combine(WebContent.DirOf(dir, d), (DocsContent.S(i, "entry") ?? "").Replace('/', Path.DirectorySeparatorChar)))) { Add(Severity.Warning, "webMissing", i); break; }
                            if (weighed.Add(d) && Directory.EnumerateFiles(WebContent.DirOf(dir, d), "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length) is > WebContent.Heavy and var n) add(Severity.Warning, "webHeavy", key, new[] { ("title", T(i)), ("size", (n / 1_000_000).ToString(System.Globalization.CultureInfo.InvariantCulture)) }); break;
                        }
                }
            }
        }
        if (local && Protection.HasPassword(p)) add(Severity.Warning, "webClear", null, Array.Empty<(string, string)>());
    }
}
