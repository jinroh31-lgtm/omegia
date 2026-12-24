using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Loriot.Project;

/// <summary>
/// Sérialisation déterministe (architecture §3.3, F-211) : UTF-8 sans BOM, LF, indentation 2 espaces,
/// ordre des propriétés = ordre du schéma puis propriétés inconnues dans leur ordre d'origine, aucun horodatage.
/// </summary>
public static class DeterministicJson
{
    private static readonly Dictionary<string, string[]> Orders = new()
    {
        ["$"] = new[] { "format", "schemaVersion", "projectId", "presentation", "course", "slides", "publish", "narration", "attachments", "ext" },
        ["presentation"] = new[] { "relativePath", "fingerprint", "slideIdsKnown" },
        ["course"] = new[] { "title", "lang", "navigation", "resume", "stateOnReturn", "autoStart", "keyboard", "completion", "lms" },
        ["slide"] = new[] { "titleOverride", "hidden", "advance", "locked", "nav", "stateOnReturn", "outlineLevel", "a11y" },
        ["advance"] = new[] { "onClick", "afterMs", "mode" },
        ["nav"] = new[] { "next", "prev" },
        ["a11y"] = new[] { "readingOrder", "altText", "decorative", "lang", "writtenBackToHost" },
    };

    public static readonly UTF8Encoding Utf8NoBom = new(false);

    public static byte[] ToBytes(JsonNode node)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms, new JsonWriterOptions { Indented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
            Write(w, node, "$");
        var text = Utf8NoBom.GetString(ms.ToArray()).Replace("\r\n", "\n") + "\n";
        return Utf8NoBom.GetBytes(text);
    }

    public static string ToText(JsonNode node) => Utf8NoBom.GetString(ToBytes(node));

    private static void Write(Utf8JsonWriter w, JsonNode? n, string ctx)
    {
        switch (n)
        {
            case null: w.WriteNullValue(); break;
            case JsonObject o:
                w.WriteStartObject();
                foreach (var (k, v) in Ordered(o, ctx))
                {
                    w.WritePropertyName(k);
                    Write(w, v, ChildContext(ctx, k));
                }
                w.WriteEndObject();
                break;
            case JsonArray a:
                w.WriteStartArray();
                foreach (var item in a) Write(w, item, ctx + "[]");
                w.WriteEndArray();
                break;
            case JsonValue v:
                if (v.TryGetValue<double>(out var d) && !v.TryGetValue<long>(out _) && Math.Floor(d) == d && Math.Abs(d) < 9e15)
                    w.WriteNumberValue((long)d); // nombres entiers sans « .0 »
                else v.WriteTo(w);
                break;
        }
    }

    private static string ChildContext(string ctx, string key) => ctx switch
    {
        "$" when key == "slides" => "slides",
        "slides" => "slide",
        _ => key,
    };

    private static IEnumerable<KeyValuePair<string, JsonNode?>> Ordered(JsonObject o, string ctx)
    {
        if (ctx == "slides") return o.ToList(); // ordre des clés = ordre des diapositives, imposé par l'appelant
        if (!Orders.TryGetValue(ctx, out var order)) return o.OrderBy(kv => kv.Key, StringComparer.Ordinal).ToList();
        var known = order.Where(o.ContainsKey).Select(k => new KeyValuePair<string, JsonNode?>(k, o[k]));
        var unknown = o.Where(kv => Array.IndexOf(order, kv.Key) < 0);
        return known.Concat(unknown).ToList();
    }
}
