using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;

namespace Loriot.Publish.Module;

/// <summary>Index de recherche du plan (I-32) : titres, texte des diapositives, notes en option ; normalisé (NFD, sans diacritiques, minuscules).</summary>
public static class SearchIndexBuilder
{
    public static string Normalize(string s)
    {
        var d = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(d.Length);
        foreach (var ch in d) if (CharUnicodeInfo.GetUnicodeCategory(ch) != UnicodeCategory.NonSpacingMark) sb.Append(char.ToLowerInvariant(ch));
        return string.Join(' ', sb.ToString().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
    }

    public static string TextOf(JsonNode? n)
    {
        var sb = new StringBuilder();
        void Walk(JsonNode? x)
        {
            switch (x)
            {
                case JsonObject o:
                    // graphique : noms des séries et des catégories (une date ou un nombre porte son format devant lui)
                    if (o["values"] is JsonArray) foreach (var w in new[] { o["name"] }.Concat(o["cats"] as JsonArray ?? new()).Concat((o["extra"]?["levels"] as JsonArray)?.Skip(1).SelectMany(l => l as JsonArray ?? new()).Select(x => (string?)x).Distinct().Select(x => (JsonNode?)x) ?? Enumerable.Empty<JsonNode?>())) if ((string?)w is { Length: > 0 } q && q[0] != '\u0001' && !q.Contains('\u0002')) sb.Append(q).Append(' ');
                    if (o["text"] is JsonValue v && v.TryGetValue<string>(out var t)) sb.Append(t).Append(' ');
                    foreach (var (k, c) in o) if (k != "notes" && !(k == "text" && c is JsonValue)) Walk(c);
                    break;
                case JsonArray a: foreach (var c in a) Walk(c); break;
            }
        }
        Walk(n);
        return sb.ToString();
    }

    public static JsonObject Build(IEnumerable<(JsonObject Slide, string Title, bool Hidden)> slides, bool includeNotes)
    {
        var entries = new JsonArray();
        foreach (var (s, title, hidden) in slides)
        {
            if (hidden) continue; // masquées : absentes du plan, donc de la recherche
            var e = new JsonObject { ["key"] = (string?)s["key"], ["title"] = title, ["text"] = Normalize(TextOf(s["layers"])) };
            if (includeNotes && s["notes"] != null) e["notes"] = Normalize(TextOf(s["notes"]));
            entries.Add(e);
        }
        return new JsonObject { ["format"] = "loriot.search", ["version"] = 1, ["entries"] = entries };
    }
}
