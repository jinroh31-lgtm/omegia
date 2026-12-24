using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loriot.Project;

namespace Loriot.Publish.Module;

/// <summary>Fiches d'intervenants (F-061) : une liste au niveau du cours, un intervenant par défaut, un choix par diapositive.</summary>
public static class SpeakerContent
{
    public const string None = "none";
    public static readonly string[] Texts = { "name", "role", "bio", "mail", "web" };
    public static JsonObject? Of(ProjectDocument p) => p.Course["speakers"] as JsonObject;
    public static IEnumerable<JsonObject> Items(ProjectDocument p) => ((Of(p)?["list"] as JsonArray) ?? new()).OfType<JsonObject>();
    /// <summary>Intervenant montré sur une diapositive : le sien, sinon celui du cours ; null si aucun, ou si la fiche a été supprimée.</summary>
    public static string? For(ProjectDocument p, string key) { var id = DocsContent.S(p.Slides[key] as JsonObject, "speaker") ?? DocsContent.S(Of(p), "def"); return id != null && Items(p).Any(s => DocsContent.S(s, "id") == id) ? id : null; }

    public static JsonObject? Clean(JsonObject? o)
    {
        var l = new JsonArray(); foreach (var s in ((o?["list"] as JsonArray) ?? new()).OfType<JsonObject>().Take(100))
        {
            if (DocsContent.S(s, "id") is not { } id || !Regex.IsMatch(id, "^[A-Za-z0-9_-]{1,40}$") || id == None) continue; var x = new JsonObject { ["id"] = id };
            foreach (var k in Texts) { var t = (DocsContent.S(s, k) ?? "").Trim(); if (t.Length > 0 || k == "name") x[k] = t.Length > 4000 ? t[..4000] : t; }
            foreach (var k in new[] { "photo", "logo" }) if (DocsContent.S(s, k) is { } r && r.StartsWith("media/", StringComparison.Ordinal) && ProjectArchive.IsSafe(r)) x[k] = r; l.Add(x);
        }
        if (l.Count == 0) return null; var f = new JsonObject { ["list"] = l }; if (DocsContent.S(o, "def") is { } d && l.Any(s => (string?)s!["id"] == d)) f["def"] = d; return f;
    }
    /// <summary>Fiches réellement montrées, avec leurs images ; une fiche sans nom est laissée de côté.</summary>
    internal static void Config(ProjectDocument p, IEnumerable<string> keys, string? contentDir, JsonObject cfg, SortedDictionary<string, byte[]> files, List<string> notes)
    {
        var used = new JsonObject(); var slides = (JsonObject)cfg["slides"]!;
        foreach (var key in keys)
        {
            if (For(p, key) is not { } id || Items(p).First(s => DocsContent.S(s, "id") == id) is not { } s || (DocsContent.S(s, "name") ?? "").Length == 0) continue; if (slides[key] is not JsonObject one) slides[key] = one = new JsonObject(); one["speaker"] = id; if (used.ContainsKey(id)) continue;
            var x = new JsonObject(); foreach (var k in Texts) if (DocsContent.S(s, k) is { Length: > 0 } t && (k != "web" || DocsContent.IsWeb(t)) && (k != "mail" || Mail(t))) x[k] = t;
            foreach (var k in new[] { "photo", "logo" }) if (DocsContent.S(s, k) is { } r) { if (contentDir != null && QuizContent.MediaFile(contentDir, r) is { } f) { files[r] = File.ReadAllBytes(f); x[k] = r; } else notes.Add("mediaIntrouvable:" + r); } used[id] = x;
        }
        if (used.Count > 0) cfg["speakers"] = used;
    }
    public static bool Mail(string t) => Regex.IsMatch(t, @"^[^\s@<>""]+@[^\s@<>""]+\.[^\s@<>""]+$");
}
