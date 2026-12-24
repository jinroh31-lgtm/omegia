using System.Text.Json.Nodes;

namespace Loriot.Publish.Module;

/// <summary>Ordre de lecture d'une diapositive (F-189) : celui de l'hôte, sauf réglage de l'auteur gardé dans le projet (jamais réécrit dans la présentation).</summary>
public static class ReadingOrder
{
    /// <summary>L'ordre choisi d'abord ; un objet disparu est oublié, un objet nouveau se range après celui qui le précède dans l'hôte.</summary>
    public static List<string> Merge(IReadOnlyList<string> host, IReadOnlyList<string> saved)
    {
        var known = host.ToHashSet(StringComparer.Ordinal); var l = saved.Where(known.Contains).Distinct(StringComparer.Ordinal).ToList(); if (l.Count == 0) return host.ToList();
        var there = l.ToHashSet(StringComparer.Ordinal); string? before = null;
        foreach (var id in host) { if (there.Add(id)) l.Insert(before == null ? 0 : l.IndexOf(before) + 1, id); before = id; }
        return l;
    }
    private static List<string> Ids(JsonNode? n) => ((n as JsonArray) ?? new()).OfType<JsonValue>().Select(v => v.TryGetValue<string>(out var s) ? s : "").Where(s => s.Length > 0).ToList();
    public static List<string> Host(JsonObject slide) => Ids(slide["readingOrder"]);
    /// <summary>Réglage de l'auteur, ou null s'il suit l'hôte.</summary>
    public static List<string>? Saved(JsonObject? set) => Ids(set?["a11y"]?["readingOrder"]) is { Count: > 0 } l ? l : null;
    public static List<string> Of(JsonObject slide, JsonObject? set) => Saved(set) is { } s ? Merge(Host(slide), s) : Host(slide);
    public static void Save(JsonObject set, IReadOnlyList<string>? order)
    {
        if (order is { Count: > 0 }) { if (set["a11y"] is not JsonObject a) set["a11y"] = a = new JsonObject(); a["readingOrder"] = new JsonArray(order.Select(x => (JsonNode)x).ToArray()); }
        else if (set["a11y"] is JsonObject b) { b.Remove("readingOrder"); if (b.Count == 0) set.Remove("a11y"); }
    }
}
