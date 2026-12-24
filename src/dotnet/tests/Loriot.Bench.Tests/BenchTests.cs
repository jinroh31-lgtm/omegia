// F-034 : chaîne de mesure du banc sur des images synthétiques (oracle segmenté par code de cas), rejouable en nuage.
// Les étapes COM (corpus, oracle) sont des tests « poste » : voir blanche/tests/a-executer-sur-le-poste.md.
using Loriot.Bench.Metrics;
using Loriot.Convert.Fallback;
using Xunit;

namespace Loriot.Bench.Tests;

public class BenchTests
{
    const int W = 480, H = 270; // ¼ de 1080p : le code est lu à l'échelle
    static Frame Img(int code, int squareX)
    {
        var f = new Frame(W, H);
        for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) f.Set(x, y, 240, 240, 240);
        for (int y = 60; y < 120; y++) for (int x = squareX; x < squareX + 60 && x < W; x++) f.Set(x, y, 46, 111, 216);
        double k = W / 1920.0;
        for (int b = 0; b < 10; b++) { int cx = (int)((24 + 20 * b) * k), cy = (int)(1048 * k); byte v = ((code >> b) & 1) == 1 ? (byte)0 : (byte)255; for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) f.Set(Math.Clamp(cx + dx, 0, W - 1), Math.Clamp(cy + dy, 0, H - 1), v, v, v); }
        return f;
    }
    static void Save(Frame f, string path) { var rgba = new Rgba(f.W, f.H); for (int i = 0, j = 0; j < f.Rgb.Length; i += 4, j += 3) { rgba.Px[i] = f.Rgb[j]; rgba.Px[i + 1] = f.Rgb[j + 1]; rgba.Px[i + 2] = f.Rgb[j + 2]; rgba.Px[i + 3] = 255; } File.WriteAllBytes(path, Png.Encode(rgba)); }

    static string Setup(bool shiftCandidate, bool dropOracleCase2)
    {
        var root = Path.Combine(Path.GetTempPath(), "bench-test-" + Guid.NewGuid().ToString("N")); var o = Path.Combine(root, "oracle"); Directory.CreateDirectory(o);
        int k = 0;
        foreach (var code in new[] { 1, 2 })
        {
            if (code == 2 && dropOracleCase2) continue;
            var c = Path.Combine(root, "cand", $"C01-00{code}"); Directory.CreateDirectory(c);
            for (int i = 0; i < 6; i++)
            {
                int x = 100 + i * 10; Save(Img(code, x), Path.Combine(o, $"{k++:00000}.png"));
                Save(Img(code, shiftCandidate && code == 1 ? x + 25 : x), Path.Combine(c, $"{i:00000}.png"));
            }
        }
        File.WriteAllText(Path.Combine(root, "manifest.json"), "[{\"case\":\"C01-001\",\"family\":\"C01\"},{\"case\":\"C01-002\",\"family\":\"C01\"}]");
        return root;
    }

    [Fact]
    public void Code_de_cas_lu_sur_une_image_reduite()
    {
        Assert.Equal(5, Loriot.Bench.Measure.ReadCaseCode(Img(5, 100)));
        Assert.Equal(1, Loriot.Bench.Measure.ReadCaseCode(PngDecoder.Decode(Png.Encode(ToRgba(Img(1, 0))))));
    }
    static Rgba ToRgba(Frame f) { var r = new Rgba(f.W, f.H); for (int i = 0, j = 0; j < f.Rgb.Length; i += 4, j += 3) { r.Px[i] = f.Rgb[j]; r.Px[i + 1] = f.Rgb[j + 1]; r.Px[i + 2] = f.Rgb[j + 2]; r.Px[i + 3] = 255; } return r; }

    [Fact]
    public void F034_1_rapport_par_cas_et_taux_par_famille_candidat_identique_conforme()
    {
        var root = Setup(false, false); var outp = Path.Combine(root, "r.json");
        Assert.Equal(0, Loriot.Bench.Measure.Run(Path.Combine(root, "oracle"), Path.Combine(root, "cand"), Path.Combine(root, "manifest.json"), "", outp));
        var txt = File.ReadAllText(outp); Assert.Contains("\"C01\": 1", txt); Assert.Contains("\"C01-002\"", txt);
    }

    [Fact]
    public void F034_1_baisse_de_taux_fait_echouer_la_non_regression_et_non_mesure_jamais_conforme()
    {
        var root = Setup(true, true); var refp = Path.Combine(root, "ref.json");
        File.WriteAllText(refp, "{\"rates\":{\"C01\":1.0}}");
        var outp = Path.Combine(root, "r.json");
        Assert.Equal(3, Loriot.Bench.Measure.Run(Path.Combine(root, "oracle"), Path.Combine(root, "cand"), Path.Combine(root, "manifest.json"), refp, outp));
        var txt = File.ReadAllText(outp);
        Assert.Contains("non mesuré", txt); Assert.Matches("\"regressions\": \\[\\s*\"C01\"", txt); Assert.Contains("\"C01\": 0", txt);
    }
}
