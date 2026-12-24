using System.Text.Json.Nodes;

namespace Loriot.App;

/// <summary>Ce qu'un lecteur d'écran dit de chaque objet d'une diapositive, dans l'ordre de l'hôte (F-189). Doit suivre ce que dessine « scene.ts ».</summary>
public static class ReadingItems
{
    /// <param name="Quiet">null : l'objet est lu ; « decorative » ou « empty » sinon.</param>
    public sealed record Item(string Id, string Name, string Role, string Text, string? Quiet, bool Theme, bool NoAlt, double X, double Y, double W, double H);

    public static List<Item> Of(JsonObject slide, double width, double height)
    {
        var nodes = ((slide["layers"] as JsonArray) ?? new()).OfType<JsonObject>().Where(n => (string?)n["id"] != null).ToDictionary(n => (string)n["id"]!, StringComparer.Ordinal); var l = new List<Item>();
        foreach (var id in Loriot.Publish.Module.ReadingOrder.Host(slide)) if (nodes.TryGetValue(id, out var n) && (bool?)n["hidden"] != true)
            {
                var text = Said(n); var x = n["xfrm"] as JsonObject; double P(string k, double of) => Math.Round(((double?)x?[k] ?? 0) / Math.Max(1, of) * 100, 2);
                l.Add(new(id, Name(n), Role(n), text.Length > 600 ? text[..600] + "…" : text, (bool?)n["decorative"] == true ? "decorative" : text.Length == 0 ? "empty" : null, (string?)n["origin"] is "layout" or "master", Named.Contains(Kind(n)) && Alt(n).Length == 0, P("x", width), P("y", height), P("cx", width), P("cy", height)));
            }
        return l;
    }
    private static readonly HashSet<string> Named = new(StringComparer.Ordinal) { "picture", "chart", "diagram", "media", "static" };
    private static string Kind(JsonObject n) => (string?)n["kind"] ?? ""; private static string Name(JsonObject n) => (string?)n["name"] ?? ""; private static string Alt(JsonObject n) => ((string?)n["altText"] ?? "").Trim();
    private static bool Acts(JsonObject n) => n["action"] is JsonObject a && (a["click"] != null || a["hover"] != null || a["sound"] != null);
    private static string Role(JsonObject n) => (string?)n["placeholder"]?["type"] is "title" or "ctrTitle" ? "title" : Acts(n) && Kind(n) is "shape" or "picture" ? "button" : Kind(n);
    private static string Said(JsonObject n)
    {
        if ((bool?)n["decorative"] == true || (bool?)n["hidden"] == true) return ""; var alt = Alt(n); string Kids() => Join(((n["children"] as JsonArray) ?? new()).OfType<JsonObject>().Select(Said), " · ");
        var own = Kind(n) switch
        {
            "shape" or "connector" => Text(n["text"]) is { Length: > 0 } t ? t : Acts(n) ? "" : alt,
            "group" => Join(new[] { alt, Kids() }, " : "),
            "diagram" => Join(new[] { alt.Length > 0 ? alt : Name(n), Kids() }, " : "),
            "table" => Join(new[] { alt, Join(((n["rows"] as JsonArray) ?? new()).SelectMany(r => (r?["cells"] as JsonArray) ?? new()).Select(c => Text(c?["text"])), " · ") }, " : "),
            "math" => (string?)n["linear"] ?? "",
            _ => alt.Length > 0 ? alt : Name(n),
        };
        // un objet cliquable porte un bouton nommé en plus de son contenu
        if (!Acts(n)) return own; var name = alt.Length > 0 ? alt : Name(n); return own.Length == 0 || own == name ? name : own + " · " + name;
    }
    private static string Join(IEnumerable<string> l, string by) => string.Join(by, l.Where(x => x.Length > 0));
    private static string Text(JsonNode? t) => Join(((t?["paragraphs"] as JsonArray) ?? new()).Select(p => string.Concat(((p?["runs"] as JsonArray) ?? new()).Select(r => (string?)r?["text"] ?? "")).Trim()), " · ");
}
