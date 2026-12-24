using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace Loriot.Publish.Module;

/// <summary>Fichier produit pour le module : chemin relatif (séparateur « / ») et contenu.</summary>
public sealed record ModuleFile(string Path, byte[] Bytes);

/// <summary>Charge utile d'une diapositive (IF-4 `SlidePayload`) et ses actifs.</summary>
public sealed record SlideOutput(JsonObject Payload, IReadOnlyList<ModuleFile> Assets);

/// <summary>
/// Frontière avec Dev A (`Loriot.Publish/Scene`, `Assets`, `Fonts`) : compile une diapositive du modèle (IF-1)
/// en charge utile publiée. L'implémentation de Dev A remplacera <see cref="PassThroughSceneProvider"/>.
/// </summary>
public interface ISceneProvider
{
    SlideOutput Compile(JsonObject model, JsonObject slide);
}

/// <summary>
/// Implémentation minimale : la scène du modèle est publiée telle quelle (le moteur la rend directement),
/// les actifs référencés sont copiés sous m/i ou m/a avec un nom par empreinte de contenu (dédoublonnage, F-192).
/// </summary>
public sealed class PassThroughSceneProvider : ISceneProvider
{
    private readonly Func<string, string?> _assetSource;
    public PassThroughSceneProvider(Func<string, string?> assetSource) { _assetSource = assetSource; }

    public SlideOutput Compile(JsonObject model, JsonObject slide)
    {
        var assets = new JsonObject();
        var files = new List<ModuleFile>();
        foreach (var id in ReferencedAssets(slide).Distinct(StringComparer.Ordinal).OrderBy(x => x, StringComparer.Ordinal))
        {
            var src = _assetSource(id);
            if (src == null || !File.Exists(src)) continue;
            var bytes = File.ReadAllBytes(src);
            var ext = System.IO.Path.GetExtension(src).ToLowerInvariant();
            var folder = ext is ".mp4" or ".m4a" or ".mp3" or ".wav" or ".webm" ? "m/a/" : "m/i/";
            var path = folder + Convert.ToHexString(SHA256.HashData(bytes))[..12].ToLowerInvariant() + ext;
            assets[id] = path;
            files.Add(new ModuleFile(path, bytes));
        }
        var payload = new JsonObject
        {
            ["format"] = "loriot.slide", ["version"] = 1,
            ["slideSize"] = model["slideSize"]?.DeepClone(),
            ["slide"] = slide.DeepClone(),
            ["assets"] = assets, ["fonts"] = new JsonArray(),
        };
        return new SlideOutput(payload, files);
    }

    /// <summary>Identifiants d'actifs cités par la scène (images, médias, affiches, remplissages image).</summary>
    public static IEnumerable<string> ReferencedAssets(JsonNode? n)
    {
        switch (n)
        {
            case JsonObject o:
                foreach (var (k, v) in o)
                {
                    if (v is JsonValue jv && jv.TryGetValue<string>(out var s) && (k is "image" or "media" or "poster" or "asset")) yield return s;
                    foreach (var x in ReferencedAssets(v)) yield return x;
                }
                break;
            case JsonArray a:
                foreach (var v in a) foreach (var x in ReferencedAssets(v)) yield return x;
                break;
        }
    }
}
