using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Une autre langue du cours, trouvée à côté de la présentation ou ajoutée par l'auteur (F-156).</summary>
public sealed record LanguageVersion(string File, string Name, string? Lang, string Title, bool On, string? Problem);

/// <summary>
/// Versions de langue d'un cours : ses traductions rangées dans le même dossier sont proposées d'office, une autre
/// présentation peut être ajoutée. Le choix est gardé dans le projet (`course.versions`, chemins relatifs quand c'est possible).
/// </summary>
public static class LanguageVersions
{
    private static string Dir(string presentation) => Path.GetDirectoryName(Path.GetFullPath(presentation))!;
    private static string Store(string presentation, string file) => string.Equals(Dir(file), Dir(presentation), StringComparison.OrdinalIgnoreCase) ? Path.GetFileName(file) : Path.GetFullPath(file);
    private static IEnumerable<string> Chosen(ProjectDocument doc) => ((doc.Course["versions"] as JsonArray) ?? new()).Select(x => (string?)x).OfType<string>();

    public static ProjectDocument? Read(string file)
    {
        var p = Path.Combine(ProjectStore.DataDirFor(file), ProjectStore.ProjectFileName);
        try { return File.Exists(p) ? ProjectDocument.Parse(File.ReadAllBytes(p)) : null; }
        catch (Exception e) when (e is IOException or System.Text.Json.JsonException or InvalidDataException or UnauthorizedAccessException) { return null; }
    }

    public static List<LanguageVersion> List(string presentation, ProjectDocument doc)
    {
        var own = Path.GetFullPath(presentation); var chosen = Chosen(doc).Select(x => Path.GetFullPath(x, Dir(presentation))).Where(x => !x.Equals(own, StringComparison.OrdinalIgnoreCase)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var family = LanguagePack.Family(doc); IEnumerable<string> near = Array.Empty<string>();
        try { near = Directory.EnumerateFiles(Dir(presentation), "*.pptx").Where(f => !Path.GetFileName(f).StartsWith("~$", StringComparison.Ordinal) && !f.Equals(own, StringComparison.OrdinalIgnoreCase)).Where(f => Read(f) is { } d && LanguagePack.Family(d) == family && d.ProjectId != doc.ProjectId).ToList(); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        var res = new List<LanguageVersion>(); var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { (string?)doc.Course["lang"] ?? "fr" };
        foreach (var f in chosen.Concat(near.Order(StringComparer.OrdinalIgnoreCase)).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var on = chosen.Contains(f, StringComparer.OrdinalIgnoreCase); var d = Read(f); var lang = d == null ? null : (string?)d.Course["lang"] ?? "fr";
            var problem = !File.Exists(f) ? "missing" : d == null ? "noProject" : on && !used.Add(lang!) ? "sameLang" : !on && used.Contains(lang!) ? "sameLang" : null;
            res.Add(new LanguageVersion(f, lang == null ? Path.GetFileNameWithoutExtension(f) : LanguagePack.NativeName(lang), lang, (string?)d?.Course["title"] ?? "", on, problem));
        }
        return res;
    }

    public static void Set(string presentation, ProjectDocument doc, string file, bool on)
    {
        var key = Store(presentation, file); var l = Chosen(doc).Where(x => !Path.GetFullPath(x, Dir(presentation)).Equals(Path.GetFullPath(file), StringComparison.OrdinalIgnoreCase)).ToList(); if (on) l.Add(key);
        if (l.Count == 0) doc.Course.Remove("versions"); else doc.Course["versions"] = new JsonArray(l.Select(x => (JsonNode)x).ToArray());
    }

    public static JsonArray Json(IEnumerable<LanguageVersion> l) => new(l.Select(v => (JsonNode)new JsonObject { ["file"] = v.File, ["short"] = Path.GetFileName(v.File), ["name"] = v.Name, ["title"] = v.Title, ["on"] = v.On, ["problem"] = v.Problem }).ToArray());
}
