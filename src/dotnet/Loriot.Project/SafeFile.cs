namespace Loriot.Project;

/// <summary>
/// Écritures dans un dossier que d'autres programmes regardent (antivirus, synchronisation, indexation) : un fichier tenu
/// ouvert un instant n'est pas une panne. On réessaie, puis on copie quand le renommage reste refusé.
/// </summary>
public static class SafeFile
{
    /// <summary>Réessaie tant que le fichier est pris, `ms` au plus.</summary>
    public static T Retry<T>(Func<T> act, int ms = 6000)
    {
        var end = Environment.TickCount64 + ms;
        for (var wait = 30; ; wait = Math.Min(wait * 2, 500))
            try { return act(); }
            catch (Exception e) when (Busy(e) && Environment.TickCount64 < end) { Thread.Sleep(wait); }
    }
    public static void Retry(Action act, int ms = 6000) => Retry(() => { act(); return 0; }, ms);
    /// <summary>Pris par un autre : partage ou verrou refusé, accès refusé pendant une analyse. Un disque plein ou un chemin absent échouent tout de suite.</summary>
    private static bool Busy(Exception e) => e is UnauthorizedAccessException || (e is IOException and not (FileNotFoundException or DirectoryNotFoundException or PathTooLongException) && ((e.HResult & 0xFFFF) is 32 or 33 or 5 || !OperatingSystem.IsWindows() && (e.HResult & 0xFFFF) is 11 or 13));

    /// <summary>Donne son nom définitif à un fichier ; en dernier recours, le copie et laisse l'original à effacer plus tard.</summary>
    public static void Move(string from, string to, int ms = 6000)
    {
        try { Retry(() => File.Move(from, to, true), ms); return; } catch (Exception e) when (Busy(e)) { }
        using (var i = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var o = new FileStream(to, FileMode.Create)) i.CopyTo(o, 1 << 20);
        try { File.Delete(from); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
