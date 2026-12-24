using System.Net.Http;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.App.Ai;
using Xunit;

namespace Loriot.App.Tests;

public class ImageTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("img").FullName; public void Dispose() => Directory.Delete(_dir, true);
    private sealed class Net(Func<HttpRequestMessage, string, HttpResponseMessage> f) : HttpMessageHandler { public List<(string Url, string Body, string? Auth, string? Range)> Seen = new(); protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken c) { var b = q.Content == null ? "" : await q.Content.ReadAsStringAsync(c); Seen.Add((q.RequestUri!.ToString(), b, q.Headers.TryGetValues("Authorization", out var a) ? a.First() : null, q.Headers.Range?.ToString())); return f(q, b); } }
    private static HttpResponseMessage Json(string j, int code = 200) => new((HttpStatusCode)code) { Content = new StringContent(j, Encoding.UTF8, "application/json") };
    private static ImageSettings S(string url = "https://images.exemple.com/v1") => ImageSettings.From(new JsonObject { ["mode"] = "service", ["url"] = url, ["model"] = "peintre" });

    [Fact(DisplayName = "F-163_1 gros modèle : téléchargement coupé puis repris, empreinte vérifiée, fichier différent supprimé")]
    public async Task Store()
    {
        var b = RandomNumberGenerator.GetBytes(2_000_000); var cut = true; var f = new ModelFile("https://h/x", "x.gguf", b.Length, System.Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant());
        var net = new Net((q, _) => { if (cut) return new(HttpStatusCode.OK) { Content = new ByteArrayContent(b[..700_000]) }; var from = (int)(q.Headers.Range?.Ranges.First().From ?? 0); var r = new HttpResponseMessage(from > 0 ? HttpStatusCode.PartialContent : HttpStatusCode.OK) { Content = new ByteArrayContent(b[from..]) }; if (from > 0) r.Content.Headers.ContentRange = new ContentRangeHeaderValue(from, b.Length - 1, b.Length); return r; });
        var s = new ModelStore(_dir, net); await Assert.ThrowsAsync<HttpRequestException>(() => s.Get(new[] { f }, null, default)); Assert.False(s.Has(f)); Assert.Equal(700_000, s.Got(new[] { f })); cut = false; long seen = 0; await s.Get(new[] { f }, n => seen = n, default); Assert.True(s.Has(f)); Assert.Equal("bytes=700000-", net.Seen[1].Range); Assert.Equal(b, File.ReadAllBytes(s.PathOf(f))); Assert.Equal(b.Length, seen); await s.Get(new[] { f }, null, default); Assert.Equal(2, net.Seen.Count);
        s.Remove(new[] { f }); Assert.Equal(0, s.Got(new[] { f })); await Assert.ThrowsAsync<InvalidDataException>(() => s.Get(new[] { f with { Sha256 = new string('0', 64) } }, null, default)); Assert.Empty(Directory.GetFiles(_dir)); Assert.All(Painter.Files, x => { Assert.Matches("^[0-9a-f]{64}$", x.Sha256); Assert.StartsWith("https://", x.Url); });
        // serveur qui ignore la reprise : on repart de zéro, sans mélange
        File.WriteAllBytes(s.PathOf(f) + ".part", b[..1000]); await new ModelStore(_dir, new Net((_, _) => new(HttpStatusCode.OK) { Content = new ByteArrayContent(b) })).Get(new[] { f }, null, default); Assert.True(s.Has(f));
    }

    [Fact(DisplayName = "F-163_2 service d'images : seule la description part, provenance inscrite dans le fichier, refus expliqués")]
    public async Task Service()
    {
        var png = Painter.Png(20, 10, new byte[600]); Assert.Equal((20, 10), ImageClient.SizeOf(png)); Assert.Contains("trainedAlgorithmicMedia", Encoding.UTF8.GetString(png)); Assert.Equal(png.Length, Painter.Marked(png).Length); var b64 = System.Convert.ToBase64String(png);
        var net = new Net((_, _) => Json($$"""{"data":[{"b64_json":"{{b64}}"}]}""")); var got = await new ImageClient(S(), "clé", null, net).Make("un jardin", "wide", true, default); Assert.Equal(png, got); var q = JsonNode.Parse(net.Seen[0].Body)!; Assert.Equal(("https://images.exemple.com/v1/images/generations", "Bearer clé"), (net.Seen[0].Url, net.Seen[0].Auth)); Assert.Equal(("un jardin", "1536x1024", "transparent", "peintre"), ((string)q["prompt"]!, (string)q["size"]!, (string)q["background"]!, (string)q["model"]!));
        net = new Net((r, _) => r.Method == HttpMethod.Post ? Json("""{"data":[{"url":"https://cdn.exemple.org/a.png"}]}""") : new(HttpStatusCode.OK) { Content = new ByteArrayContent(png) }); await new ImageClient(S(), "clé", null, net).Make("x", "square", false, default); Assert.Null(net.Seen[1].Auth); Assert.Null(JsonNode.Parse(net.Seen[0].Body)!["background"]);
        async Task<string> Bad(string body, int code) => (await Assert.ThrowsAsync<AiException>(() => new ImageClient(S(), "k", null, new Net((_, _) => Json(body, code))).Make("x", "wide", false, default))).Code;
        Assert.Equal("imageRefused", await Bad("""{"error":{"message":"rejected by safety system","code":"moderation_blocked"}}""", 400)); Assert.Equal("refused", await Bad("""{"error":{"message":"bad size"}}""", 400)); Assert.Equal("denied", await Bad("{}", 401)); Assert.Equal("answer", await Bad("""{"data":[{"b64_json":"AAAA"}]}""", 200)); Assert.Equal("answer", await Bad("""{"data":[{"url":"http://ailleurs.org/a.png"}]}""", 200)); Assert.Equal("redirect", await Bad("", 302));
        Assert.Equal("https", S("http://images.exemple.com/v1").Problem()); Assert.Null(S("http://192.168.1.5:8080/v1").Problem()); Assert.Equal("url", S("ftp://x").Problem()); var a = AiSettings.From(new AiSettings { Mode = AiMode.Local, Url = "http://127.0.0.1:1/v1", Images = S() }.ToJson()); Assert.Equal(("service", "peintre"), (a.Images.Mode, a.Images.Model)); Assert.Equal("none", AiSettings.From(new()).Images.Mode);
    }

    [Fact(DisplayName = "F-163_3 calcul local dans un processus à part : avancement, panne expliquée, arrêt immédiat")]
    public async Task Process_()
    {
        if (OperatingSystem.IsWindows()) return; var outp = Path.Combine(_dir, "o.png"); ProcessStartInfo Sh(string s) { var i = new ProcessStartInfo("/bin/sh"); i.ArgumentList.Add("-c"); i.ArgumentList.Add(s); return i; } var j = new PaintJob("été « à » \"x\"\nligne 2", 1024, 576, 7, outp); var steps = new List<int>();
        await Painter.Run(Sh($"read -r l; printf '%s' \"$l\" > {outp}; echo bruit; echo '{{\"step\":0}}'; echo '{{\"step\":3}}'; echo '{{\"done\":true}}'"), j, steps.Add, default); Assert.Equal(new[] { 0, 3 }, steps); Assert.Equal(j, PaintJob.From((JsonObject)JsonNode.Parse(File.ReadAllText(outp))!));
        var e = await Assert.ThrowsAsync<AiException>(() => Painter.Run(Sh("read -r l; echo '{\"error\":\"engine\",\"detail\":\"mémoire insuffisante\"}'; exit 3"), j, null, default)); Assert.Equal(("paint", "mémoire insuffisante"), (e.Code, e.Detail)); Assert.Equal("code 139", (await Assert.ThrowsAsync<AiException>(() => Painter.Run(Sh("exit 139"), j, null, default))).Detail);
        using var c = new CancellationTokenSource(300); var t = Stopwatch.StartNew(); await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Painter.Run(Sh("read -r l; sleep 30"), j, null, c.Token)); Assert.True(t.Elapsed.TotalSeconds < 10);
        Assert.StartsWith("un chat\nStyle : ", Painter.Full(" un chat ", "flat")); Assert.Equal("un chat", Painter.Full("un chat", "none")); Assert.All(Painter.Shapes.Values, x => Assert.True(x.W % 16 == 0 && x.H % 16 == 0));
    }

    private sealed class Say(params string[] a) : IAiEngine { private int _n; public int Chunk => 6000; public Task<string> Ask(string t, string s, string u, CancellationToken c) => Task.FromResult(a[Math.Min(_n++, a.Length - 1)]); public Task<string> Look(string t, string s, string u, byte[] j, CancellationToken c) => throw new InvalidOperationException(); }
    private sealed class Wire(Action<HttpRequestMessage, string> seen, bool down = false) : HttpMessageHandler { protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken c) { seen(r, r.Content == null ? "" : await r.Content.ReadAsStringAsync(c)); if (down) throw new HttpRequestException("coupé"); return new(System.Net.HttpStatusCode.NotFound); } }

    [Fact(DisplayName = "F-163_5 description mise en anglais par un modèle de cet ordinateur seulement, et mémoire graphique rendue ensuite")]
    public async Task Depict_()
    {
        Assert.Equal("A baker takes bread out of an oven.", await AiTasks.Depict(new Say("{\"prompt\":\" A baker takes\\nbread out of an oven. \"}"), "Un boulanger sort du pain du four", default));
        await Assert.ThrowsAsync<AiException>(() => AiTasks.Depict(new Say("{\"prompt\":\"\"}"), "Un chat", default)); await Assert.ThrowsAsync<AiException>(() => AiTasks.Depict(new Say("{\"prompt\":\"" + new string('x', 900) + "\"}"), "Un chat", default));
        AiSettings A(AiMode m, string u) => new() { Mode = m, Url = u, Model = "m" }; var here = A(AiMode.Local, "http://127.0.0.1:11434/v1");
        Assert.True(here.OnThisComputer); Assert.True(A(AiMode.Local, "http://localhost:1234/v1").OnThisComputer); Assert.False(A(AiMode.Local, "http://192.168.1.5:11434/v1").OnThisComputer); Assert.False(A(AiMode.Service, "https://api.exemple.fr/v1").OnThisComputer); Assert.False(new AiSettings().OnThisComputer);
        var l = new List<string>(); using (var c = new AiClient(here, null, null, new Wire((r, b) => l.Add(r.RequestUri + " " + b)))) await c.Unload(default); Assert.Equal("http://127.0.0.1:11434/api/generate {\"model\":\"m\",\"keep_alive\":0}", Assert.Single(l));
        using (var c = new AiClient(here, null, null, new Wire((_, _) => { }, true))) await c.Unload(default); l.Clear(); using (var c = new AiClient(A(AiMode.Local, "http://192.168.1.5:11434/v1"), null, null, new Wire((r, b) => l.Add(b)))) await c.Unload(default); Assert.Empty(l);
    }
}
