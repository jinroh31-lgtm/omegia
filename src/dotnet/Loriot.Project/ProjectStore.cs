using System.Text.Json.Nodes;

namespace Loriot.Project;

/// <summary>Situation constatée à l'ouverture d'une présentation (F-183, F-204, F-211, F-195).</summary>
public enum OpenSituation
{
    /// <summary>Données du projet trouvées à côté de la présentation.</summary>
    Ready,
    /// <summary>Présentation sans projet : création à la première action de l'auteur.</summary>
    NoProject,
    /// <summary>Présentation renommée ou déplacée sans ses données : réassociation guidée proposée.</summary>
    DataElsewhere,
    /// <summary>Identifiant présent dans la présentation mais données introuvables : reconstitution partielle.</summary>
    DataMissing,
    /// <summary>Le dossier voisin appartient à un autre projet (présentation copiée) : duplication proposée.</summary>
    CopiedPresentation,
    /// <summary>Projet ouvert ailleurs (verrou valide).</summary>
    Locked,
}

public enum WarningKind { CloudOnly, OfflineFile, ConflictCopy, NewerVersionReadOnly, CorruptRestored, UncleanShutdown, AttachmentCopy, OrphanTemp }

public sealed record StoreWarning(WarningKind Kind, string Detail);

public sealed class OpenResult
{
    public OpenSituation Situation { get; init; }
    public ProjectSession? Session { get; init; }
    public string ExpectedDataDir { get; init; } = "";
    public string? FoundDataDir { get; init; }
    public LockInfo? Holder { get; init; }
    /// <summary>La présentation porte encore l'identifiant du projet dont elle est la copie (duplication faite, puis fermée sans enregistrer) : à réinscrire.</summary>
    public bool StaleLink { get; init; }
    public List<StoreWarning> Warnings { get; } = new();
}

/// <summary>IF-7 : magasin de projet.</summary>
public interface IProjectStore
{
    OpenResult Open(string presentationPath, string? projectIdInPresentation);
    ProjectSession Create(string presentationPath, string title, string lang = "fr");
    /// <summary>Réassociation : déplace (ou copie) le dossier de données trouvé à côté de la présentation.</summary>
    ProjectSession Reassociate(string presentationPath, string foundDataDir, bool copy);
    /// <summary>Présentation copiée : duplication du projet avec un nouvel identifiant.</summary>
    ProjectSession Duplicate(string presentationPath, string sourceDataDir);
}

/// <summary>Index local (non synchronisé) des dossiers de données connus : %LOCALAPPDATA%\loriot\projects.json.</summary>
public sealed class ProjectIndex
{
    private readonly string _file;
    public ProjectIndex(string localRoot) { _file = Path.Combine(localRoot, "projects.json"); }

    public string? Find(string projectId)
    {
        var o = Load();
        return (string?)o[projectId];
    }

    public void Remember(string projectId, string dataDir)
    {
        var o = Load();
        o[projectId] = dataDir;
        AtomicFile.Write(_file, DeterministicJson.ToBytes(o));
    }

    private JsonObject Load()
    {
        try { return File.Exists(_file) ? (JsonNode.Parse(File.ReadAllText(_file)) as JsonObject ?? new JsonObject()) : new JsonObject(); }
        catch (System.Text.Json.JsonException) { return new JsonObject(); }
    }
}

public sealed class ProjectStore : IProjectStore
{
    public const string DataSuffix = ".loriot";
    public const string ProjectFileName = "project.json";

    private readonly string _localRoot;
    private readonly IFileAttributesProbe _probe;
    private readonly Func<DateTimeOffset> _now;
    private readonly ProjectIndex _index;

    public ProjectStore(string localRoot, IFileAttributesProbe? probe = null, Func<DateTimeOffset>? now = null)
    {
        _localRoot = localRoot;
        _probe = probe ?? new SystemAttributesProbe();
        _now = now ?? (() => DateTimeOffset.UtcNow);
        _index = new ProjectIndex(localRoot);
    }

    public static string DataDirFor(string presentationPath) =>
        Path.Combine(Path.GetDirectoryName(Path.GetFullPath(presentationPath))!, Path.GetFileNameWithoutExtension(presentationPath) + DataSuffix);

    public OpenResult Open(string presentationPath, string? projectIdInPresentation)
    {
        var dataDir = DataDirFor(presentationPath);
        var file = Path.Combine(dataDir, ProjectFileName);
        if (!Directory.Exists(dataDir) || !File.Exists(file))
        {
            if (string.IsNullOrEmpty(projectIdInPresentation)) return new OpenResult { Situation = OpenSituation.NoProject, ExpectedDataDir = dataDir };
            var known = _index.Find(projectIdInPresentation);
            if (known != null && File.Exists(Path.Combine(known, ProjectFileName)))
                return new OpenResult { Situation = OwnerStillThere(known, presentationPath) ? OpenSituation.CopiedPresentation : OpenSituation.DataElsewhere, ExpectedDataDir = dataDir, FoundDataDir = known };
            // Recherche bornée : dossiers *.loriot voisins (présentation renommée sur place).
            var dir = Path.GetDirectoryName(dataDir)!;
            foreach (var d in Directory.Exists(dir) ? Directory.EnumerateDirectories(dir, "*" + DataSuffix) : Array.Empty<string>())
            {
                var id = PeekProjectId(Path.Combine(d, ProjectFileName));
                if (id == projectIdInPresentation) return new OpenResult { Situation = OwnerStillThere(d, presentationPath) ? OpenSituation.CopiedPresentation : OpenSituation.DataElsewhere, ExpectedDataDir = dataDir, FoundDataDir = d };
            }
            return new OpenResult { Situation = OpenSituation.DataMissing, ExpectedDataDir = dataDir };
        }
        var r = new OpenResult();
        var peek = PeekProjectId(file);
        var stale = !string.IsNullOrEmpty(projectIdInPresentation) && peek != null && peek != projectIdInPresentation;
        if (stale && PeekProjectId(file, "copiedFrom") != projectIdInPresentation)
            return new OpenResult { Situation = OpenSituation.CopiedPresentation, ExpectedDataDir = dataDir, FoundDataDir = dataDir };
        var lk = ProjectLock.TryAcquire(dataDir, _now, out var holder);
        if (lk == null) return new OpenResult { Situation = OpenSituation.Locked, ExpectedDataDir = dataDir, Holder = holder };
        var session = Load(presentationPath, dataDir, lk, out var warnings);
        var res = new OpenResult { Situation = OpenSituation.Ready, StaleLink = stale, Session = session, ExpectedDataDir = dataDir, FoundDataDir = dataDir };
        res.Warnings.AddRange(warnings);
        if (IsAttachmentCopy(presentationPath)) res.Warnings.Add(new StoreWarning(WarningKind.AttachmentCopy, presentationPath));
        return res;
    }

    private static bool IsAttachmentCopy(string p)
    {
        var full = Path.GetFullPath(p);
        return full.Contains(Path.DirectorySeparatorChar + "Content.Outlook" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
            || full.Contains(Path.DirectorySeparatorChar + "INetCache" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
            || full.StartsWith(Path.GetFullPath(Path.GetTempPath()), StringComparison.OrdinalIgnoreCase);
    }

    private static string? PeekProjectId(string file, string key = "projectId")
    {
        try { return (string?)(JsonNode.Parse(File.ReadAllBytes(file)) as JsonObject)?[key]; }
        catch (Exception e) when (e is IOException or System.Text.Json.JsonException) { return null; }
    }

    private ProjectSession Load(string presentationPath, string dataDir, ProjectLock lk, out List<StoreWarning> warnings)
    {
        warnings = new List<StoreWarning>();
        var file = Path.Combine(dataDir, ProjectFileName);
        if (AtomicFile.CleanOrphans(dataDir) > 0) warnings.Add(new StoreWarning(WarningKind.OrphanTemp, dataDir));
        switch (SyncAwareness.Classify(_probe.Get(file)))
        {
            case SyncState.CloudOnly: warnings.Add(new StoreWarning(WarningKind.CloudOnly, file)); break;
            case SyncState.Offline: warnings.Add(new StoreWarning(WarningKind.OfflineFile, file)); break;
        }
        foreach (var c in SyncAwareness.FindConflictCopies(file)) warnings.Add(new StoreWarning(WarningKind.ConflictCopy, c));
        var history = new History(dataDir, _now);
        ProjectDocument doc;
        try { doc = ProjectDocument.Parse(File.ReadAllBytes(file)); }
        catch (Exception e) when (e is InvalidDataException or System.Text.Json.JsonException)
        {
            // Fichier illisible : on garde une copie et on restaure la dernière version cohérente (F-195).
            var copy = Path.Combine(dataDir, "project.corrompu-" + _now().UtcDateTime.ToString("yyyyMMddTHHmmss", System.Globalization.CultureInfo.InvariantCulture) + ".json");
            File.Copy(file, copy, overwrite: true);
            var last = history.List().Select(h => history.TryLoad(h.File)).FirstOrDefault(d => d != null);
            if (last == null) { lk.Dispose(); throw new InvalidDataException("project.json illisible et aucune version de l'historique n'est utilisable."); }
            doc = last;
            AtomicFile.Write(file, doc.ToBytes());
            warnings.Add(new StoreWarning(WarningKind.CorruptRestored, copy));
        }
        var readOnly = doc.IsFromNewerMajor;
        if (readOnly) warnings.Add(new StoreWarning(WarningKind.NewerVersionReadOnly, doc.SchemaVersion));
        var marker = DirtyMarker(doc.ProjectId);
        if (File.Exists(marker)) warnings.Add(new StoreWarning(WarningKind.UncleanShutdown, File.ReadAllText(marker)));
        _index.Remember(doc.ProjectId, dataDir);
        return new ProjectSession(presentationPath, dataDir, doc, lk, history, readOnly, _now, marker);
    }

    internal string DirtyMarker(string projectId) => Path.Combine(_localRoot, "run", "dirty-" + projectId + ".txt");

    public ProjectSession Create(string presentationPath, string title, string lang = "fr")
    {
        var dataDir = DataDirFor(presentationPath);
        Directory.CreateDirectory(dataDir);
        var doc = ProjectDocument.New(Guid.NewGuid().ToString("D"), Path.GetFileName(presentationPath), title, lang);
        AtomicFile.Write(Path.Combine(dataDir, ProjectFileName), doc.ToBytes());
        var lk = ProjectLock.TryAcquire(dataDir, _now, out _) ?? throw new IOException("Verrou du projet indisponible");
        _index.Remember(doc.ProjectId, dataDir);
        var s = new ProjectSession(presentationPath, dataDir, doc, lk, new History(dataDir, _now), false, _now, DirtyMarker(doc.ProjectId));
        s.History.Snapshot(doc, "création");
        return s;
    }

    /// <summary>La présentation d'origine est toujours à côté de ses données : celle qu'on ouvre en est une copie, déplacer les données la dépouillerait.</summary>
    private static bool OwnerStillThere(string dataDir, string presentationPath)
    {
        try
        {
            var name = (string?)ProjectDocument.Parse(File.ReadAllBytes(Path.Combine(dataDir, ProjectFileName))).Presentation["relativePath"]; if (string.IsNullOrEmpty(name)) return false;
            var owner = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(dataDir)!, name)); return File.Exists(owner) && !string.Equals(owner, Path.GetFullPath(presentationPath), StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Text.Json.JsonException or InvalidDataException or FormatException) { return false; }
    }

    public ProjectSession Reassociate(string presentationPath, string foundDataDir, bool copy)
    {
        var target = DataDirFor(presentationPath);
        if (Directory.Exists(target)) throw new IOException("Un dossier de données existe déjà : " + target);
        if (copy) CopyDir(foundDataDir, target);
        else Directory.Move(foundDataDir, target);
        var doc = ProjectDocument.Parse(File.ReadAllBytes(Path.Combine(target, ProjectFileName)));
        doc.Presentation["relativePath"] = Path.GetFileName(presentationPath);
        AtomicFile.Write(Path.Combine(target, ProjectFileName), doc.ToBytes());
        var r = Open(presentationPath, doc.ProjectId);
        return r.Session ?? throw new IOException("Réassociation impossible : " + r.Situation);
    }

    public ProjectSession Duplicate(string presentationPath, string sourceDataDir)
    {
        var target = DataDirFor(presentationPath);
        var tmp = target + ".copie-" + Guid.NewGuid().ToString("N")[..6];
        CopyDir(sourceDataDir, tmp, skipHistory: true);
        if (Directory.Exists(target)) Directory.Delete(target, true);
        Directory.Move(tmp, target);
        var file = Path.Combine(target, ProjectFileName);
        var doc = ProjectDocument.Parse(File.ReadAllBytes(file));
        doc.Root["copiedFrom"] = CustomXmlLink.ReadProjectId(presentationPath, _probe) is { Length: > 0 } carried ? carried : doc.ProjectId;
        doc.Root["projectId"] = Guid.NewGuid().ToString("D");
        doc.Presentation["relativePath"] = Path.GetFileName(presentationPath);
        AtomicFile.Write(file, doc.ToBytes());
        var r = Open(presentationPath, doc.ProjectId);
        return r.Session ?? throw new IOException("Duplication impossible : " + r.Situation);
    }

    internal static void CopyDir(string src, string dst, bool skipHistory = false)
    {
        Directory.CreateDirectory(dst);
        foreach (var f in Directory.EnumerateFiles(src, "*", SearchOption.AllDirectories))
        {
            var rel = Path.GetRelativePath(src, f);
            if (rel == ".lock" || (skipHistory && rel.StartsWith("history", StringComparison.Ordinal))) continue;
            var to = Path.Combine(dst, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            File.Copy(f, to, overwrite: true);
        }
    }
}

/// <summary>Projet ouvert : document, enregistrement atomique, autosauvegarde, historique, restauration.</summary>
public sealed class ProjectSession : IDisposable
{
    private readonly ProjectLock _lock;
    private readonly Func<DateTimeOffset> _now;
    private readonly string _dirtyMarker;
    private byte[] _lastSaved;

    public string PresentationPath { get; }
    public string DataDir { get; }
    public ProjectDocument Document { get; private set; }
    public History History { get; }
    public bool ReadOnly { get; }
    public bool IsDirty => !Document.ToBytes().AsSpan().SequenceEqual(_lastSaved);

    internal ProjectSession(string presentationPath, string dataDir, ProjectDocument doc, ProjectLock lk, History history, bool readOnly, Func<DateTimeOffset> now, string dirtyMarker)
    {
        PresentationPath = presentationPath; DataDir = dataDir; Document = doc; _lock = lk; History = history; ReadOnly = readOnly; _now = now;
        _dirtyMarker = dirtyMarker;
        _lastSaved = doc.ToBytes();
        Directory.CreateDirectory(Path.GetDirectoryName(dirtyMarker)!);
        File.WriteAllText(dirtyMarker, dataDir); // effacé à la fermeture propre : sa présence signale un arrêt brutal
    }

    public string ProjectFile => Path.Combine(DataDir, ProjectStore.ProjectFileName);

    /// <summary>Enregistre (atomique) ; rien n'est écrit si le contenu n'a pas changé (octets identiques, F-211).</summary>
    public bool Save()
    {
        if (ReadOnly) throw new InvalidOperationException("Projet d'une version plus récente : lecture seule.");
        var bytes = Document.ToBytes();
        if (bytes.AsSpan().SequenceEqual(_lastSaved) && File.Exists(ProjectFile)) return false;
        AtomicFile.Write(ProjectFile, bytes);
        _lastSaved = bytes;
        return true;
    }

    /// <summary>Tic d'autosauvegarde (intervalle réglable, F-212) : enregistrement + version d'historique si modifié.</summary>
    public bool AutosaveTick(string reason = "sauvegarde automatique")
    {
        if (ReadOnly) return false;
        var changed = Save();
        if (changed) History.Snapshot(Document, reason, MediaRefs());
        _lock.Refresh(_now());
        return changed;
    }

    /// <summary>Point de restauration avant une opération risquée (F-195).</summary>
    public void RestorePoint(string reason) { Save(); History.Snapshot(Document, reason, MediaRefs()); }

    private IEnumerable<string> MediaRefs()
    {
        var media = Path.Combine(DataDir, "media");
        return Directory.Exists(media) ? Directory.EnumerateFiles(media).Select(Path.GetFileName).OfType<string>().OrderBy(x => x, StringComparer.Ordinal) : Enumerable.Empty<string>();
    }

    /// <summary>Restaure une version : en remplacement (un point de restauration est d'abord créé) ou dans une copie.</summary>
    public string Restore(string historyFile, bool inCopy)
    {
        var doc = History.TryLoad(historyFile) ?? throw new InvalidDataException("Version illisible");
        if (inCopy)
        {
            var copyDir = DataDir[..^ProjectStore.DataSuffix.Length] + " (version restaurée)" + ProjectStore.DataSuffix;
            Directory.CreateDirectory(copyDir);
            doc.Root["projectId"] = Guid.NewGuid().ToString("D");
            AtomicFile.Write(Path.Combine(copyDir, ProjectStore.ProjectFileName), doc.ToBytes());
            return copyDir;
        }
        RestorePoint("avant restauration");
        Document = doc;
        Save();
        return DataDir;
    }

    public void Dispose()
    {
        try { if (!ReadOnly) Save(); } catch (IOException) { }
        try { File.Delete(_dirtyMarker); } catch (IOException) { }
        _lock.Dispose();
    }

}
