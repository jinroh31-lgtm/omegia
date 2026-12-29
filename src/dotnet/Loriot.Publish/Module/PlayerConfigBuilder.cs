using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.Publish.Module;

/// <summary>
/// Réglages du projet (cours, diapositives) → `PlayerConfig` (data/player.js) et `CoursePayload` (data/course.js).
/// Les titres saisis priment sur le titre de la diapositive (F-050) ; les surcharges du projet priment sur l'hôte.
/// </summary>
public static class PlayerConfigBuilder
{
    public static string SlideTitle(JsonObject slide, JsonObject? settings)
    {
        var over = (string?)settings?["titleOverride"];
        if (!string.IsNullOrWhiteSpace(over)) return over.Trim();
        var auto = (string?)slide["title"]?["auto"];
        return string.IsNullOrWhiteSpace(auto) ? "" : auto.Trim();
    }

    public static bool SlideHidden(JsonObject slide, JsonObject? settings) => (bool?)settings?["hidden"] ?? (bool?)slide["hidden"] ?? false;

    /// <summary>Version de structure : change si l'ordre ou le nombre d'étapes change (reprise incompatible, F-134).</summary>
    public static string StructureVersion(IEnumerable<JsonObject> slides, JsonObject? narration = null)
    {
        var sb = new StringBuilder();
        foreach (var s in slides) sb.Append((string?)s["key"]).Append(':').Append((s["timing"]?["main"] as JsonArray)?.Count ?? 0).Append(NarrationContent.Slide(narration, (string?)s["key"] ?? "") is { } n && (n["marks"] ?? n["joins"]) != null ? string.Join("|", ((n["marks"] as JsonArray) ?? new()).Select(m => (string?)m?["k"])) + n["joins"]?.ToJsonString() : "").Append(';');
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(sb.ToString())))[..12].ToLowerInvariant();
    }

    public static JsonObject Build(ProjectDocument project, IReadOnlyList<JsonObject> slides, string? lms, string lang, string? contentDir = null)
    {
        var c = project.Course;
        var cfgSlides = new JsonObject();
        var narration = NarrationContent.Load(contentDir);
        var keys = slides.Select(s => (string)s["key"]!).ToHashSet(StringComparer.Ordinal);
        foreach (var s in slides)
        {
            var key = (string)s["key"]!;
            var set = project.Slides[key] as JsonObject;
            var o = new JsonObject();
            var adv = set?["advance"] as JsonObject;
            if (adv != null && (string?)adv["mode"] != null)
            {
                var a = new JsonObject { ["mode"] = (string?)adv["mode"] };
                if (adv["afterMs"] is JsonValue ms) a["afterMs"] = ms.DeepClone();
                o["advance"] = a;
            }
            else if (s["transition"]?["advance"] is JsonObject ta && ta["afterMs"] != null)
                o["advance"] = new JsonObject { ["mode"] = (bool?)ta["onClick"] == false ? "auto" : "both", ["afterMs"] = ta["afterMs"]!.DeepClone() };
            if ((bool?)set?["locked"] == true) o["locked"] = true;
            if (set?["nav"] is JsonObject nav) o["nav"] = nav.DeepClone();
            if ((string?)set?["stateOnReturn"] is { } sr) o["stateOnReturn"] = sr;
            if (QuizContent.Config(contentDir, set, keys) is { } quiz) o["content"] = quiz;
            else if (NarrationContent.Config(contentDir, NarrationContent.Slide(narration, key)) is { } voice) o["narration"] = voice;
            if ((string?)set?["look"] is { Length: > 0 } lay) o["look"] = lay;
            if (o.Count > 0) cfgSlides[key] = o;
        }
        var cfg = new JsonObject
        {
            ["format"] = "loriot.player", ["version"] = 1,
            ["projectId"] = project.ProjectId, ["structureVersion"] = StructureVersion(slides, narration), ["lang"] = lang,
            ["navigation"] = (string?)c["navigation"] ?? "free",
            ["stepNavigation"] = (bool?)c["stepNavigation"] ?? true,
            ["resume"] = (string?)c["resume"] ?? "prompt",
            ["stateOnReturn"] = (string?)c["stateOnReturn"] ?? "final",
            ["autoStart"] = (bool?)c["autoStart"] ?? true,
            ["skin"] = (string?)c["skin"] ?? "full",
            ["progressSeek"] = (bool?)c["progressSeek"] ?? true,
            ["keyboard"] = c["keyboard"]?.DeepClone() ?? new JsonObject { ["singleKey"] = true },
            ["slides"] = cfgSlides,
            ["completion"] = c["completion"]?.DeepClone() ?? new JsonObject { ["kind"] = "slides", ["percent"] = 100 },
            ["linkTarget"] = (string?)c["linkTarget"] ?? "_blank",
            ["labels"] = (c["words"] as JsonObject)?[lang.Split('-')[0].ToLowerInvariant()]?.DeepClone() ?? new JsonObject(),
        };
        if (NarrationContent.Music(contentDir, narration, slides.Select(s => (string)s["key"]!).ToList()) is { Count: > 0 } music) cfg["music"] = music;
        if (narration?["captions"] is JsonObject { Count: > 0 } cap) cfg["captions"] = cap.DeepClone();
        if (narration?["camera"] is JsonObject cam) cfg["camera"] = cam.DeepClone();
        if (c["logic"] is JsonObject lg && (bool?)lg["on"] == true) cfg["logic"] = lg.DeepClone();
        if (c["scenario"] is JsonObject way && (bool?)way["on"] == true)
        {
            var g = way.DeepClone().AsObject(); g["nodes"] = new JsonArray(((g["nodes"] as JsonArray) ?? new()).OfType<JsonObject>().Where(n => (string?)n["kind"] != "note").Select(n => (JsonNode)n.DeepClone()).ToArray()); cfg["scenario"] = g; // les notes de l'auteur restent chez lui
            if (cfg["logic"] == null) cfg["logic"] = new JsonObject { ["on"] = true, ["vars"] = c["logic"]?["vars"]?.DeepClone() ?? new JsonArray(), ["states"] = new JsonObject(), ["rules"] = new JsonArray() };
        }
        if ((bool?)c["speed"] == false) cfg["speed"] = false;
        if ((bool?)c["showNotes"] == true) cfg["notes"] = true; if ((bool?)c["thumbs"] == false) cfg["thumbs"] = false;
        if (c["success"] is JsonObject ok) cfg["success"] = ok.DeepClone();
        if (lms != null)
        {
            var l = new JsonObject { ["standard"] = lms };
            if (lms is "xapi" or "cmi5") l["activity"] = Scorm.ActivityPackage.ActivityId(project.ProjectId);
            if (c["lms"] is JsonObject pl) { if ((string?)pl["onPass12"] is { } p) l["onPass12"] = p; if ((string?)pl["onFail12"] is { } f) l["onFail12"] = f; }
            cfg["lms"] = l;
        }
        return cfg;
    }
}
