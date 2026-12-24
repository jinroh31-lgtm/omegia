using System.Text.Json.Nodes;

namespace Loriot.Publish.Module;

/// <summary>
/// Narration du projet (lot L2) : `contents/narration.json`. Seule la piste calculée de chaque diapositive est publiée ;
/// les enregistrements sources restent dans le projet.
/// </summary>
public static class NarrationContent
{
    public const string Format = "eapsilon.narration";
    public const int Version = 1;
    public static string FileOf(string contentDir) => Path.Combine(contentDir, "contents", "narration.json");

    public static JsonObject? Load(string? contentDir)
    {
        if (contentDir == null) return null; var f = FileOf(contentDir);
        try { return File.Exists(f) && JsonNode.Parse(File.ReadAllText(f)) is JsonObject o && (string?)o["format"] == Format ? o : null; }
        catch (System.Text.Json.JsonException) { return null; }
    }
    public static bool ReadOnly(JsonObject n) => ((int?)n["version"] ?? 1) > Version;
    public static JsonObject? Slide(JsonObject? n, string key) => n?["slides"]?[key] as JsonObject;
    private static double Num(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) && double.IsFinite(d) ? d : 0;
    public static string? TrackRef(JsonObject? s) => (string?)s?["track"]?["ref"];
    public static bool HasClips(JsonObject? s) => s?["clips"] is JsonArray { Count: > 0 };

    /// <summary>Durée de la diapositive narrée : fin de la voix, du dernier repère ou du dernier sous-titre, plus le silence final.</summary>
    public static double Ms(JsonObject s) => new[] { Num(s["track"]?["ms"]), ((s["marks"] as JsonArray) ?? new()).Select(m => Num(m?["t"])).DefaultIfEmpty(0).Max(), ((s["cues"] as JsonArray) ?? new()).Select(m => Num(m?["end"])).DefaultIfEmpty(0).Max() }.Max() + Num(s["tail"]);

    /// <summary>Réglages lus par le lecteur ; null si la diapositive n'a ni voix, ni repère, ni sous-titre, ni silence.</summary>
    internal static JsonObject? Config(string? contentDir, JsonObject? s)
    {
        if (s == null) return null; var ms = Ms(s); var timing = new[] { "joins", "delays", "drop" }.Any(k => s[k] is JsonArray { Count: > 0 } or JsonObject { Count: > 0 }); if (ms <= 0 && !timing) return null;
        var src = TrackRef(s) is { } r && QuizContent.MediaFile(contentDir!, r) != null ? r : null;
        var o = new JsonObject { ["ms"] = ms, ["auto"] = ms > 0 && ((bool?)s["auto"] ?? true) }; if (src != null) o["src"] = src;
        foreach (var k in new[] { "marks", "joins", "delays", "cues", "drop" }) if (s[k] is JsonArray { Count: > 0 } or JsonObject { Count: > 0 }) o[k] = s[k]!.DeepClone();
        if (Cams(contentDir, s) is { Count: > 0 } cams) o["cams"] = cams;
        return o;
    }

    /// <summary>Vidéos de l'intervenant (F-036) dont le fichier existe.</summary>
    private static JsonArray Cams(string? contentDir, JsonObject? s) => new(((s?["cams"] as JsonArray) ?? new()).OfType<JsonObject>().Where(c => (string?)c["src"] is { } r && c["segs"] is JsonArray { Count: > 0 } && QuizContent.MediaFile(contentDir!, r) != null).Select(c => (JsonNode)c.DeepClone()).ToArray());
    public static IEnumerable<string> CamRefs(JsonObject? s) => ((s?["cams"] as JsonArray) ?? new()).Select(c => (string?)c?["src"]).OfType<string>();
    /// <summary>Son enregistré par PowerPoint pour la diapositive, ou null.</summary>
    public static JsonObject? HostNarration(JsonObject slide)
    {
        static JsonObject? Find(JsonArray? l) { foreach (var n in (l ?? new()).OfType<JsonObject>()) { if ((bool?)n["narration"] == true) return n; if (Find(n["children"] as JsonArray) is { } x) return x; } return null; }
        return Find(slide["layers"] as JsonArray);
    }
    public static bool Drops(JsonObject? s, string node) => ((s?["drop"] as JsonArray) ?? new()).Any(x => (string?)x == node);

    /// <summary>Fonds sonores : plage de diapositives (bornes comprises) → liste ; plage vide ou fichier absent écartés.</summary>
    internal static JsonArray Music(string? contentDir, JsonObject? n, IReadOnlyList<string> keys)
    {
        var a = new JsonArray(); if (n?["music"] is not JsonArray l) return a;
        foreach (var m in l.OfType<JsonObject>())
        {
            if ((string?)m["ref"] is not { } r || QuizContent.MediaFile(contentDir!, r) == null) continue; var list = keys.ToList(); int f = list.IndexOf((string?)m["from"] ?? ""), t = list.IndexOf((string?)m["to"] ?? ""); if (f < 0) f = 0; if (t < 0) t = list.Count - 1; if (t < f) continue;
            a.Add(new JsonObject { ["src"] = r, ["slides"] = new JsonArray(list.GetRange(f, t - f + 1).Select(k => (JsonNode)k).ToArray()), ["volume"] = Math.Clamp(Num(m["volume"]), 0, 1), ["duck"] = Math.Clamp(Num(m["duck"]), 0, 60), ["loop"] = (bool?)m["loop"] ?? true });
        }
        return a;
    }

    internal static void AddTo(SortedDictionary<string, byte[]> files, string? contentDir, JsonObject? n, IReadOnlyList<string> keys, List<string> notes)
    {
        if (n == null) return; var refs = new HashSet<string>(StringComparer.Ordinal);
        foreach (var k in keys) { var s = Slide(n, k); foreach (var c in CamRefs(s)) refs.Add(c); if (TrackRef(s) is { } r) refs.Add(r); else if (HasClips(s)) notes.Add("narrationNonCalculee:" + k); }
        foreach (var m in Music(contentDir, n, keys).OfType<JsonObject>()) refs.Add((string)m["src"]!);
        foreach (var r in refs) if (QuizContent.MediaFile(contentDir!, r) is { } f) files[r] = File.ReadAllBytes(f); else notes.Add("mediaIntrouvable:" + r);
    }

    /// <summary>Texte des notes d'une diapositive du modèle : le script proposé.</summary>
    public static string Notes(JsonObject slide) => string.Join("\n", ((slide["notes"]?["paragraphs"] as JsonArray) ?? new()).Select(p => string.Concat(((p?["runs"] as JsonArray) ?? new()).Select(r => (string?)r?["text"] ?? "")))).Trim();
}
