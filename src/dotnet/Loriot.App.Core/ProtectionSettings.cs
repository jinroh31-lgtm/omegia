using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Bloc « Protection et filigrane » de la fenêtre « Publier » (F-144) : lecture et écriture de `course.protect`.</summary>
public static class ProtectionSettings
{
    private static JsonObject Get(ProjectDocument d) { if (Protection.Of(d) is { } o) return o; var n = new JsonObject(); d.Course["protect"] = n; return n; }
    private static bool Date(string? s, out DateTime d) => DateTime.TryParseExact(s, new[] { "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss" }, CultureInfo.InvariantCulture, DateTimeStyles.None, out d);
    [ThreadStatic] private static List<string>? _bad;

    public static void Set(ProjectDocument doc, JsonObject m)
    {
        var o = Get(doc); foreach (var k in new[] { "from", "until" }) if (Date((string?)m[k], out _)) o[k] = (string?)m[k]; else o.Remove(k);
        _bad = new(); var ok = new List<string>(); foreach (var x in ((string?)m["domains"] ?? "").Split(',', ';', ' ', '\n').Where(x => x.Trim().Length > 0)) if (Protection.Domain(x) is { } d) { if (!ok.Contains(d)) ok.Add(d); } else _bad.Add(x.Trim());
        if (ok.Count > 0) o["domains"] = new JsonArray(ok.Select(x => (JsonNode)x).ToArray()); else o.Remove("domains");
        if ((bool?)m["removeMark"] == true) o.Remove("mark"); else if (o["mark"] is JsonObject k && m["pos"] != null) { k["pos"] = (string?)m["pos"]; k["opacity"] = double.TryParse(m["opacity"]?.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var p) ? (int)Math.Clamp(p, 5, 100) : 60; k["alt"] = (string?)m["alt"] ?? ""; var l = ((string?)m["link"] ?? "").Trim(); if (l.Length > 0 && !l.Contains("://")) l = "https://" + l; k["link"] = l; }
        if (o.Count == 0) doc.Course.Remove("protect");
    }

    public static void SetMark(ProjectDocument doc, string dataDir, string image)
    {
        var bytes = File.ReadAllBytes(image); var r = "media/filigrane-" + System.Convert.ToHexString(SHA256.HashData(bytes))[..10].ToLowerInvariant() + Path.GetExtension(image).ToLowerInvariant(); var to = Path.Combine(dataDir, r.Replace('/', Path.DirectorySeparatorChar)); Directory.CreateDirectory(Path.GetDirectoryName(to)!); AtomicFile.Write(to, bytes);
        var o = Get(doc); var old = o["mark"] as JsonObject; o["mark"] = new JsonObject { ["ref"] = r, ["name"] = Path.GetFileName(image), ["pos"] = (string?)old?["pos"] ?? "br", ["opacity"] = (int?)old?["opacity"] ?? 60, ["alt"] = (string?)old?["alt"] ?? "", ["link"] = (string?)old?["link"] ?? "" };
    }

    /// <summary>État affiché par la page ; la clé tirée du mot de passe n'en sort jamais.</summary>
    public static JsonObject State(ProjectDocument doc)
    {
        var o = Protection.Of(doc); var bad = _bad; _bad = null; var r = new JsonObject { ["type"] = "protection", ["password"] = Protection.HasPassword(doc), ["domains"] = o?["domains"]?.DeepClone() ?? new JsonArray(), ["bad"] = new JsonArray((bad ?? new()).Select(x => (JsonNode)x).ToArray()), ["order"] = Date((string?)o?["from"], out var a) && Date((string?)o?["until"], out var b) && b <= a };
        foreach (var k in new[] { "from", "until" }) if ((string?)o?[k] is { } v) r[k] = v; if (o?["mark"] is JsonObject m) { var c = (JsonObject)m.DeepClone(); c.Remove("ref"); r["mark"] = c; } return r;
    }
}
