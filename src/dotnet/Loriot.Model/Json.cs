// Sérialisation déterministe du modèle et du projet (architecture §3.3, F-211) :
// UTF-8 sans BOM, LF, indentation 2 espaces, ordre de déclaration, valeurs nulles omises, entiers seulement.
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Loriot.Model;

public static class ModelJson
{
    public static readonly JsonSerializerOptions Options = Create();
    static JsonSerializerOptions Create()
    {
        var o = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            WriteIndented = true,
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };
        return o;
    }
    public static string Serialize<T>(T value)
    {
        var s = JsonSerializer.Serialize(value, Options);
        return s.Replace("\r\n", "\n") + "\n";
    }
    public static byte[] SerializeUtf8<T>(T value) => new UTF8Encoding(false).GetBytes(Serialize(value));
    public static T Deserialize<T>(string json) => JsonSerializer.Deserialize<T>(json, Options) ?? throw new JsonException("document vide");
}

public sealed class PathCommandConverter : JsonConverter<PathCommand>
{
    public override PathCommand Read(ref Utf8JsonReader r, Type t, JsonSerializerOptions o)
    {
        if (r.TokenType != JsonTokenType.StartArray) throw new JsonException("commande de tracé attendue");
        r.Read(); var op = r.GetString()![0]; var args = new List<long>();
        while (r.Read() && r.TokenType != JsonTokenType.EndArray) args.Add(r.GetInt64());
        return new PathCommand(op, args.ToArray());
    }
    public override void Write(Utf8JsonWriter w, PathCommand v, JsonSerializerOptions o)
    {
        w.WriteStartArray(); w.WriteStringValue(v.Op.ToString()); foreach (var a in v.Args) w.WriteNumberValue(a); w.WriteEndArray();
    }
}

public sealed class GeometryConverter : JsonConverter<Geometry>
{
    public override Geometry Read(ref Utf8JsonReader r, Type t, JsonSerializerOptions o)
    {
        using var doc = JsonDocument.ParseValue(ref r);
        var g = new Geometry(); var e = doc.RootElement;
        if (e.TryGetProperty("preset", out var p)) g.Preset = p.GetString();
        if (e.TryGetProperty("adj", out var a)) foreach (var kv in a.EnumerateObject()) g.Adj[kv.Name] = kv.Value.GetInt64();
        if (e.TryGetProperty("custom", out var c)) g.Custom = c.Deserialize<CustomGeometry>(o);
        return g;
    }
    public override void Write(Utf8JsonWriter w, Geometry v, JsonSerializerOptions o)
    {
        w.WriteStartObject();
        if (v.Custom != null) { w.WritePropertyName("custom"); JsonSerializer.Serialize(w, v.Custom, o); }
        else { w.WriteString("preset", v.Preset ?? "rect"); w.WritePropertyName("adj"); w.WriteStartObject(); foreach (var kv in v.Adj) w.WriteNumber(kv.Key, kv.Value); w.WriteEndObject(); }
        w.WriteEndObject();
    }
}
