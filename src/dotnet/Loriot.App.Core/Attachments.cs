using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Loriot.Publish.Module;
using Loriot.Project;

namespace Loriot.App;

/// <summary>Fichiers joints au cours (F-060) et dossiers web (F-062) : copiés dans le projet, l'original n'est plus nécessaire ensuite.</summary>
public static class Attachments
{
    public const long MaxFile = 300_000_000;
    private static readonly HashSet<string> Junk = new(StringComparer.OrdinalIgnoreCase) { "desktop.ini", "thumbs.db", ".ds_store" };

    /// <summary>Copie un fichier dans le projet ; null si sa nature est refusée ou s'il est trop lourd.</summary>
    public static JsonObject? AddFile(string dataDir, string file)
    {
        var i = new FileInfo(file); var ext = i.Extension.ToLowerInvariant(); if (!i.Exists || i.Length > MaxFile || DocsContent.Refused.Contains(ext)) return null;
        string h; using (var s = i.OpenRead()) h = System.Convert.ToHexString(SHA256.HashData(s))[..12].ToLowerInvariant(); var r = $"media/doc-{h}{ModulePublisher.SafeName(ext)}"; var to = Path.Combine(dataDir, r.Replace('/', Path.DirectorySeparatorChar)); Directory.CreateDirectory(Path.GetDirectoryName(to)!);
        if (!File.Exists(to)) { File.Copy(file, to + ".tmp", true); File.SetAttributes(to + ".tmp", FileAttributes.Normal); Loriot.Project.SafeFile.Move(to + ".tmp", to); }
        return new JsonObject { ["ref"] = r, ["name"] = i.Name, ["size"] = i.Length, ["title"] = Path.GetFileNameWithoutExtension(i.Name).Replace('_', ' ').Trim() };
    }

    public sealed record Folder(IReadOnlyList<string> Files, long Bytes, bool TooBig);
    /// <summary>Fichiers visibles du dossier d'une page ; le parcours s'arrête aux limites, sans suivre les raccourcis de dossier.</summary>
    public static Folder Scan(string root, long max = WebContent.Max, int maxFiles = WebContent.MaxFiles)
    {
        var l = new List<string>(); long n = 0; var todo = new Stack<(string Dir, int Depth)>(); todo.Push((root, 0));
        while (todo.TryPop(out var at))
        {
            foreach (var f in new DirectoryInfo(at.Dir).EnumerateFiles().Where(f => (f.Attributes & (FileAttributes.Hidden | FileAttributes.System)) == 0 && !Junk.Contains(f.Name)).OrderBy(f => f.Name, StringComparer.Ordinal)) { l.Add(f.FullName); n += f.Length; if (l.Count > maxFiles || n > max) return new(l, n, true); }
            foreach (var d in new DirectoryInfo(at.Dir).EnumerateDirectories().Where(d => (d.Attributes & (FileAttributes.Hidden | FileAttributes.System)) == 0 && !d.Name.StartsWith('.') && d.LinkTarget == null)) if (at.Depth < 20) todo.Push((d.FullName, at.Depth + 1));
        }
        return new(l, n, false);
    }
    /// <summary>Copie la page (et son dossier) dans le projet, sous un nom neuf : une ancienne copie reste valable pour l'historique.</summary>
    public static JsonObject AddWeb(string dataDir, string html, bool whole)
    {
        var from = Path.GetDirectoryName(Path.GetFullPath(html))!; var scan = whole ? Scan(from) : new Folder(new[] { Path.GetFullPath(html) }, new FileInfo(html).Length, false); if (scan.TooBig) throw new InvalidOperationException("dossier trop lourd");
        var id = "w" + System.Convert.ToHexString(RandomNumberGenerator.GetBytes(4)).ToLowerInvariant(); var to = WebContent.DirOf(dataDir, id); var tmp = to + ".tmp";
        try { foreach (var f in scan.Files) { var t = Path.Combine(tmp, Path.GetRelativePath(from, f)); Directory.CreateDirectory(Path.GetDirectoryName(t)!); File.Copy(f, t); } Directory.Move(tmp, to); } catch { try { if (Directory.Exists(tmp)) Directory.Delete(tmp, true); } catch (IOException) { } throw; }
        return new JsonObject { ["dir"] = id, ["entry"] = Path.GetFileName(html), ["count"] = scan.Files.Count, ["bytes"] = scan.Bytes };
    }
}

/// <summary>Vérification d'une adresse, à la demande de l'auteur seulement (F-193) : elle répond, et accepte d'être montrée dans une autre page.</summary>
public sealed class LinkProbe : IDisposable
{
    private readonly HttpClient _http;
    public LinkProbe(HttpMessageHandler? h = null) { _http = new HttpClient(h ?? new SocketsHttpHandler { UseCookies = false, MaxAutomaticRedirections = 8, ConnectTimeout = TimeSpan.FromSeconds(8) }) { Timeout = TimeSpan.FromSeconds(15) }; _http.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (compatible; Omegia)"); }
    /// <returns>ok, refused (n'accepte pas d'être encadrée), gone (404 ou 410), unreachable (pas de réponse, ou réponse qui ne prouve rien)</returns>
    public async Task<string> Check(string url, CancellationToken ct = default)
    {
        if (!DocsContent.IsWeb(url)) return "gone";
        try
        {
            using var q = new HttpRequestMessage(HttpMethod.Get, url); using var r = await _http.SendAsync(q, HttpCompletionOption.ResponseHeadersRead, ct); if (r.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone) return "gone"; if (Refuses(r)) return "refused"; return r.IsSuccessStatusCode ? "ok" : "unreachable";
        }
        catch (Exception e) when (e is HttpRequestException or IOException || (e is TaskCanceledException && !ct.IsCancellationRequested)) { return "unreachable"; }
    }
    private static bool Refuses(HttpResponseMessage r)
    {
        // la règle récente (frame-ancestors) remplace l'ancienne quand les deux sont présentes
        if (r.Headers.TryGetValues("Content-Security-Policy", out var c)) { var a = c.SelectMany(x => x.Split(',', ';')).Select(x => x.Trim()).Where(x => x.StartsWith("frame-ancestors", StringComparison.OrdinalIgnoreCase)).ToList(); if (a.Count > 0) return a.Any(x => !x.Split(' ', StringSplitOptions.RemoveEmptyEntries).Skip(1).Any(s => s is "*" or "https:" or "http:")); }
        return r.Headers.TryGetValues("X-Frame-Options", out var f) && f.SelectMany(x => x.Split(',')).Any(x => x.Trim().ToUpperInvariant() is "DENY" or "SAMEORIGIN" || x.Trim().StartsWith("ALLOW-FROM", StringComparison.OrdinalIgnoreCase));
    }
    public void Dispose() => _http.Dispose();
}
