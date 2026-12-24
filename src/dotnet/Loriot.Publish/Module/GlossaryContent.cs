using System.Text.Json.Nodes;

namespace Loriot.Publish.Module;

/// <summary>Glossaire du cours (F-216) : termes et définitions, gardés dans `course.glossary`.</summary>
public static class GlossaryContent
{
    /// <param name="ready">Vrai pour la publication : seuls les termes complets, une fois chacun.</param>
    public static JsonArray Clean(JsonArray? list, bool ready)
    {
        var o = new JsonArray(); var seen = new HashSet<string>(StringComparer.CurrentCultureIgnoreCase);
        foreach (var g in (list ?? new()).OfType<JsonObject>().Take(2000))
        {
            var (term, text) = (((string?)g["term"] ?? "").Trim(), ((string?)g["text"] ?? "").Trim()); if (term.Length == 0 && text.Length == 0 || ready && (term.Length == 0 || text.Length == 0 || !seen.Add(term))) continue;
            o.Add(new JsonObject { ["term"] = term, ["text"] = text });
        }
        return o;
    }
}
