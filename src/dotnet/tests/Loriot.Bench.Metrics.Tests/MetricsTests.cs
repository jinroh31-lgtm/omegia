using Loriot.Bench.Metrics;
using Xunit;

namespace Loriot.Bench.Metrics.Tests;

public class MetricsTests
{
    static Frame Square(int w, int h, int x0, int y0, int s, (byte, byte, byte) c, (byte, byte, byte) bg)
    {
        var f = new Frame(w, h);
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { var k = x >= x0 && x < x0 + s && y >= y0 && y < y0 + s ? c : bg; f.Set(x, y, k.Item1, k.Item2, k.Item3); }
        return f;
    }
    [Fact]
    public void SSIM_identique_vaut_1_et_baisse_avec_un_decalage()
    {
        var a = Square(192, 108, 40, 30, 30, (200, 30, 30), (240, 240, 240));
        Assert.Equal(1.0, Ssim.Bench(a, a), 6);
        var b = Square(192, 108, 46, 30, 30, (200, 30, 30), (240, 240, 240));
        var v = Ssim.Bench(a, b); Assert.InRange(v, 0.3, 0.99);
        Assert.True(Ssim.Bench(a, b, (40, 30, 36, 30)) < v, "la zone d'intérêt est plus sensible");
    }
    [Fact]
    public void DeltaE2000_valeurs_de_reference_Sharma()
    {
        // paire n° 1 de Sharma, Wu, Dalal (2005) : ΔE00 = 2,0425
        Assert.Equal(2.0425, Color.DeltaE2000((50, 2.6772, -79.7751), (50, 0, -82.7485)), 4);
        // paire n° 17 : ΔE00 = 27,1492
        Assert.Equal(27.1492, Color.DeltaE2000((50, 2.5, 0), (73, 25, -18)), 4);
        Assert.Equal(0, Color.DeltaE2000(Color.Lab(10, 20, 30), Color.Lab(10, 20, 30)), 9);
    }
    [Fact]
    public void Repere_centroide_sous_pixel_echelle_rotation_et_erreurs()
    {
        var f = Square(100, 100, 10, 20, 4, (255, 0, 255), (255, 255, 255));
        var c = Markers.Centroid(f, (255, 0, 255))!.Value; Assert.Equal(11.5, c.x, 6); Assert.Equal(21.5, c.y, 6);
        var (s, r) = Markers.ScaleRotation((0, 0), (10, 0), (0, 0), (0, 20)); Assert.Equal(2, s, 6); Assert.Equal(90, r, 6);
        var e = Markers.PositionErrors(new[] { (0.0, 0.0), (1.0, 1.0) }, new[] { (0.0, 1.0), (1.0, 1.0) }); Assert.Equal(1, e.max, 6);
    }
    [Fact]
    public void Instants_opacite_surface_revelee()
    {
        var bg = (240, 240, 240); var frames = new List<Frame>();
        for (int i = 0; i < 10; i++) frames.Add(Square(20, 20, 0, 0, i < 3 ? 0 : i > 6 ? 10 : (i - 2) * 2, (0, 0, 0), ((byte)240, (byte)240, (byte)240)));
        Assert.Equal((3, 7), Timing.ChangeSpan(frames)!.Value);
        Assert.True(Timing.WithinOneFrame(3, 4)); Assert.False(Timing.WithinOneFrame(3, 5));
        Assert.Equal(0.5, Opacity.Estimate((120, 120, 120), (240, 240, 240), (0, 0, 0)), 2);
        Assert.Equal(0.25, RandomEffects.RevealedFraction(frames[9], (240, 240, 240), (0, 0, 20, 20)), 6);
        _ = bg;
    }
    [Fact]
    public void F034_non_mesure_jamais_conforme_et_baisse_de_taux_detectee()
    {
        var t = new Thresholds();
        Assert.False(Verdict.Ssim("C01-001", "C01", null, t).Pass);
        var ok = Verdict.Ssim("C01-002", "C01", new[] { 0.99, 0.985, 0.97 }, t); Assert.True(ok.Pass);
        var bad = Verdict.Ssim("C01-003", "C01", new[] { 0.99, 0.94 }, t); Assert.False(bad.Pass);
        var (rates, reg) = Verdict.Rates(new[] { ok, bad }, new Dictionary<string, double> { ["C01"] = 1.0, ["C05"] = 0.5 });
        Assert.Equal(0.5, rates["C01"]); Assert.Equal(new[] { "C01", "C05" }, reg);
    }
}
