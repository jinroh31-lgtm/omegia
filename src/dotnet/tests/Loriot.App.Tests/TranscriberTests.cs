using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Loriot.App;
using Xunit;
using Xunit.Abstractions;

namespace Loriot.App.Tests;

/// <summary>Transcription locale (F-169). Les essais avec un vrai modèle demandent LORIOT_VOIX (dossier contenant « modeles-voix »).</summary>
public class TranscriberTests(ITestOutputHelper o) : IDisposable
{
    private const string Text = "Bienvenue dans ce cours sur le jardin. Le compostage transforme les déchets de cuisine en terreau. Il faut mélanger des matières vertes et des matières brunes. Le tas doit rester humide comme une éponge essorée. Brassez le compost toutes les deux semaines pour laisser entrer l'air. Après six mois, le terreau est prêt. Vous pouvez alors l'utiliser au pied des arbres fruitiers.";
    private readonly string _dir = Directory.CreateTempSubdirectory("voix").FullName; public void Dispose() => Directory.Delete(_dir, true);
    private sealed class Fake(Func<HttpRequestMessage, HttpResponseMessage> f) : HttpMessageHandler { public int N; protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken c) { N++; return Task.FromResult(f(q)); } }
    private static SpeechModel Of(byte[] b, string? sha = null) => new("base", "essai.bin", b.Length, sha ?? System.Convert.ToHexString(SHA256.HashData(b)), 0.1);

    [Fact(DisplayName = "F-169_1 téléchargement : fichier vérifié, une seule fois ; empreinte fausse, fichier tronqué ou panne : rien n'est gardé")]
    public async Task Download()
    {
        var b = RandomNumberGenerator.GetBytes(3_000_000); var net = new Fake(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(b) }); var t = new Transcriber(_dir, net); var m = Of(b); long seen = 0; Assert.False(t.Has(m));
        await t.Download(m, n => seen = n, default); Assert.True(t.Has(m)); Assert.Equal(b.Length, seen); await t.Download(m, null, default); Assert.Equal(1, net.N); File.Delete(t.PathOf(m));
        await Assert.ThrowsAsync<InvalidDataException>(() => t.Download(Of(b, new string('0', 64)), null, default)); await Assert.ThrowsAsync<InvalidDataException>(() => t.Download(m with { Size = b.Length + 5 }, null, default)); await Assert.ThrowsAsync<InvalidDataException>(() => t.Download(m with { Size = 1000 }, null, default));
        await Assert.ThrowsAsync<HttpRequestException>(() => new Transcriber(_dir, new Fake(_ => new(HttpStatusCode.NotFound))).Download(m, null, default)); await Assert.ThrowsAnyAsync<OperationCanceledException>(() => t.Download(m, null, new CancellationToken(true)));
        Assert.Empty(Directory.GetFiles(Path.Combine(_dir, "modeles-voix"))); Assert.All(Transcriber.Models, x => Assert.Matches("^[0-9a-f]{64}$", x.Sha256)); Assert.True(t.Expected(m, 60) > 0);
    }

    public sealed class VoixFact : FactAttribute { public VoixFact() { if (Environment.GetEnvironmentVariable("LORIOT_VOIX") is not { Length: > 0 }) Skip = "modèle de transcription absent (LORIOT_VOIX)"; } }

    [VoixFact(DisplayName = "F-169_2 voix française de référence : au plus 10 % de mots faux, instants croissants ; son bruité, son long, silence : rien d'inventé")]
    public async Task Real()
    {
        var t = new Transcriber(Environment.GetEnvironmentVariable("LORIOT_VOIX")!); var b = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Data", "voix-reference.wav")); var x = Transcriber.Pcm(b[44..]);
        Assert.Contains(Transcriber.Models, t.Has); foreach (var m in Transcriber.Models.Where(t.Has))
        {
            var steps = new List<int>(); var l = await t.Run(m, x, "fr", steps.Add, default); var said = string.Join(" ", l.Select(w => w.Text)); var e = Errors(Text, said); o.WriteLine($"{m.Id} : {e:P1} — {said}"); Assert.True(e <= 0.10, $"{m.Id} {e:P1}");
            Assert.NotEmpty(steps); for (var i = 1; i < l.Count; i++) Assert.True(l[i].Start >= l[i - 1].Start, l[i].Text); if (m.Id == "small") File.WriteAllText(Path.Combine(Path.GetTempPath(), "mots.json"), JsonSerializer.Serialize(l.Select(w => new { t = w.Text, s = w.Start, e = w.End })));
            Assert.Empty(await t.Run(m, new float[16000 * 6], "fr", null, default)); if (m.Id == "base") { var auto = await t.Run(m, x, "auto", null, default); Assert.True(Errors(Text, string.Join(" ", auto.Select(w => w.Text))) <= 0.10); }
            if (m.Id == "base")
            {
                var rnd = new Random(7); var noisy = x.Select(v => v * 0.6f + (float)(rnd.NextDouble() - 0.5) * 0.03f).ToArray(); var e2 = Errors(Text, string.Join(" ", (await t.Run(m, noisy, "fr", null, default)).Select(w => w.Text))); o.WriteLine($"bruité : {e2:P1}"); Assert.True(e2 <= 0.15, $"bruité {e2:P1}");
                var three = await t.Run(m, x.Concat(x).Concat(x).ToArray(), "fr", null, default); var e3 = Errors($"{Text} {Text} {Text}", string.Join(" ", three.Select(w => w.Text))); o.WriteLine($"long : {e3:P1}"); Assert.True(e3 <= 0.12, $"long {e3:P1}"); Assert.InRange(three[^1].End, 74000, 79000);
            }
            using var c = new CancellationTokenSource(300); await Assert.ThrowsAnyAsync<OperationCanceledException>(() => t.Run(m, x, "fr", null, c.Token));
        }
    }
    private static double Errors(string a, string b)
    {
        static string[] W(string s) => new string(s.ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : ' ').ToArray()).Split(' ', StringSplitOptions.RemoveEmptyEntries); var x = W(a); var y = W(b); var p = Enumerable.Range(0, y.Length + 1).ToArray();
        foreach (var w in x) { var q = new int[p.Length]; q[0] = p[0] + 1; for (var j = 0; j < y.Length; j++) q[j + 1] = Math.Min(Math.Min(p[j + 1] + 1, q[j] + 1), p[j] + (w == y[j] ? 0 : 1)); p = q; } return p[^1] / (double)x.Length;
    }
}
