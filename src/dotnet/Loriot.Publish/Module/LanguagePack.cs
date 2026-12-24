using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Scorm;

namespace Loriot.Publish.Module;

/// <summary>
/// Cours multilingue (F-156) : plusieurs langues dans un seul module, donc un seul paquet et un seul suivi.
/// Les données de chaque langue vont dans `data/&lt;langue&gt;/` ; images, sons et polices identiques ne sont écrits qu'une fois.
/// </summary>
public static class LanguagePack
{
    /// <summary>Un cours et ses traductions partagent la position de l'apprenant : mêmes diapositives, mêmes quiz.</summary>
    public static string Family(ProjectDocument p) => (string?)p.Course["translatedFrom"] is { Length: > 0 } f ? f : p.ProjectId;

    /// <summary>Nom de la langue dans cette langue, avec une majuscule (« Français », « English »).</summary>
    public static string NativeName(string tag)
    {
        try { var c = CultureInfo.GetCultureInfo(tag); var n = c.NativeName; return n.Length == 0 || n.StartsWith("Unknown", StringComparison.Ordinal) ? tag : c.TextInfo.ToUpper(n[..1]) + n[1..]; }
        catch (CultureNotFoundException) { return tag; }
    }

    internal static void Merge(SortedDictionary<string, byte[]> files, IReadOnlyList<Assembled> all, ProjectDocument main, LmsTarget lms)
    {
        var families = all.Select(a => Family(a.Project)).Distinct(StringComparer.Ordinal).ToList(); var list = new JsonArray();
        foreach (var a in all)
        {
            var dir = ModulePublisher.SafeName(a.Lang.ToLowerInvariant()); var moved = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (path, bytes) in a.Files)
            {
                if (path.StartsWith("data/", StringComparison.Ordinal)) continue;
                var to = path.StartsWith("files/", StringComparison.Ordinal) ? "files/" + dir + path[5..] : path == "a11y.html" ? $"a11y-{dir}.html" : path;
                if (path.StartsWith("media/", StringComparison.Ordinal) && files.TryGetValue(to, out var there) && !there.AsSpan().SequenceEqual(bytes))   // même nom, contenu différent
                    moved[path] = to = "media/" + Convert.ToHexString(SHA256.HashData(bytes))[..12].ToLowerInvariant() + Path.GetExtension(path);
                files[to] = bytes;
            }
            foreach (var (path, bytes) in a.Files)
            {
                if (!path.StartsWith("data/", StringComparison.Ordinal)) continue;
                if (path.StartsWith("data/f/", StringComparison.Ordinal)) { files[path] = bytes; continue; }   // polices nommées par empreinte
                var (key, value) = Read(bytes);
                if (key == "course") foreach (var s in ((value["slides"] as JsonArray) ?? new()).OfType<JsonObject>()) if ((string?)s["file"] is { } f) s["file"] = $"data/{dir}/{f[5..]}";
                if (moved.Count > 0) Rename(value, moved);
                files[$"data/{dir}/{path[5..]}"] = ModulePublisher.Put(dir + "/" + key, value);
            }
            list.Add(new JsonObject { ["lang"] = a.Lang, ["dir"] = dir, ["name"] = NativeName(a.Lang), ["title"] = a.Title, ["family"] = families.IndexOf(Family(a.Project)) });
        }

        var o = new JsonObject
        {
            ["format"] = "eapsilon.langs", ["version"] = 1, ["title"] = all[0].Title, ["projectId"] = main.ProjectId,
            ["structureVersion"] = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('|', all.Select(a => a.Lang + ":" + a.Structure)))))[..12].ToLowerInvariant(), ["list"] = list,
        };
        if (lms != LmsTarget.None)
        {
            var (_, player) = Read(all[0].Files["data/player.js"]); o["lms"] = player["lms"]?.DeepClone();
        }
        files["data/langs.js"] = ModulePublisher.Put("langs", o);
    }

    /// <summary>Relit `LRT.put("clé","json")`.</summary>
    private static (string Key, JsonObject Value) Read(byte[] file)
    {
        var t = Encoding.UTF8.GetString(file).Trim(); var a = JsonNode.Parse("[" + t["LRT.put(".Length..^2] + "]")!.AsArray();
        return ((string)a[0]!, JsonNode.Parse((string)a[1]!)!.AsObject());
    }

    private static void Rename(JsonNode? n, IReadOnlyDictionary<string, string> map)
    {
        switch (n)
        {
            case JsonObject o: foreach (var k in o.Select(x => x.Key).ToList()) if (o[k] is JsonValue v && v.TryGetValue<string>(out var s)) { if (map.TryGetValue(s, out var t)) o[k] = t; } else Rename(o[k], map); break;
            case JsonArray a: for (var i = 0; i < a.Count; i++) if (a[i] is JsonValue v && v.TryGetValue<string>(out var s)) { if (map.TryGetValue(s, out var t)) a[i] = t; } else Rename(a[i], map); break;
        }
    }
}
