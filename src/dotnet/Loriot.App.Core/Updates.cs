// Mises à jour décidées par l'utilisateur (F-188) : paquet signé vérifié avant toute installation, recherche en ligne sur demande seulement.
using System.Security.Cryptography;
using System.Text.Json;

namespace Loriot.App.Core;

public sealed record Release(Version Version, Uri Setup, Uri Signature, string Notes);
public sealed class UpdateException(string key) : Exception(key) { public string Key { get; } = key; }

public sealed class Updates(string dir, HttpMessageHandler? handler = null, string? key = null)
{
    public const string Page = "https://github.com/jinroh31-lgtm/omegia/releases"; private const string Api = "https://api.github.com/repos/jinroh31-lgtm/omegia/releases/latest";
    /// <summary>Clé publique des paquets publiés ; la clé privée n'est jamais dans le dépôt.</summary>
    private const string PublicKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE8vum9V5Kj3gXq9q/wOfO4MoDhZlrVBw3rDewD7c4yK3eW0k7OoREw+7C34cS3nHhGixmQLbKCFWLVfe+g867Dg==";
    private const long MaxSetup = 1_500_000_000;

    private HttpClient Http() { var h = new HttpClient(handler ?? new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(15), MaxAutomaticRedirections = 5 }, handler == null) { Timeout = Timeout.InfiniteTimeSpan }; h.DefaultRequestHeaders.UserAgent.ParseAdd("Omegia"); return h; }

    /// <summary>Dernière version publiée, ou null si elle ne contient pas d'installateur signé.</summary>
    public async Task<Release?> LatestAsync(CancellationToken ct = default)
    {
        using var c = CancellationTokenSource.CreateLinkedTokenSource(ct); c.CancelAfter(TimeSpan.FromSeconds(20)); using var http = Http();
        try
        {
            using var r = await http.GetAsync(Api, c.Token); if (!r.IsSuccessStatusCode) throw new UpdateException("update.offline"); using var d = JsonDocument.Parse(await r.Content.ReadAsStringAsync(c.Token)); var o = d.RootElement;
            if (!System.Version.TryParse((o.GetProperty("tag_name").GetString() ?? "").TrimStart('v', 'V'), out var v)) return null; Uri? exe = null, sig = null;
            foreach (var a in o.GetProperty("assets").EnumerateArray()) { var n = a.GetProperty("name").GetString() ?? ""; if (!Uri.TryCreate(a.GetProperty("browser_download_url").GetString(), UriKind.Absolute, out var u) || u.Scheme != "https" || u.Host != "github.com") continue; if (n.Equals($"Omegia-Setup-{v}.exe", StringComparison.OrdinalIgnoreCase)) exe = u; else if (n.Equals($"Omegia-Setup-{v}.exe.sig", StringComparison.OrdinalIgnoreCase)) sig = u; }
            return exe == null || sig == null ? null : new(v, exe, sig, o.TryGetProperty("body", out var b) ? b.GetString() ?? "" : "");
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or KeyNotFoundException or InvalidOperationException) { if (ct.IsCancellationRequested) throw; throw new UpdateException("update.offline"); }
    }

    /// <summary>Télécharge puis vérifie ; un paquet refusé est effacé et rien d'autre ne change.</summary>
    public async Task<string> DownloadAsync(Release r, IProgress<double>? progress = null, CancellationToken ct = default)
    {
        Directory.CreateDirectory(dir); var path = Path.Combine(dir, $"Omegia-Setup-{r.Version}.exe"); if (File.Exists(path) && Verify(path)) return path; var part = path + ".part";
        try
        {
            using var http = Http(); await File.WriteAllBytesAsync(path + ".sig", await http.GetByteArrayAsync(r.Signature, ct), ct);
            using (var s = await http.GetAsync(r.Setup, HttpCompletionOption.ResponseHeadersRead, ct))
            {
                s.EnsureSuccessStatusCode(); var total = s.Content.Headers.ContentLength ?? 0; long n = 0; await using var from = await s.Content.ReadAsStreamAsync(ct); await using var to = File.Create(part); var buf = new byte[1 << 17]; int k;
                while ((k = await from.ReadAsync(buf, ct)) > 0) { n += k; if (n > MaxSetup) throw new UpdateException("update.refused"); await to.WriteAsync(buf.AsMemory(0, k), ct); if (total > 0) progress?.Report((double)n / total); }
            }
            File.Move(part, path, true); if (!Verify(path)) { File.Delete(path); File.Delete(path + ".sig"); throw new UpdateException("update.refused"); }
            // on garde deux installateurs : celui-ci et le précédent, pour pouvoir revenir en arrière
            foreach (var old in Kept().Skip(2)) { File.Delete(old.Path); File.Delete(old.Path + ".sig"); } return path;
        }
        catch (Exception e) when (e is HttpRequestException or IOException) { throw new UpdateException("update.broken"); }
        finally { try { File.Delete(part); } catch (IOException) { } }
    }

    /// <summary>Vrai si le fichier porte la signature d'Omegia (fichier « .sig » posé à côté).</summary>
    public bool Verify(string setup)
    {
        try { if (!File.Exists(setup) || !File.Exists(setup + ".sig")) return false; using var ec = ECDsa.Create(); ec.ImportSubjectPublicKeyInfo(System.Convert.FromBase64String(key ?? PublicKey), out _); using var s = File.OpenRead(setup); var sig = File.ReadAllBytes(setup + ".sig"); return sig.Length < 200 && ec.VerifyData(s, sig, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence); }
        catch (Exception e) when (e is CryptographicException or IOException or UnauthorizedAccessException) { return false; }
    }
    /// <summary>Installateurs déjà téléchargés, du plus récent au plus ancien.</summary>
    public IReadOnlyList<(Version Version, string Path)> Kept() => !Directory.Exists(dir) ? Array.Empty<(Version, string)>() : Directory.EnumerateFiles(dir, "Omegia-Setup-*.exe").Select(f => (V: System.Version.TryParse(Path.GetFileNameWithoutExtension(f)["Omegia-Setup-".Length..], out var v) ? v : null, F: f)).Where(x => x.V != null).OrderByDescending(x => x.V).Select(x => (x.V!, x.F)).ToList();
    public static bool Newer(Version a, Version b) => (a.Major, a.Minor, Math.Max(0, a.Build)).CompareTo((b.Major, b.Minor, Math.Max(0, b.Build))) > 0;
}
