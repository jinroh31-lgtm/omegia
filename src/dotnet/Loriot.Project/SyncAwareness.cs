using System.Text.RegularExpressions;

namespace Loriot.Project;

/// <summary>État d'un fichier vis-à-vis d'un service de synchronisation (I-49, jury T-8/T-9).</summary>
public enum SyncState { Local, CloudOnly, Offline }

/// <summary>Lecture des attributs sans déclencher de rapatriement (interface injectable pour les tests).</summary>
public interface IFileAttributesProbe
{
    FileAttributes? Get(string path);
}

public sealed class SystemAttributesProbe : IFileAttributesProbe
{
    public FileAttributes? Get(string path)
    {
        try { return File.GetAttributes(path); } catch (IOException) { return null; } catch (UnauthorizedAccessException) { return null; }
    }
}

public static class SyncAwareness
{
    public const int RecallOnOpen = 0x40000;
    public const int RecallOnDataAccess = 0x400000;
    public const int OfflineAttr = 0x1000;

    public static SyncState Classify(FileAttributes? a)
    {
        if (a == null) return SyncState.Local;
        var v = (int)a.Value;
        if ((v & OfflineAttr) != 0) return SyncState.Offline;
        if ((v & (RecallOnOpen | RecallOnDataAccess)) != 0) return SyncState.CloudOnly;
        return SyncState.Local;
    }

    // Copies de conflit : « project (1).json », « project-PC-NOM.json », « project-conflict… », « project – copie ».
    private static readonly Regex Conflict = new(
        @"^(?<base>.+?)(\s\(\d+\)|-[A-Za-z0-9][A-Za-z0-9_-]{1,40}|[- ]conflict.*|\s[-–]\s?(copie|copy).*)\.(?<ext>json|lock)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>Repère les copies de conflit d'un fichier du projet (ex. project.json) dans son dossier.</summary>
    public static IReadOnlyList<string> FindConflictCopies(string file)
    {
        var dir = Path.GetDirectoryName(file)!;
        var baseName = Path.GetFileNameWithoutExtension(file);
        var res = new List<string>();
        if (!Directory.Exists(dir)) return res;
        foreach (var f in Directory.EnumerateFiles(dir))
        {
            var name = Path.GetFileName(f);
            if (string.Equals(name, Path.GetFileName(file), StringComparison.OrdinalIgnoreCase)) continue;
            var m = Conflict.Match(name);
            if (m.Success && string.Equals(m.Groups["base"].Value, baseName, StringComparison.OrdinalIgnoreCase)) res.Add(f);
        }
        res.Sort(StringComparer.Ordinal);
        return res;
    }
}
