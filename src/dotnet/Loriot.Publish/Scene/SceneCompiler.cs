// Loriot.Publish/Scene (Dev A) — compilation d'une diapositive du modèle (IF-1) en charge utile publiée (IF-4),
// implémentation de ISceneProvider (frontière avec Loriot.Publish/Module, Dev B).
// - actifs nommés par empreinte (m/i images, m/a médias, m/r segments de repli) ; images EMF/WMF signalées ;
// - polices d'auteur : incorporées si fsType l'autorise (data/f/<clé>.js, police complète en base64 — sous-ensemble
//   WOFF2 non fait en L1, voir avancement-dev-a.md), sinon substitution signalée (F-005, F-208).
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loriot.Publish.Fonts;
using Loriot.Publish.Module;

namespace Loriot.Publish.Scene;

public sealed record SceneAsset(byte[] Data, string Ext);

public sealed class SceneCompiler : ISceneProvider
{
    readonly Func<string, SceneAsset?> _assets;
    readonly Func<string, byte[]?> _fontFile;
    readonly Func<string, bool, bool, byte[]?>? _variants;
    readonly Dictionary<string, string> _fontKeys = new(StringComparer.Ordinal);
    public List<string> Notes { get; } = new();

    /// <param name="assets">identifiant d'actif du modèle → octets (OoxmlResult.Assets, cache de repli)</param>
    /// <param name="fontFile">nom de famille → fichier de police installé (null si absent du poste)</param>
    public SceneCompiler(Func<string, SceneAsset?> assets, Func<string, byte[]?>? fontFile = null, Func<string, bool, bool, byte[]?>? variants = null) { _assets = assets; _fontFile = fontFile ?? (_ => null); _variants = variants; }

    public SlideOutput Compile(JsonObject model, JsonObject slide)
    {
        var files = new List<ModuleFile>(); var map = new JsonObject();
        foreach (var id in PassThroughSceneProvider.ReferencedAssets(slide).Distinct(StringComparer.Ordinal).OrderBy(x => x, StringComparer.Ordinal))
        {
            var a = _assets(id); if (a == null) { Notes.Add($"actif introuvable : {id}"); continue; }
            var ext = "." + a.Ext.TrimStart('.').ToLowerInvariant();
            if (ext is ".emf" or ".wmf") Notes.Add($"image {ext} non affichable par les navigateurs ({id}) : export de l'hôte requis (repli)");
            var folder = IsFallback(slide, id) ? "m/r/" : ext is ".mp4" or ".m4a" or ".mp3" or ".wav" or ".webm" or ".aac" ? "m/a/" : "m/i/";
            var path = folder + Convert.ToHexString(SHA256.HashData(a.Data))[..12].ToLowerInvariant() + ext;
            map[id] = path; files.Add(new ModuleFile(path, a.Data));
        }
        var fonts = new JsonArray();
        foreach (var fam in FontsOf(slide).Distinct(StringComparer.Ordinal).OrderBy(x => x, StringComparer.Ordinal))
        {
            var bytes = _fontFile(fam);
            if (bytes == null) { Notes.Add($"police « {fam} » absente du poste : police de substitution du navigateur (signalée, F-005)"); continue; }
            var fs = FontLicense.ReadFsType(bytes);
            if (!FontLicense.Embeddable(fs)) { Notes.Add($"police « {fam} » : licence interdisant l'incorporation (fsType {fs}) — substitution ou contours à choisir (F-005, F-208)"); continue; }
            Embed(fam, "400", "normal", bytes);
            foreach (var (b, it) in new[] { (true, false), (false, true), (true, true) })
                if (_variants?.Invoke(fam, b, it) is { } v && FontLicense.Embeddable(FontLicense.ReadFsType(v)) && UsesStyle(slide, fam, b, it)) Embed(fam, b ? "700" : "400", it ? "italic" : "normal", v);
        }
        void Embed(string fam, string weight, string style, byte[] data)
        {
            var id = fam + "|" + weight + "|" + style;
            var key = _fontKeys.TryGetValue(id, out var k) ? k : _fontKeys[id] = "f" + Convert.ToHexString(SHA256.HashData(data))[..12].ToLowerInvariant();
            fonts.Add(key);
            var json = JsonSerializer.Serialize(new { family = fam, weight, style, data = Convert.ToBase64String(data) });
            files.Add(new ModuleFile($"data/f/{key}.js", Encoding.UTF8.GetBytes($"LRT.put({JsonSerializer.Serialize("f/" + key)}, {JsonSerializer.Serialize(json)});\n")));
        }
        var payload = new JsonObject
        {
            ["format"] = "loriot.slide", ["version"] = 1, ["slideSize"] = model["slideSize"]?.DeepClone(),
            ["slide"] = slide.DeepClone(), ["assets"] = map, ["fonts"] = fonts,
        };
        return new SlideOutput(payload, files);
    }

    static bool IsFallback(JsonNode slide, string id) => slide.ToJsonString().Contains($"\"asset\":\"{id}\"", StringComparison.Ordinal);
    static bool UsesStyle(JsonNode? n, string fam, bool b, bool i) => n switch
    {
        JsonObject o => (o["font"] is JsonObject f && (string?)f["latin"] == fam && ((bool?)o["b"] ?? false) == b && ((bool?)o["i"] ?? false) == i) || o.Any(x => UsesStyle(x.Value, fam, b, i)),
        JsonArray a => a.Any(x => UsesStyle(x, fam, b, i)),
        _ => false,
    };
    static IEnumerable<string> FontsOf(JsonNode? n)
    {
        switch (n)
        {
            case JsonObject o:
                if (o["font"] is JsonObject f && f["latin"] is JsonValue v && v.TryGetValue<string>(out var fam)) yield return fam;
                foreach (var (_, c) in o) foreach (var x in FontsOf(c)) yield return x;
                break;
            case JsonArray a: foreach (var c in a) foreach (var x in FontsOf(c)) yield return x; break;
        }
    }
}
