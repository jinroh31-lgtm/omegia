using System.Diagnostics;
using System.Text.Json.Nodes;

namespace Loriot.Project;

/// <summary>Informations du verrou `.lock` (PID, machine, horodatage ; péremption 10 min, I-49).</summary>
public sealed record LockInfo(int Pid, string Machine, DateTimeOffset At);

/// <summary>Verrou de projet. Créé en exclusif ; un verrou périmé (ou d'un processus mort sur la même machine) est repris.</summary>
public sealed class ProjectLock : IDisposable
{
    public static readonly TimeSpan Staleness = TimeSpan.FromMinutes(10);
    private readonly string _path;
    private bool _released;

    private ProjectLock(string path) { _path = path; }

    public static string PathFor(string projectDir) => Path.Combine(projectDir, ".lock");

    /// <summary>Tente de prendre le verrou ; renvoie null et le détenteur si le projet est ouvert ailleurs.</summary>
    public static ProjectLock? TryAcquire(string projectDir, Func<DateTimeOffset> now, out LockInfo? holder)
    {
        holder = null;
        var path = PathFor(projectDir);
        for (var attempt = 0; attempt < 2; attempt++)
        {
            try
            {
                using (var fs = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    var b = DeterministicJson.Utf8NoBom.GetBytes(Serialize(new LockInfo(Environment.ProcessId, Environment.MachineName, now())));
                    fs.Write(b);
                    fs.Flush(true);
                }
                return new ProjectLock(path);
            }
            catch (IOException) when (File.Exists(path))
            {
                holder = Read(path);
                if (holder != null && !IsStale(holder, now())) return null;
                try { File.Delete(path); } catch (IOException) { return null; }
            }
        }
        return null;
    }

    public static bool IsStale(LockInfo l, DateTimeOffset now)
    {
        if (now - l.At > Staleness) return true;
        if (string.Equals(l.Machine, Environment.MachineName, StringComparison.OrdinalIgnoreCase))
        {
            if (l.Pid == Environment.ProcessId) return false;
            try { using var p = Process.GetProcessById(l.Pid); return p.HasExited; }
            catch (ArgumentException) { return true; }
        }
        return false;
    }

    /// <summary>Renouvelle l'horodatage (appelé par l'autosauvegarde).</summary>
    public void Refresh(DateTimeOffset now)
    {
        if (_released) return;
        AtomicFile.Write(_path, DeterministicJson.Utf8NoBom.GetBytes(Serialize(new LockInfo(Environment.ProcessId, Environment.MachineName, now))));
    }

    public static LockInfo? Read(string path)
    {
        try
        {
            var o = JsonNode.Parse(File.ReadAllText(path))!.AsObject();
            return new LockInfo((int)o["pid"]!, (string)o["machine"]!, DateTimeOffset.Parse((string)o["at"]!, System.Globalization.CultureInfo.InvariantCulture));
        }
        catch (Exception e) when (e is IOException or System.Text.Json.JsonException or FormatException or InvalidOperationException or NullReferenceException) { return null; }
    }

    private static string Serialize(LockInfo l) =>
        new JsonObject { ["pid"] = l.Pid, ["machine"] = l.Machine, ["at"] = l.At.ToString("o", System.Globalization.CultureInfo.InvariantCulture) }.ToJsonString();

    public void Dispose()
    {
        if (_released) return;
        _released = true;
        try { File.Delete(_path); } catch (IOException) { }
    }
}
