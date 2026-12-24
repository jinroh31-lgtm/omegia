using Loriot.App;
using Loriot.Convert.Fallback;
using Loriot.HostBridge;
using Xunit;

namespace Loriot.App.Tests;

public class FallbackRouterTests
{
    private sealed class Export : IHostExport
    {
        public int Active, MaxActive; public readonly List<VideoRequest> Asked = new(); public Action? During;
        public Task<WriteResult> ExportSlideAsync(long s, string p, int w, CancellationToken ct = default) => throw new NotSupportedException();
        public Task<WriteResult> ExportShapeAsync(long s, int i, string p, bool v, CancellationToken ct = default) => throw new NotSupportedException();
        public Task<WriteResult> SaveCopyAsAsync(string p, CancellationToken ct = default) => throw new NotSupportedException();
        public async Task<WriteResult> CreateVideoAsync(VideoRequest r, CancellationToken ct = default)
        {
            MaxActive = Math.Max(MaxActive, Interlocked.Increment(ref Active)); Asked.Add(r); During?.Invoke();
            await Task.Delay(5, ct); File.WriteAllText(r.Mp4Path, r.BackgroundRgb == 0 ? "noir" : "blanc"); Interlocked.Decrement(ref Active);
            return new WriteResult(WriteStatus.Written);
        }
    }
    private sealed class Decoder : IVideoFrameDecoder
    {
        // carré rouge opaque 2×2 sur fond noir ou blanc
        public IReadOnlyList<Rgba> Decode(string mp4, int max)
        {
            var bg = File.ReadAllText(mp4) == "noir" ? (byte)0 : (byte)255; var f = new Rgba(6, 4);
            for (var y = 0; y < 4; y++) for (var x = 0; x < 6; x++) { var i = f.I(x, y); var on = x is 2 or 3 && y is 1 or 2 && x is 2 or 3; f.Px[i] = on ? (byte)255 : bg; f.Px[i + 1] = f.Px[i + 2] = on ? (byte)0 : bg; f.Px[i + 3] = 255; }
            return new[] { f, f };
        }
    }
    private static FallbackRequest R(string k) => new(k, "s256", "s256/e1", "s256/o3", 0, 500, 30);
    private static (string dir, string src) Tmp() { var d = Path.Combine(Path.GetTempPath(), "eaps-fb-" + Guid.NewGuid().ToString("N")[..6]); Directory.CreateDirectory(d); var s = Path.Combine(d, "src.pptx"); File.WriteAllText(s, "x"); return (d, s); }

    [Fact]
    public async Task F033_un_rendu_a_la_fois_double_fond_planche_en_cache_et_annulation()
    {
        var (dir, src) = Tmp(); var ex = new Export(); var cache = Path.Combine(dir, "cache");
        var q = new FallbackQueue(ex, new Decoder(), cache);
        q.Enqueue(new[] { R("k1"), R("k2"), R("k1") });
        Assert.Equal(2, q.Jobs.Count);
        q.Remove("k2");
        await Task.WhenAll(q.RunAsync(src), q.RunAsync(src));
        Assert.Equal(1, ex.MaxActive);
        Assert.Equal(new int?[] { 0, 0xFFFFFF }, ex.Asked.Select(a => a.BackgroundRgb));
        Assert.True(File.Exists(q.SheetPath("k1"))); Assert.False(File.Exists(q.SheetPath("k2")));
        Assert.Empty(Directory.GetFiles(cache, "*.pptx")); // copies jetables supprimées
        q.Enqueue(new[] { R("k1") }); Assert.Equal(2, q.Jobs.Count); // déjà en cache
        // retrait pendant le rendu : résultat ignoré
        ex.During = () => q.Remove("k3"); q.Enqueue(new[] { R("k3") }); await q.RunAsync(src);
        Assert.False(File.Exists(q.SheetPath("k3")));
        Assert.False(new FallbackQueue(ex, null, cache).Available);
        Directory.Delete(dir, true);
    }

    [Fact]
    public void F193_origine_locale_unique_tout_le_reste_refuse()
    {
        var (dir, _) = Tmp(); File.WriteAllText(Path.Combine(dir, "index.html"), "0123456789");
        var r = new LocalRouter(); r.Map("module", dir);
        var ok = r.Handle(LocalRouter.Origin + "/module/index.html");
        Assert.Equal(200, ok.Status); Assert.Contains("Content-Security-Policy", ok.Headers);
        var part = r.Handle(LocalRouter.Origin + "/module/index.html", "bytes=2-4");
        Assert.Equal(206, part.Status); Assert.Equal("234", System.Text.Encoding.UTF8.GetString(part.Body));
        var big = new byte[LocalRouter.MaxPart + 10]; big[^1] = 7; File.WriteAllBytes(Path.Combine(dir, "g.mp4"), big); var open = r.Handle(LocalRouter.Origin + "/module/g.mp4", "bytes=0-"); Assert.Equal(LocalRouter.MaxPart, open.Body.Length); Assert.Contains($"bytes 0-{LocalRouter.MaxPart - 1}/{big.Length}", open.Headers); var tail = r.Handle(LocalRouter.Origin + "/module/g.mp4", $"bytes={LocalRouter.MaxPart}-"); Assert.Equal(10, tail.Body.Length); Assert.Equal(7, tail.Body[^1]); Assert.Equal(416, r.Handle(LocalRouter.Origin + "/module/g.mp4", $"bytes={big.Length}-").Status);
        foreach (var bad in new[] { "https://exemple.org/module/index.html", "http://eapsilon.example/module/index.html", "file:///etc/passwd" }) Assert.Equal(403, r.Handle(bad).Status);
        Assert.NotEqual(200, r.Handle(LocalRouter.Origin + "/module/%2e%2e/%2e%2e/etc/passwd").Status);
        Assert.NotEqual(200, r.Handle(LocalRouter.Origin + "/module/..%5csecret").Status);
        Assert.Equal(404, r.Handle(LocalRouter.Origin + "/autre/index.html").Status);
        Directory.Delete(dir, true);
    }
}

public class CloudPathTests
{
    [Fact]
    public void F204_presentation_ouverte_depuis_OneDrive_ramenee_au_chemin_local()
    {
        var m = new[] { ("https://d.docs.live.net/abc123", "/od") };
        var real = Path.Combine("/od", "Documents", "Hygiène des mains.pptx");
        Assert.Equal(real, CloudPath.Resolve("https://d.docs.live.net/abc123/Documents/Hygi%C3%A8ne%20des%20mains.pptx", m, p => p == real));
        Assert.Null(CloudPath.Resolve("https://autre.example/x.pptx", m, _ => true));
        Assert.Null(CloudPath.Resolve("Présentation1", m, _ => true)); // jamais enregistrée
        Assert.Equal(@"C:\a\b.pptx", CloudPath.Resolve(@"C:\a\b.pptx", m, _ => false));
    }
}
