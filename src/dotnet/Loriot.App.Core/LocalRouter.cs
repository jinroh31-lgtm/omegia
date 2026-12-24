using Loriot.Publish.Module;

namespace Loriot.App;

public sealed record LocalResponse(int Status, string Reason, byte[] Body, string Headers);

/// <summary>
/// Origine locale unique du composant web : /ui/*, /module/*, /sim/* servis depuis des dossiers, tout le reste refusé.
/// Aucun serveur ni port : l'application répond à WebResourceRequested. Une même origine est nécessaire à la plateforme
/// simulée (l'API SCORM est cherchée dans la fenêtre parente).
/// </summary>
public sealed class LocalRouter
{
    public const string Host = "eapsilon.example";
    public const string Origin = "https://" + Host;
    private readonly Dictionary<string, string> _roots = new(StringComparer.Ordinal);
    public void Map(string prefix, string dir) => _roots[prefix] = Path.GetFullPath(dir);

    private static readonly Dictionary<string, string> Mime = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8", [".js"] = "text/javascript; charset=utf-8", [".mjs"] = "text/javascript; charset=utf-8", [".wasm"] = "application/wasm", [".css"] = "text/css; charset=utf-8", [".json"] = "application/json",
        [".png"] = "image/png", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".gif"] = "image/gif", [".webp"] = "image/webp", [".svg"] = "image/svg+xml",
        [".mp4"] = "video/mp4", [".m4a"] = "audio/mp4", [".mp3"] = "audio/mpeg", [".wav"] = "audio/wav", [".ttf"] = "font/ttf", [".pdf"] = "application/pdf",
        [".htm"] = "text/html; charset=utf-8", [".txt"] = "text/plain; charset=utf-8", [".xml"] = "application/xml", [".woff"] = "font/woff", [".woff2"] = "font/woff2", [".ico"] = "image/x-icon", [".webm"] = "video/webm", [".ogg"] = "audio/ogg",
    };

    public LocalResponse Handle(string uri, string? range = null)
    {
        if (!Uri.TryCreate(uri, UriKind.Absolute, out var u) || u.Scheme != "https" || u.Host != Host) return Refuse(403, "Forbidden");
        var parts = Uri.UnescapeDataString(u.AbsolutePath).TrimStart('/').Split('/', 2);
        if (parts.Length < 2 || !_roots.TryGetValue(parts[0], out var root)) return Refuse(404, "Not Found");
        if (!Loriot.Project.ProjectArchive.IsSafe(parts[1])) return Refuse(403, "Forbidden");
        var file = Path.GetFullPath(Path.Combine(root, parts[1]));
        if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal) || !File.Exists(file)) return Refuse(404, "Not Found");
        var size = new FileInfo(file).Length;
        var head = "Content-Type: " + (Mime.TryGetValue(Path.GetExtension(file), out var m) ? m : "application/octet-stream") + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nAccept-Ranges: bytes";
        // contenu web de l'auteur : isolé par le moteur lui-même, même ouvert hors de son cadre ; le reste du module garde sa politique
        if (parts[0] == "module") head += "\r\nContent-Security-Policy: " + (parts[1].StartsWith("web/", StringComparison.Ordinal) ? "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-presentation" : ModulePublisher.Csp.Replace("frame-src 'self'", "frame-src 'self' https: http:", StringComparison.Ordinal));
        if (range != null && System.Text.RegularExpressions.Regex.Match(range, @"^bytes=(\d+)-(\d*)$") is { Success: true } r)
        {
            // Seule la partie demandée est lue (une capture pèse des gigaoctets) ; une demande sans fin reçoit un morceau, le lecteur demande la suite.
            if (!long.TryParse(r.Groups[1].Value, out var from) || from >= size) return Refuse(416, "Range Not Satisfiable");
            var to = r.Groups[2].Length > 0 && long.TryParse(r.Groups[2].Value, out var e) ? Math.Min(size - 1, e) : size - 1; to = Math.Min(to, from + MaxPart - 1); if (to < from) return Refuse(416, "Range Not Satisfiable");
            return new LocalResponse(206, "Partial Content", Read(file, from, (int)(to - from + 1)), head + $"\r\nContent-Range: bytes {from}-{to}/{size}");
        }
        if (size > int.MaxValue / 2) return Refuse(413, "Too Large");
        var body = Read(file, 0, (int)size);
        return new LocalResponse(200, "OK", body, head);
    }
    public const int MaxPart = 8 << 20;
    private static byte[] Read(string file, long from, int n) { using var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); s.Seek(from, SeekOrigin.Begin); var b = new byte[n]; var k = s.ReadAtLeast(b, n, false); return k == n ? b : b[..k]; }
    private static LocalResponse Refuse(int s, string r) => new(s, r, Array.Empty<byte>(), "Content-Type: text/plain");
}
