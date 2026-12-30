using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using Loriot.Project;

namespace Loriot.App;

/// <summary>Module emballé en exécutable Windows (F-152) : lanceur, ZIP du module, longueur, marque.</summary>
public static class ExePackage
{
    public const long Max = 1_500_000_000; private static readonly byte[] Mark = Encoding.ASCII.GetBytes("OMEGIA01");
    public static void Build(string launcher, string moduleDir, string target)
    {
        var tmp = target + ".tmp"; try
        {
            using (var o = File.Create(tmp))
            {
                using (var l = File.OpenRead(launcher)) l.CopyTo(o); var start = o.Position;
                using (var z = new ZipArchive(new Offset(o), ZipArchiveMode.Create, true)) foreach (var f in Directory.EnumerateFiles(moduleDir, "*", SearchOption.AllDirectories).OrderBy(x => x, StringComparer.Ordinal)) z.CreateEntryFromFile(f, Path.GetRelativePath(moduleDir, f).Replace('\\', '/'));
                var len = o.Length - start; if (len > Max) throw new InvalidDataException("trop lourd"); o.Seek(0, SeekOrigin.End); o.Write(BitConverter.GetBytes(len)); o.Write(Mark);
            }
            Loriot.Project.SafeFile.Move(tmp, target);
        }
        finally { File.Delete(tmp); }
    }
    /// <summary>Le ZIP commence à zéro pour lui-même, où qu'il soit dans le fichier.</summary>
    private sealed class Offset(Stream s) : Stream
    {
        private readonly long _at = s.Position; public override bool CanRead => false; public override bool CanSeek => false; public override bool CanWrite => true; public override long Length => s.Length - _at; public override long Position { get => s.Position - _at; set => throw new NotSupportedException(); }
        public override void Flush() => s.Flush(); public override int Read(byte[] b, int o, int c) => throw new NotSupportedException(); public override long Seek(long o, SeekOrigin w) => throw new NotSupportedException(); public override void SetLength(long v) => throw new NotSupportedException(); public override void Write(byte[] b, int o, int c) => s.Write(b, o, c);
    }
}

/// <summary>Remarques des relecteurs (F-214), gardées dans le dossier du projet (`relecture.json`).</summary>
public sealed class Remarks
{
    private readonly string _file; public JsonArray List { get; private set; } = new();
    public Remarks(string dataDir) { _file = Path.Combine(dataDir, "relecture.json"); if (File.Exists(_file)) try { List = JsonNode.Parse(File.ReadAllText(_file))?["list"]?.DeepClone() as JsonArray ?? new(); } catch (System.Text.Json.JsonException) { } }
    private void Save() => AtomicFile.Write(_file, DeterministicJson.ToBytes(new JsonObject { ["format"] = "omegia.remarks", ["version"] = 1, ["list"] = List.DeepClone() }));
    /// <returns>Nombre ajouté ; -1 : pas un fichier de remarques ; -2 : autre cours.</returns>
    public int Import(string json, string projectId)
    {
        JsonObject? o; try { o = JsonNode.Parse(json) as JsonObject; } catch (System.Text.Json.JsonException) { return -1; } if (S(o?["format"]) != "omegia.comments" || o!["list"] is not JsonArray l) return -1; if (S(o["course"]) != projectId) return -2;
        var by = Cut(S(o["by"]), 80); var have = List.OfType<JsonObject>().Select(x => S(x["id"])).ToHashSet(); var n = 0;
        foreach (var x in l.OfType<JsonObject>().Take(5000)) { var id = Cut(S(x["id"]), 40); var text = Cut(S(x["text"]), 4000).Trim(); if (id.Length == 0 || text.Length == 0 || !have.Add(id)) continue; List.Add(new JsonObject { ["id"] = id, ["slide"] = Cut(S(x["slide"]), 40), ["title"] = Cut(S(x["title"]), 200), ["text"] = text, ["at"] = Cut(S(x["at"]), 40), ["by"] = by, ["done"] = false }); n++; }
        if (n > 0) Save(); return n;
    }
    public void Done(string id, bool on) { if (List.OfType<JsonObject>().FirstOrDefault(x => S(x["id"]) == id) is { } r) { r["done"] = on; Save(); } }
    public void Delete(string id) { if (List.OfType<JsonObject>().FirstOrDefault(x => S(x["id"]) == id) is { } r) { List.Remove(r); Save(); } }
    /// <summary>Pour la fenêtre : numéro actuel de chaque diapositive (0 : supprimée depuis), dans l'ordre du cours.</summary>
    public JsonArray View(IReadOnlyList<string> slides) => new(List.OfType<JsonObject>().Select(x => { var o = (JsonObject)x.DeepClone(); var i = -1; for (var k = 0; k < slides.Count; k++) if (slides[k] == S(x["slide"])) i = k; o["now"] = i + 1; return o; }).OrderBy(o => (int)o["now"]! == 0).ThenBy(o => (int)o["now"]!).ThenBy(o => S(o["at"]), StringComparer.Ordinal).Select(o => (JsonNode)o).ToArray());
    private static string S(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : ""; private static string Cut(string s, int n) => s.Length > n ? s[..n] : s;
}

/// <summary>Ressources de l'auteur (F-175) : ses dossiers sont lus sur place, jamais copiés ; seules les sources ou licences notées sont enregistrées.</summary>
public sealed class ResourceIndex
{
    public const int MaxFiles = 20_000; private readonly string _file; public List<string> Folders { get; } = new(); private readonly Dictionary<string, string> _credits = new(StringComparer.OrdinalIgnoreCase);
    public sealed record Entry(string Id, string Path, string Name, string Kind, string Folder);
    private Dictionary<string, Entry> _all = new(); public IReadOnlyCollection<Entry> All => _all.Values;
    public ResourceIndex(string root)
    {
        _file = Path.Combine(root, "ressources.json"); if (!File.Exists(_file)) return; try { var o = JsonNode.Parse(File.ReadAllText(_file)); foreach (var f in (o?["folders"] as JsonArray) ?? new()) if ((string?)f is { } s) Folders.Add(s); foreach (var (k, v) in (o?["credits"] as JsonObject) ?? new()) if ((string?)v is { } s) _credits[k] = s; } catch (Exception e) when (e is System.Text.Json.JsonException or InvalidOperationException) { }
    }
    private void Save() => AtomicFile.Write(_file, DeterministicJson.ToBytes(new JsonObject { ["format"] = "omegia.resources", ["version"] = 1, ["folders"] = new JsonArray(Folders.Select(f => (JsonNode)f).ToArray()), ["credits"] = new JsonObject(_credits.OrderBy(x => x.Key, StringComparer.Ordinal).Select(x => KeyValuePair.Create(x.Key, (JsonNode?)x.Value))) }));
    public void Add(string folder) { folder = Path.GetFullPath(folder); if (Folders.Contains(folder, StringComparer.OrdinalIgnoreCase)) return; Folders.Add(folder); Save(); }
    public void Remove(string folder) { Folders.RemoveAll(f => f.Equals(folder, StringComparison.OrdinalIgnoreCase)); Save(); }
    public Entry? Find(string? id) => id != null ? _all.GetValueOrDefault(id) : null;
    public void Credit(string id, string text) { if (Find(id) is not { } e) return; if (text.Trim().Length == 0) _credits.Remove(e.Path); else _credits[e.Path] = text.Trim(); Save(); }
    public string? CreditOf(Entry e) => _credits.GetValueOrDefault(e.Path);
    public static string? KindOf(string f) => Path.GetExtension(f).ToLowerInvariant() switch { ".png" or ".jpg" or ".jpeg" or ".gif" or ".svg" or ".webp" or ".bmp" => "image", ".mp3" or ".wav" or ".m4a" or ".ogg" or ".flac" => "audio", ".mp4" or ".webm" or ".mov" or ".m4v" => "video", _ => null };
    public void Scan(CancellationToken ct)
    {
        var all = new Dictionary<string, Entry>(); var o = new EnumerationOptions { RecurseSubdirectories = true, MaxRecursionDepth = 8, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System | FileAttributes.Offline };
        foreach (var f in Folders.Where(Directory.Exists)) foreach (var p in Directory.EnumerateFiles(f, "*", o)) { ct.ThrowIfCancellationRequested(); if (all.Count >= MaxFiles) break; if (KindOf(p) is not { } k) continue; var id = Convert2.Hash(p); all[id] = new(id, p, Path.GetFileNameWithoutExtension(p), k, f); }
        _all = all;
    }
    private static class Convert2 { public static string Hash(string s) => System.Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(s.ToLowerInvariant())))[..16].ToLowerInvariant(); }
}
