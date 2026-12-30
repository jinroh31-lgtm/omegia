using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Fichier de narration du projet, pistes calculées (`media/voix-…`) et dictionnaire commun à tous les projets (F-037, F-207).</summary>
public sealed class NarrationStore
{
    public string ContentDir { get; }
    public QuizStore Media { get; }
    public NarrationStore(string contentDir) { ContentDir = contentDir; Media = new QuizStore(contentDir); }

    public JsonObject? Load() => NarrationContent.Load(ContentDir);

    /// <summary>Piste publiée d'une diapositive : nom lié au contenu, donc jamais confondu avec une version en mémoire du navigateur.</summary>
    public string SaveTrack(string slide, string ext, byte[] data)
    {
        if (ext is not (".m4a" or ".wav") || data.Length < 44) throw new InvalidDataException("piste illisible");
        var name = $"voix-{ModulePublisher.SafeName(slide)}-{System.Convert.ToHexString(SHA256.HashData(data))[..10].ToLowerInvariant()}{ext}";
        var dir = Path.Combine(ContentDir, "media"); Directory.CreateDirectory(dir); var to = Path.Combine(dir, name); if (!File.Exists(to)) AtomicFile.Write(to, data);
        return "media/" + name;
    }

    private string CameraTemp(string ext) => ext is ".mp4" or ".webm" ? Path.Combine(ContentDir, "media", "camera-en-cours" + ext) : throw new InvalidDataException("vidéo non prise en charge");
    /// <summary>Prise de vue reçue par morceaux, écrite au fur et à mesure (une longue vidéo ne tient pas en mémoire).</summary>
    public string CameraPart(byte[] data, bool first, string ext)
    {
        var f = CameraTemp(ext); Directory.CreateDirectory(Path.GetDirectoryName(f)!); using var s = new FileStream(f, first ? FileMode.Create : FileMode.Append); s.Write(data); return f;
    }
    /// <summary>Dernier morceau écrit : nom définitif tiré du contenu.</summary>
    public string CameraDone(string ext)
    {
        var f = CameraTemp(ext); string h; using (var s = File.OpenRead(f)) { if (s.Length < 100) throw new InvalidDataException("vidéo vide"); h = System.Convert.ToHexString(SHA256.HashData(s))[..16].ToLowerInvariant(); }
        var name = "intervenant-" + h + ext; Loriot.Project.SafeFile.Move(f, Path.Combine(ContentDir, "media", name)); return "media/" + name;
    }

    /// <summary>Écrit le fichier puis retire les pistes calculées devenues inutiles ; les enregistrements sources ne sont jamais supprimés.</summary>
    public void Save(JsonObject file)
    {
        var o = (JsonObject)file.DeepClone(); o["format"] = NarrationContent.Format; o["version"] = NarrationContent.Version;
        Directory.CreateDirectory(Path.Combine(ContentDir, "contents")); AtomicFile.Write(NarrationContent.FileOf(ContentDir), DeterministicJson.ToBytes(o));
        var used = ((o["slides"] as JsonObject) ?? new()).Select(k => NarrationContent.TrackRef(k.Value as JsonObject)).OfType<string>().Select(r => Path.GetFileName(r)!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var dir = Path.Combine(ContentDir, "media"); if (Directory.Exists(dir)) foreach (var f in Directory.EnumerateFiles(dir, "voix-*")) if (!used.Contains(Path.GetFileName(f))) try { File.Delete(f); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    public static JsonArray LoadTerms(string file)
    {
        try { return File.Exists(file) && JsonNode.Parse(File.ReadAllText(file)) is JsonArray a ? a : new(); } catch (System.Text.Json.JsonException) { return new(); }
    }
    public static void SaveTerms(string file, JsonArray terms) => AtomicFile.Write(file, DeterministicJson.ToBytes(new JsonObject { ["t"] = new JsonArray(terms.OfType<JsonObject>().Where(t => (string?)t["term"] is { Length: > 0 and < 100 } && (string?)t["say"] is { Length: > 0 and < 300 }).Select(t => (JsonNode)new JsonObject { ["term"] = (string?)t["term"], ["say"] = (string?)t["say"] }).ToArray()) }["t"]!));
}
