using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loriot.App;

/// <summary>Objets qui demandent une description, dans l'ordre de la diapositive ; ceux du thème sont laissés à PowerPoint.</summary>
public static class AltText
{
    public sealed record Item(int Shape, string Name, string Kind, string Alt, bool Decorative, string? Image);
    private static readonly HashSet<string> Kinds = new(StringComparer.Ordinal) { "picture", "chart", "static", "diagram", "media" };
    public static IEnumerable<Item> Of(JsonObject slide)
    {
        var key = (string?)slide["key"] ?? ""; return Walk(slide["layers"] as JsonArray);
        IEnumerable<Item> Walk(JsonArray? l)
        {
            foreach (var n in (l ?? new()).OfType<JsonObject>())
            {
                var kind = (string?)n["kind"] ?? ""; var id = (string?)n["id"] ?? ""; var m = Regex.Match(id, "^" + Regex.Escape(key) + "/o([0-9]+)$");
                if (Kinds.Contains(kind) && m.Success && ((string?)n["origin"] is null or "slide") && (bool?)n["hidden"] != true) yield return new(int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), (string?)n["name"] ?? "", kind, (string?)n["altText"] ?? "", (bool?)n["decorative"] == true, kind == "picture" ? (string?)n["image"] : null);
                if (kind == "group" && string.IsNullOrWhiteSpace((string?)n["altText"])) foreach (var x in Walk(n["children"] as JsonArray)) yield return x;
            }
        }
    }
}
