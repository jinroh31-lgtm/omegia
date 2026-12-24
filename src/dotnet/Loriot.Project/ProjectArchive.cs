using System.IO.Compression;
using System.Text.Json.Nodes;

namespace Loriot.Project;

public sealed record ArchiveProblem(string Entry, string Reason);

/// <summary>
/// Archive du projet (F-184) : présentation + dossier de données (sans verrou ni historique par défaut) + inventaire
/// SHA-256. Import : chemins vérifiés (aucune sortie du dossier cible, pas de chemin absolu), tailles bornées,
/// empreintes contrôlées, refus avec diagnostic si incomplète ou corrompue.
/// </summary>
public static class ProjectArchive
{
    public const string ManifestName = "omegia-archive.json";
    public const long MaxEntryBytes = 8L * 1024 * 1024 * 1024;
    public const int MaxEntries = 100_000;

    public static void Export(string presentationPath, string dataDir, string zipPath, bool includeHistory = false)
    {
        var entries = new JsonArray();
        var tmp = zipPath + ".tmp";
        if (File.Exists(tmp)) File.Delete(tmp);
        using (var zip = ZipFile.Open(tmp, ZipArchiveMode.Create))
        {
            var fixedTime = new DateTimeOffset(2000, 1, 1, 0, 0, 0, TimeSpan.Zero); // archives comparables
            void Add(string file, string name)
            {
                var e = zip.CreateEntry(name, CompressionLevel.Optimal);
                e.LastWriteTime = fixedTime;
                using (var src = File.OpenRead(file)) using (var dst = e.Open()) src.CopyTo(dst);
                entries.Add(new JsonObject { ["path"] = name, ["size"] = new FileInfo(file).Length, ["sha256"] = AtomicFile.Sha256File(file) });
            }
            Add(presentationPath, "presentation/" + Path.GetFileName(presentationPath));
            foreach (var f in Directory.EnumerateFiles(dataDir, "*", SearchOption.AllDirectories).OrderBy(x => x, StringComparer.Ordinal))
            {
                var rel = Path.GetRelativePath(dataDir, f).Replace('\\', '/');
                if (rel == ".lock" || rel.EndsWith(AtomicFile.TempSuffix, StringComparison.Ordinal)) continue;
                if (!includeHistory && rel.StartsWith("history/", StringComparison.Ordinal)) continue;
                Add(f, "project/" + rel);
            }
            var m = zip.CreateEntry(ManifestName);
            m.LastWriteTime = fixedTime;
            using var ms = m.Open();
            ms.Write(DeterministicJson.ToBytes(new JsonObject { ["format"] = "omegia.archive", ["version"] = 1, ["entries"] = entries }));
        }
        File.Move(tmp, zipPath, overwrite: true);
    }

    /// <summary>Vérifie une archive sans rien extraire.</summary>
    public static List<ArchiveProblem> Verify(string zipPath)
    {
        var problems = new List<ArchiveProblem>();
        try
        {
            using var zip = ZipFile.OpenRead(zipPath);
            var manifestEntry = zip.GetEntry(ManifestName) ?? zip.GetEntry(FormerName.Of(ManifestName));
            if (manifestEntry == null) { problems.Add(new ArchiveProblem(ManifestName, "inventaire absent")); return problems; }
            JsonObject manifest;
            using (var s = manifestEntry.Open()) manifest = JsonNode.Parse(s) as JsonObject ?? throw new InvalidDataException();
            var expected = new Dictionary<string, (long size, string sha)>(StringComparer.Ordinal);
            foreach (var e in (manifest["entries"] as JsonArray) ?? new JsonArray())
                expected[(string)e!["path"]!] = ((long)e["size"]!, (string)e["sha256"]!);
            if (zip.Entries.Count > MaxEntries) problems.Add(new ArchiveProblem("", "trop d'entrées"));
            var presentations = 0;
            foreach (var e in zip.Entries)
            {
                if (e.FullName == ManifestName || e.FullName == FormerName.Of(ManifestName)) continue;
                if (!IsSafe(e.FullName)) { problems.Add(new ArchiveProblem(e.FullName, "chemin refusé")); continue; }
                if (e.Length > MaxEntryBytes) { problems.Add(new ArchiveProblem(e.FullName, "taille excessive")); continue; }
                if (!expected.TryGetValue(e.FullName, out var exp)) { problems.Add(new ArchiveProblem(e.FullName, "absent de l'inventaire")); continue; }
                using var st = e.Open();
                var sha = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(st)).ToLowerInvariant();
                if (sha != exp.sha || e.Length != exp.size) problems.Add(new ArchiveProblem(e.FullName, "empreinte différente"));
                if (e.FullName.StartsWith("presentation/", StringComparison.Ordinal)) presentations++;
                expected.Remove(e.FullName);
            }
            foreach (var missing in expected.Keys) problems.Add(new ArchiveProblem(missing, "fichier manquant"));
            if (presentations != 1) problems.Add(new ArchiveProblem("presentation/", "une présentation attendue"));
        }
        catch (Exception e) when (e is InvalidDataException or IOException or System.Text.Json.JsonException or InvalidOperationException or NullReferenceException)
        {
            problems.Add(new ArchiveProblem("", "archive illisible : " + e.GetType().Name));
        }
        return problems;
    }

    /// <summary>Chemin d'entrée sûr : relatif, sans « .. », sans racine ni lecteur, sans caractères de contrôle.</summary>
    public static bool IsSafe(string name)
    {
        if (string.IsNullOrEmpty(name) || name.Length > 400) return false;
        if (name.StartsWith('/') || name.StartsWith('\\') || name.Contains(':') || name.Contains('\\')) return false;
        if (name.Any(c => c < 0x20)) return false;
        foreach (var seg in name.Split('/'))
            if (seg == ".." || seg == ".") return false;
        return true;
    }

    /// <summary>Importe dans un dossier de destination ; renvoie le chemin de la présentation importée.</summary>
    public static string Import(string zipPath, string destDir, bool replaceExisting)
    {
        var problems = Verify(zipPath);
        if (problems.Count > 0) throw new InvalidDataException("Archive refusée : " + string.Join(" ; ", problems.Select(p => p.Entry + " (" + p.Reason + ")")));
        using var zip = ZipFile.OpenRead(zipPath);
        var pres = zip.Entries.Single(e => e.FullName.StartsWith("presentation/", StringComparison.Ordinal));
        var presName = pres.FullName["presentation/".Length..];
        var presPath = Path.Combine(destDir, presName);
        var dataDir = ProjectStore.DataDirFor(presPath);
        if (File.Exists(presPath) || Directory.Exists(dataDir))
        {
            if (!replaceExisting)
            {
                var stem = Path.GetFileNameWithoutExtension(presName) + " (importé)";
                presPath = Path.Combine(destDir, stem + Path.GetExtension(presName));
                dataDir = ProjectStore.DataDirFor(presPath);
            }
            else if (Directory.Exists(dataDir)) Directory.Delete(dataDir, true);
        }
        var rootFull = Path.GetFullPath(destDir) + Path.DirectorySeparatorChar;
        foreach (var e in zip.Entries)
        {
            string target;
            if (e.FullName == ManifestName || e.FullName == FormerName.Of(ManifestName)) continue;
            if (e == pres) target = presPath;
            else if (e.FullName.StartsWith("project/", StringComparison.Ordinal)) target = Path.Combine(dataDir, e.FullName["project/".Length..]);
            else continue;
            var full = Path.GetFullPath(target);
            if (!full.StartsWith(rootFull, StringComparison.Ordinal)) throw new InvalidDataException("chemin hors destination : " + e.FullName);
            Directory.CreateDirectory(Path.GetDirectoryName(full)!);
            using var src = e.Open();
            using var ms = new MemoryStream();
            src.CopyTo(ms);
            AtomicFile.Write(full, ms.ToArray());
        }
        return presPath;
    }
}
