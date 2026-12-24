using System.Globalization;
using System.IO.Compression;
using System.Text.Json.Nodes;

namespace Loriot.Project;

/// <summary>Une version de l'historique (F-212).</summary>
public sealed record HistoryEntry(string File, DateTimeOffset At, string Reason, string Summary, long Bytes, IReadOnlyList<string> MissingMedia);

/// <summary>
/// Historique du projet (`history/`, D-22) : versions compressées de `project.json` et références des médias par empreinte
/// (jamais de copie des médias) ; dédoublonnage par empreinte ; rétention bornée (nombre et quota, 200 Mo par défaut).
/// </summary>
public sealed class History
{
    private readonly string _dir;
    private readonly Func<DateTimeOffset> _now;
    public long QuotaBytes { get; set; } = 200L * 1024 * 1024;
    public int MaxVersions { get; set; } = 200;

    public History(string projectDir, Func<DateTimeOffset> now)
    {
        _dir = Path.Combine(projectDir, "history");
        _now = now;
    }

    public string Directory => _dir;

    /// <summary>Ajoute une version si le contenu a changé depuis la dernière ; renvoie le fichier créé ou null.</summary>
    public string? Snapshot(ProjectDocument doc, string reason, IEnumerable<string>? mediaRefs = null)
    {
        var bytes = doc.ToBytes();
        var hash = AtomicFile.Sha256(bytes)[..12];
        var list = List();
        if (list.Count > 0 && list[0].File.EndsWith("-" + hash + ".json.gz", StringComparison.Ordinal)) return null;
        var prev = list.Count > 0 ? TryLoad(list[0].File) : null;
        var at = _now();
        var name = at.UtcDateTime.ToString("yyyyMMdd'T'HHmmssfff'Z'", CultureInfo.InvariantCulture) + "-" + hash + ".json.gz";
        var media = new JsonArray();
        foreach (var m in mediaRefs ?? Array.Empty<string>()) media.Add(m);
        var envelope = new JsonObject
        {
            ["at"] = at.ToString("o", CultureInfo.InvariantCulture),
            ["reason"] = reason,
            ["summary"] = Summarize(prev, doc),
            ["media"] = media,
            ["project"] = JsonNode.Parse(bytes),
        };
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.SmallestSize, leaveOpen: true))
            gz.Write(DeterministicJson.ToBytes(envelope));
        System.IO.Directory.CreateDirectory(_dir);
        var path = Path.Combine(_dir, name);
        AtomicFile.Write(path, ms.ToArray());
        Prune();
        return path;
    }

    /// <summary>Versions, de la plus récente à la plus ancienne.</summary>
    public List<HistoryEntry> List()
    {
        var res = new List<HistoryEntry>();
        if (!System.IO.Directory.Exists(_dir)) return res;
        foreach (var f in System.IO.Directory.EnumerateFiles(_dir, "*.json.gz").OrderByDescending(Path.GetFileName, StringComparer.Ordinal))
        {
            var env = TryEnvelope(f);
            if (env == null) continue;
            res.Add(new HistoryEntry(f, DateTimeOffset.Parse((string)env["at"]!, CultureInfo.InvariantCulture), (string?)env["reason"] ?? "",
                (string?)env["summary"] ?? "", new FileInfo(f).Length, Array.Empty<string>()));
        }
        return res;
    }

    public ProjectDocument? TryLoad(string file)
    {
        var env = TryEnvelope(file);
        if (env?["project"] is not JsonObject p) return null;
        try { return ProjectDocument.Parse(DeterministicJson.ToBytes(p.DeepClone())); }
        catch (InvalidDataException) { return null; }
    }

    /// <summary>Médias référencés par une version et absents du dossier `media/` (restauration signalée, F-212).</summary>
    public IReadOnlyList<string> MissingMedia(string file, string projectDir)
    {
        var env = TryEnvelope(file);
        var res = new List<string>();
        if (env?["media"] is JsonArray a)
            foreach (var m in a)
            {
                var name = (string?)m;
                if (name != null && !File.Exists(Path.Combine(projectDir, "media", name))) res.Add(name);
            }
        return res;
    }

    private static JsonObject? TryEnvelope(string file)
    {
        try
        {
            using var fs = File.OpenRead(file);
            using var gz = new GZipStream(fs, CompressionMode.Decompress);
            return JsonNode.Parse(gz) as JsonObject;
        }
        catch (Exception e) when (e is IOException or InvalidDataException or System.Text.Json.JsonException) { return null; }
    }

    private void Prune()
    {
        var files = System.IO.Directory.EnumerateFiles(_dir, "*.json.gz").OrderByDescending(Path.GetFileName, StringComparer.Ordinal).ToList();
        long total = 0;
        for (var i = 0; i < files.Count; i++)
        {
            total += new FileInfo(files[i]).Length;
            if (i >= 1 && (i >= MaxVersions || total > QuotaBytes))
                try { File.Delete(files[i]); } catch (IOException) { }
        }
    }

    /// <summary>Résumé lisible : diapositives dont les réglages ont changé, réglages du cours.</summary>
    internal static string Summarize(ProjectDocument? prev, ProjectDocument cur)
    {
        if (prev == null) return "première version";
        var parts = new List<string>();
        if (!JsonNode.DeepEquals(prev.Root["course"], cur.Root["course"])) parts.Add("réglages du module");
        var changed = new List<string>();
        foreach (var kv in cur.Slides)
            if (!JsonNode.DeepEquals(prev.Slides[kv.Key], kv.Value)) changed.Add(kv.Key);
        foreach (var kv in prev.Slides) if (!cur.Slides.ContainsKey(kv.Key)) changed.Add(kv.Key);
        if (changed.Count > 0) parts.Add("diapositives " + string.Join(", ", changed.Take(8)) + (changed.Count > 8 ? "…" : ""));
        if (!JsonNode.DeepEquals(prev.Root["publish"], cur.Root["publish"])) parts.Add("publication");
        return parts.Count == 0 ? "autres données" : string.Join(" ; ", parts);
    }
}
