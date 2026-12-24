using System.Security.Cryptography;

namespace Loriot.Project;

/// <summary>
/// Écriture atomique (I-49, F-204) : fichier temporaire dans le même dossier, vidage sur disque (WriteThrough + Flush(true)),
/// puis remplacement (ReplaceFile sous Windows via File.Replace, renommage sinon). Nouvel essai si le service de
/// synchronisation tient le fichier ouvert. Jamais de fichier cible à moitié écrit.
/// </summary>
public static class AtomicFile
{
    /// <summary>Point d'injection de pannes pour les tests (F-195) : appelé à chaque étape ; lever une exception simule un arrêt.</summary>
    internal static Action<string>? Fault;

    public const string TempSuffix = ".loriot-tmp";

    public static void Write(string path, byte[] data, int retries = 5)
    {
        var dir = Path.GetDirectoryName(Path.GetFullPath(path))!;
        Directory.CreateDirectory(dir);
        var tmp = Path.Combine(dir, "." + Path.GetFileName(path) + "." + Convert.ToHexString(RandomNumberGenerator.GetBytes(4)) + TempSuffix);
        try
        {
            using (var fs = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
            {
                Fault?.Invoke("write-begin");
                fs.Write(data, 0, data.Length / 2);
                Fault?.Invoke("write-half");
                fs.Write(data, data.Length / 2, data.Length - data.Length / 2);
                fs.Flush(true);
            }
            Fault?.Invoke("before-replace");
            for (var attempt = 0; ; attempt++)
            {
                try
                {
                    if (File.Exists(path) && OperatingSystem.IsWindows()) File.Replace(tmp, path, null, ignoreMetadataErrors: true);
                    else File.Move(tmp, path, overwrite: true);
                    break;
                }
                catch (IOException) when (attempt < retries)
                {
                    Thread.Sleep(50 << attempt); // 50 → 800 ms
                }
            }
            Fault?.Invoke("after-replace");
        }
        finally
        {
            try { if (File.Exists(tmp)) File.Delete(tmp); } catch (IOException) { }
        }
    }

    /// <summary>Supprime les temporaires orphelins laissés par un arrêt brutal.</summary>
    public static int CleanOrphans(string dir)
    {
        var n = 0;
        if (!Directory.Exists(dir)) return 0;
        foreach (var f in Directory.EnumerateFiles(dir, "*" + TempSuffix))
        {
            try { File.Delete(f); n++; } catch (IOException) { }
        }
        return n;
    }

    public static string Sha256(byte[] data) => Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant();
    public static string Sha256File(string path)
    {
        using var fs = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();
    }
}
