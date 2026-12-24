// Mises à jour signées (F-188).
using System.Net;
using System.Security.Cryptography;
using Loriot.App.Core;
using Xunit;

namespace Loriot.App.Tests;

public class UpdatesTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "maj" + Guid.NewGuid().ToString("N")); private readonly ECDsa _ec = ECDsa.Create(ECCurve.NamedCurves.nistP256); private readonly byte[] _exe = Enumerable.Range(0, 300_000).Select(i => (byte)i).ToArray();
    public void Dispose() { _ec.Dispose(); if (Directory.Exists(_dir)) Directory.Delete(_dir, true); GC.SuppressFinalize(this); }
    private sealed class Fake(Func<string, (HttpStatusCode, byte[])> f) : HttpMessageHandler { protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct) { var (c, b) = f(q.RequestUri!.ToString()); return Task.FromResult(new HttpResponseMessage(c) { Content = new ByteArrayContent(b) }); } }
    private Updates Make(string v, byte[]? sent = null, string host = "github.com", bool sig = true)
    {
        var s = _ec.SignData(_exe, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence); var n = $"Omegia-Setup-{v}.exe"; string A(string x) => $"{{\"name\":\"{x}\",\"browser_download_url\":\"https://{host}/x/{x}\"}}";
        return new Updates(_dir, new Fake(u => u.Contains("api.github.com") ? (HttpStatusCode.OK, System.Text.Encoding.UTF8.GetBytes($"{{\"tag_name\":\"v{v}\",\"body\":\"Nouveau\",\"assets\":[{A(n)}{(sig ? "," + A(n + ".sig") : "")}]}}")) : u.EndsWith(".sig") ? (HttpStatusCode.OK, s) : (HttpStatusCode.OK, sent ?? _exe)), System.Convert.ToBase64String(_ec.ExportSubjectPublicKeyInfo()));
    }
    [Fact]
    public async Task F188_paquet_signe_telecharge_verifie_et_garde() { var u = Make("1.2.0"); var r = await u.LatestAsync(); Assert.Equal(new Version(1, 2, 0), r!.Version); var p = await u.DownloadAsync(r); Assert.True(u.Verify(p)); Assert.Equal(new Version(1, 2, 0), Assert.Single(u.Kept()).Version); }
    [Fact]
    public async Task F188_paquet_altere_refuse_et_efface() { var bad = (byte[])_exe.Clone(); bad[5]++; var u = Make("1.2.0", bad); var r = await u.LatestAsync(); Assert.Equal("update.refused", (await Assert.ThrowsAsync<UpdateException>(() => u.DownloadAsync(r!))).Key); Assert.Empty(u.Kept()); }
    [Fact]
    public async Task F188_sans_signature_ou_autre_site_rien_n_est_propose() { Assert.Null(await Make("1.2.0", sig: false).LatestAsync()); Assert.Null(await Make("1.2.0", host: "exemple.test").LatestAsync()); }
    [Fact]
    public async Task F188_deux_installateurs_gardes() { foreach (var v in new[] { "1.1.0", "1.2.0", "1.10.0" }) { var u = Make(v); await u.DownloadAsync((await u.LatestAsync())!); } Assert.Equal(new[] { "1.10.0", "1.2.0" }, Make("1.0.0").Kept().Select(x => x.Version.ToString())); }
    [Fact]
    public void F188_versions_comparees() { Assert.True(Updates.Newer(new(1, 10, 0), new(1, 9, 9))); Assert.False(Updates.Newer(new(1, 1, 0), new(1, 1, 0, 0))); }
    [Fact]
    public void F188_cle_publique_lisible() { Directory.CreateDirectory(_dir); var f = Path.Combine(_dir, "a.exe"); File.WriteAllBytes(f, _exe); File.WriteAllBytes(f + ".sig", new byte[] { 1, 2, 3 }); Assert.False(new Updates(_dir).Verify(f)); }
}
