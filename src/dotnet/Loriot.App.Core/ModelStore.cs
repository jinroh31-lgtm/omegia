using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;

namespace Loriot.App;

/// <summary>Fichier d'un modèle : adresse et empreinte fixées dans l'application ; un fichier différent est refusé.</summary>
public sealed record ModelFile(string Url, string Name, long Size, string Sha256);

/// <summary>Téléchargement de gros modèles, demandé par un clic. Interrompu, il reprend où il s'était arrêté ; l'empreinte est vérifiée à la fin.</summary>
public sealed class ModelStore(string dir, HttpMessageHandler? handler = null)
{
    public string PathOf(ModelFile f) => Path.Combine(dir, f.Name);
    public bool Has(ModelFile f) => new FileInfo(PathOf(f)) is { Exists: true } i && i.Length == f.Size;
    /// <summary>Octets déjà là, téléchargement interrompu compris.</summary>
    public long Got(IEnumerable<ModelFile> l) => l.Sum(f => Has(f) ? f.Size : new FileInfo(PathOf(f) + ".part") is { Exists: true } i ? Math.Min(i.Length, f.Size) : 0);

    public async Task Get(IReadOnlyList<ModelFile> files, Action<long>? progress, CancellationToken ct)
    {
        Directory.CreateDirectory(dir); var need = files.Sum(f => f.Size) - Got(files); if (need > 0 && new DriveInfo(Path.GetPathRoot(Path.GetFullPath(dir))!).AvailableFreeSpace < need + 500_000_000) throw new IOException("disque");
        using var http = new HttpClient(handler ?? new SocketsHttpHandler { UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(20) }, handler == null) { Timeout = Timeout.InfiniteTimeSpan }; long before = 0;
        foreach (var f in files) { if (!Has(f)) { var b = before; await One(http, f, n => progress?.Invoke(b + n), ct).ConfigureAwait(false); } before += f.Size; progress?.Invoke(before); }
    }
    private async Task One(HttpClient http, ModelFile f, Action<long> progress, CancellationToken ct)
    {
        var part = PathOf(f) + ".part"; using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256); var b = new byte[1 << 18]; long n = 0, said = 0; int k;
        if (new FileInfo(part) is { Exists: true } old) { if (old.Length > f.Size) File.Delete(part); else await using (var r0 = File.OpenRead(part)) while ((k = await r0.ReadAsync(b, ct).ConfigureAwait(false)) > 0) { hash.AppendData(b, 0, k); n += k; } }
        if (n < f.Size)
        {
            using var q = new HttpRequestMessage(HttpMethod.Get, f.Url); if (n > 0) q.Headers.Range = new RangeHeaderValue(n, null); using var r = await http.SendAsync(q, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false); r.EnsureSuccessStatusCode();
            if (n > 0 && (r.StatusCode != HttpStatusCode.PartialContent || r.Content.Headers.ContentRange?.From != n)) { hash.GetHashAndReset(); n = 0; }   // le serveur renvoie tout : on recommence
            await using var from = await r.Content.ReadAsStreamAsync(ct).ConfigureAwait(false); await using var to = new FileStream(part, n > 0 ? FileMode.Append : FileMode.Create, FileAccess.Write);
            while ((k = await from.ReadAsync(b, ct).AsTask().WaitAsync(TimeSpan.FromSeconds(60), ct).ConfigureAwait(false)) > 0) { await to.WriteAsync(b.AsMemory(0, k), ct).ConfigureAwait(false); hash.AppendData(b, 0, k); n += k; if (n > f.Size) break; if (n - said > 5_000_000) { said = n; progress(n); } }
            if (n < f.Size) throw new HttpRequestException("téléchargement interrompu");   // la partie reçue est gardée pour la reprise
        }
        if (n != f.Size || !System.Convert.ToHexString(hash.GetHashAndReset()).Equals(f.Sha256, StringComparison.OrdinalIgnoreCase)) { File.Delete(part); throw new InvalidDataException("empreinte"); } File.Move(part, PathOf(f), true);
    }
    public void Remove(IEnumerable<ModelFile> l) { foreach (var f in l) foreach (var p in new[] { PathOf(f), PathOf(f) + ".part" }) if (File.Exists(p)) File.Delete(p); }
}
