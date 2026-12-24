// Loriot.Bench.Metrics — mesures du banc (§1.7, §1.8), portables Linux/Windows, sans dépendance :
// SSIM (luminance, flou σ = 0,8, réduction 960×540), ΔE2000, repères de couleur, opacité, instants, surface révélée.
namespace Loriot.Bench.Metrics;

/// <summary>Image RVB 8 bits (valeurs 0..255), rangée par lignes.</summary>
public sealed class Frame
{
    public int W { get; } public int H { get; } public byte[] Rgb { get; }
    public Frame(int w, int h, byte[]? rgb = null) { W = w; H = h; Rgb = rgb ?? new byte[w * h * 3]; }
    public (byte r, byte g, byte b) this[int x, int y] { get { var i = (y * W + x) * 3; return (Rgb[i], Rgb[i + 1], Rgb[i + 2]); } }
    public void Set(int x, int y, byte r, byte g, byte b) { var i = (y * W + x) * 3; Rgb[i] = r; Rgb[i + 1] = g; Rgb[i + 2] = b; }
    public static Frame FromRgba(int w, int h, byte[] rgba) { var f = new Frame(w, h); for (int i = 0, j = 0; i < rgba.Length; i += 4, j += 3) { f.Rgb[j] = rgba[i]; f.Rgb[j + 1] = rgba[i + 1]; f.Rgb[j + 2] = rgba[i + 2]; } return f; }
}

public static class Ssim
{
    /// <summary>Luminance BT.601 en flottants.</summary>
    public static float[] Luma(Frame f) { var l = new float[f.W * f.H]; for (int i = 0; i < l.Length; i++) l[i] = 0.299f * f.Rgb[i * 3] + 0.587f * f.Rgb[i * 3 + 1] + 0.114f * f.Rgb[i * 3 + 2]; return l; }

    /// <summary>Réduction par moyenne de zone (aire) vers w×h.</summary>
    public static float[] Resize(float[] src, int sw, int sh, int w, int h)
    {
        if (sw == w && sh == h) return (float[])src.Clone();
        var o = new float[w * h]; double kx = (double)sw / w, ky = (double)sh / h;
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
        {
            int x0 = (int)(x * kx), x1 = Math.Max(x0 + 1, (int)((x + 1) * kx)), y0 = (int)(y * ky), y1 = Math.Max(y0 + 1, (int)((y + 1) * ky));
            double s = 0; int n = 0;
            for (int yy = y0; yy < Math.Min(y1, sh); yy++) for (int xx = x0; xx < Math.Min(x1, sw); xx++) { s += src[yy * sw + xx]; n++; }
            o[y * w + x] = (float)(s / Math.Max(1, n));
        }
        return o;
    }

    public static float[] Gaussian(float[] img, int w, int h, double sigma)
    {
        int r = Math.Max(1, (int)Math.Ceiling(sigma * 3)); var k = new double[2 * r + 1]; double sum = 0;
        for (int i = -r; i <= r; i++) { k[i + r] = Math.Exp(-i * i / (2 * sigma * sigma)); sum += k[i + r]; }
        for (int i = 0; i < k.Length; i++) k[i] /= sum;
        var tmp = new float[img.Length]; var o = new float[img.Length];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { double s = 0; for (int i = -r; i <= r; i++) s += k[i + r] * img[y * w + Math.Clamp(x + i, 0, w - 1)]; tmp[y * w + x] = (float)s; }
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { double s = 0; for (int i = -r; i <= r; i++) s += k[i + r] * tmp[Math.Clamp(y + i, 0, h - 1) * w + x]; o[y * w + x] = (float)s; }
        return o;
    }

    /// <summary>SSIM moyen (fenêtre gaussienne 11, σ = 1,5 ; C1 = (0,01·255)², C2 = (0,03·255)²) sur une zone facultative.</summary>
    public static double Compute(float[] a, float[] b, int w, int h, (int x, int y, int w, int h)? roi = null)
    {
        const double C1 = 6.5025, C2 = 58.5225;
        float[] Mul(float[] p, float[] q) { var o = new float[p.Length]; for (int i = 0; i < o.Length; i++) o[i] = p[i] * q[i]; return o; }
        var mu1 = Gaussian(a, w, h, 1.5); var mu2 = Gaussian(b, w, h, 1.5);
        var s11 = Gaussian(Mul(a, a), w, h, 1.5); var s22 = Gaussian(Mul(b, b), w, h, 1.5); var s12 = Gaussian(Mul(a, b), w, h, 1.5);
        var (rx, ry, rw, rh) = roi ?? (0, 0, w, h);
        double total = 0; int n = 0;
        for (int y = Math.Max(0, ry); y < Math.Min(h, ry + rh); y++) for (int x = Math.Max(0, rx); x < Math.Min(w, rx + rw); x++)
        {
            int i = y * w + x; double m1 = mu1[i], m2 = mu2[i];
            double v1 = s11[i] - m1 * m1, v2 = s22[i] - m2 * m2, cv = s12[i] - m1 * m2;
            total += ((2 * m1 * m2 + C1) * (2 * cv + C2)) / ((m1 * m1 + m2 * m2 + C1) * (v1 + v2 + C2)); n++;
        }
        return n == 0 ? 1 : total / n;
    }

    /// <summary>Préparation du §1.8 : réduction à 960×540 puis flou σ = 0,8 sur les deux flux, puis SSIM.</summary>
    public static double Bench(Frame oracle, Frame candidate, (int x, int y, int w, int h)? roiFullRes = null)
    {
        const int W = 960, H = 540;
        var a = Gaussian(Resize(Luma(oracle), oracle.W, oracle.H, W, H), W, H, 0.8);
        var b = Gaussian(Resize(Luma(candidate), candidate.W, candidate.H, W, H), W, H, 0.8);
        (int, int, int, int)? roi = roiFullRes is { } r ? (r.x * W / oracle.W, r.y * H / oracle.H, Math.Max(1, r.w * W / oracle.W), Math.Max(1, r.h * H / oracle.H)) : null;
        return Compute(a, b, W, H, roi);
    }
}

public static class Color
{
    public static (double L, double a, double b) Lab(double r, double g, double bl)
    {
        static double Lin(double c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4); }
        double R = Lin(r), G = Lin(g), B = Lin(bl);
        double X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047, Y = 0.2126729 * R + 0.7151522 * G + 0.0721750 * B, Z = (0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883;
        static double F(double t) => t > 216.0 / 24389 ? Math.Cbrt(t) : (24389.0 / 27 * t + 16) / 116;
        return (116 * F(Y) - 16, 500 * (F(X) - F(Y)), 200 * (F(Y) - F(Z)));
    }
    /// <summary>ΔE2000 (CIE, Sharma et al. 2005).</summary>
    public static double DeltaE2000((double L, double a, double b) x, (double L, double a, double b) y)
    {
        double C1 = Math.Sqrt(x.a * x.a + x.b * x.b), C2 = Math.Sqrt(y.a * y.a + y.b * y.b), Cb = (C1 + C2) / 2;
        double G = 0.5 * (1 - Math.Sqrt(Math.Pow(Cb, 7) / (Math.Pow(Cb, 7) + Math.Pow(25, 7))));
        double a1 = (1 + G) * x.a, a2 = (1 + G) * y.a;
        double c1 = Math.Sqrt(a1 * a1 + x.b * x.b), c2 = Math.Sqrt(a2 * a2 + y.b * y.b);
        double H(double b, double a) { if (a == 0 && b == 0) return 0; var h = Math.Atan2(b, a) * 180 / Math.PI; return h < 0 ? h + 360 : h; }
        double h1 = H(x.b, a1), h2 = H(y.b, a2);
        double dL = y.L - x.L, dC = c2 - c1, dh = c1 * c2 == 0 ? 0 : Math.Abs(h2 - h1) <= 180 ? h2 - h1 : h2 - h1 > 180 ? h2 - h1 - 360 : h2 - h1 + 360;
        double dH = 2 * Math.Sqrt(c1 * c2) * Math.Sin(dh / 2 * Math.PI / 180);
        double Lb = (x.L + y.L) / 2, cb = (c1 + c2) / 2;
        double hb = c1 * c2 == 0 ? h1 + h2 : Math.Abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
        double T = 1 - 0.17 * Cos(hb - 30) + 0.24 * Cos(2 * hb) + 0.32 * Cos(3 * hb + 6) - 0.20 * Cos(4 * hb - 63);
        double dTh = 30 * Math.Exp(-Math.Pow((hb - 275) / 25, 2)), Rc = 2 * Math.Sqrt(Math.Pow(cb, 7) / (Math.Pow(cb, 7) + Math.Pow(25, 7)));
        double Sl = 1 + 0.015 * Math.Pow(Lb - 50, 2) / Math.Sqrt(20 + Math.Pow(Lb - 50, 2)), Sc = 1 + 0.045 * cb, Sh = 1 + 0.015 * cb * T, Rt = -Math.Sin(2 * dTh * Math.PI / 180) * Rc;
        return Math.Sqrt(Math.Pow(dL / Sl, 2) + Math.Pow(dC / Sc, 2) + Math.Pow(dH / Sh, 2) + Rt * (dC / Sc) * (dH / Sh));
        static double Cos(double d) => Math.Cos(d * Math.PI / 180);
    }
    /// <summary>Moyenne d'une pastille puis ΔE2000 (§1.8 « Couleur »).</summary>
    public static double PatchDeltaE(Frame a, Frame b, (int x, int y, int w, int h) p)
    {
        (double, double, double) Mean(Frame f) { double r = 0, g = 0, bl = 0; int n = 0; for (int y = p.y; y < p.y + p.h; y++) for (int x = p.x; x < p.x + p.w; x++) { var c = f[x, y]; r += c.r; g += c.g; bl += c.b; n++; } return (r / n, g / n, bl / n); }
        var (r1, g1, b1) = Mean(a); var (r2, g2, b2) = Mean(b);
        return DeltaE2000(Lab(r1, g1, b1), Lab(r2, g2, b2));
    }
}

public static class Markers
{
    /// <summary>Centroïde sous-pixel des pixels proches d'une couleur de repère (§6.1 : 4 repères de couleur).</summary>
    public static (double x, double y)? Centroid(Frame f, (byte r, byte g, byte b) color, int tolerance = 40)
    {
        double sx = 0, sy = 0, sw = 0;
        for (int y = 0; y < f.H; y++) for (int x = 0; x < f.W; x++)
        {
            var c = f[x, y]; int d = Math.Abs(c.r - color.r) + Math.Abs(c.g - color.g) + Math.Abs(c.b - color.b);
            if (d <= tolerance) { double w = 1 - d / (double)(tolerance + 1); sx += x * w; sy += y * w; sw += w; }
        }
        return sw == 0 ? null : (sx / sw, sy / sw);
    }
    /// <summary>Échelle et rotation à partir de deux repères (référence → mesure).</summary>
    public static (double scale, double rotationDeg) ScaleRotation((double x, double y) a0, (double x, double y) b0, (double x, double y) a1, (double x, double y) b1)
    {
        double d0 = Math.Atan2(b0.y - a0.y, b0.x - a0.x), d1 = Math.Atan2(b1.y - a1.y, b1.x - a1.x);
        var rot = (d1 - d0) * 180 / Math.PI; if (rot > 180) rot -= 360; if (rot < -180) rot += 360;
        return (Math.Sqrt(Math.Pow(b1.x - a1.x, 2) + Math.Pow(b1.y - a1.y, 2)) / Math.Sqrt(Math.Pow(b0.x - a0.x, 2) + Math.Pow(b0.y - a0.y, 2)), rot);
    }
    public static (double rmse, double p95, double max) PositionErrors(IReadOnlyList<(double x, double y)> oracle, IReadOnlyList<(double x, double y)> candidate)
    {
        var d = oracle.Zip(candidate, (a, b) => Math.Sqrt(Math.Pow(a.x - b.x, 2) + Math.Pow(a.y - b.y, 2))).OrderBy(x => x).ToArray();
        if (d.Length == 0) return (0, 0, 0);
        return (Math.Sqrt(d.Average(x => x * x)), d[(int)Math.Min(d.Length - 1, Math.Ceiling(0.95 * d.Length) - 1)], d[^1]);
    }
}

public static class Timing
{
    /// <summary>Indices de la première et de la dernière image qui changent (différence moyenne > seuil) : début et fin d'un effet.</summary>
    public static (int start, int end)? ChangeSpan(IReadOnlyList<Frame> frames, double threshold = 0.5)
    {
        int s = -1, e = -1;
        for (int i = 1; i < frames.Count; i++)
        {
            var a = frames[i - 1].Rgb; var b = frames[i].Rgb; long sum = 0;
            for (int k = 0; k < a.Length; k++) sum += Math.Abs(a[k] - b[k]);
            if (sum / (double)a.Length > threshold) { if (s < 0) s = i; e = i; }
        }
        return s < 0 ? null : (s, e);
    }
    public static bool WithinOneFrame(int oracle, int candidate) => Math.Abs(oracle - candidate) <= 1;
}

public static class Opacity
{
    /// <summary>Opacité estimée d'un objet de couleur connue sur un fond connu : α = (C − fond) / (objet − fond), moyenne des canaux significatifs.</summary>
    public static double Estimate((byte r, byte g, byte b) observed, (byte r, byte g, byte b) background, (byte r, byte g, byte b) obj)
    {
        double s = 0; int n = 0;
        foreach (var (o, bg, c) in new[] { (observed.r, background.r, obj.r), (observed.g, background.g, obj.g), (observed.b, background.b, obj.b) })
            if (Math.Abs(c - bg) > 20) { s += (o - bg) / (double)(c - bg); n++; }
        return n == 0 ? 1 : Math.Clamp(s / n, 0, 1);
    }
}

public static class RandomEffects
{
    /// <summary>Fraction de surface révélée (pixels différents du fond) dans une zone.</summary>
    public static double RevealedFraction(Frame f, (byte r, byte g, byte b) background, (int x, int y, int w, int h) zone, int tol = 30)
    {
        int n = 0, k = 0;
        for (int y = zone.y; y < zone.y + zone.h; y++) for (int x = zone.x; x < zone.x + zone.w; x++)
        { var c = f[x, y]; n++; if (Math.Abs(c.r - background.r) + Math.Abs(c.g - background.g) + Math.Abs(c.b - background.b) > tol) k++; }
        return n == 0 ? 0 : k / (double)n;
    }
}

/// <summary>Seuils gelés v1 (§1.8) ; la calibration ne peut que les resserrer sans note.</summary>
public sealed record Thresholds(double SsimMedian = 0.98, double SsimMin = 0.95, double SsimRoiMedian = 0.97, double SsimRoiMin = 0.93,
    double PosRmse = 1.5, double PosP95 = 2, double PosMax = 4, double ScalePct = 1, double RotDeg = 0.5,
    double DeltaEStable = 2.0, double DeltaEInterp = 3.5, double Opacity = 0.03, int Frames = 1, double RevealedPct = 5, double ComponentsPct = 20);

public sealed record CaseResult(string CaseId, string Family, bool Measured, bool Pass, IReadOnlyDictionary<string, double> Values, string? Note);

public static class Verdict
{
    /// <summary>Un cas « non mesuré » n'est jamais conforme (§1.8).</summary>
    public static CaseResult Ssim(string caseId, string family, IReadOnlyList<double>? ssim, Thresholds t)
    {
        if (ssim == null || ssim.Count == 0) return new CaseResult(caseId, family, false, false, new Dictionary<string, double>(), "non mesuré");
        var s = ssim.OrderBy(x => x).ToArray(); var med = s[s.Length / 2]; var min = s[0];
        return new CaseResult(caseId, family, true, med >= t.SsimMedian && min >= t.SsimMin, new Dictionary<string, double> { ["ssimMedian"] = med, ["ssimMin"] = min }, null);
    }
    /// <summary>Taux de conformité par famille ; une baisse par rapport à la référence fait échouer la non-régression (F-034).</summary>
    public static (IReadOnlyDictionary<string, double> rates, IReadOnlyList<string> regressions) Rates(IEnumerable<CaseResult> results, IReadOnlyDictionary<string, double>? reference)
    {
        var rates = results.GroupBy(r => r.Family).ToDictionary(g => g.Key, g => g.Count(r => r.Pass) / (double)g.Count());
        var reg = reference == null ? new List<string>() : reference.Where(kv => rates.TryGetValue(kv.Key, out var v) ? v < kv.Value - 1e-9 : true).Select(kv => kv.Key).ToList();
        return (rates, reg);
    }
}

/// <summary>Décodeur PNG minimal (8 bits, gris/RVB/RVBA, non entrelacé) pour les captures du candidat et les images d'oracle extraites.</summary>
public static class PngDecoder
{
    public static Frame Decode(byte[] png)
    {
        if (png.Length < 8 || png[0] != 137 || png[1] != 80) throw new InvalidDataException("PNG attendu");
        int pos = 8, w = 0, h = 0, depth = 0, ctype = 0, inter = 0; using var idat = new MemoryStream();
        while (pos + 8 <= png.Length)
        {
            int len = (png[pos] << 24) | (png[pos + 1] << 16) | (png[pos + 2] << 8) | png[pos + 3];
            var type = System.Text.Encoding.ASCII.GetString(png, pos + 4, 4); int d = pos + 8;
            if (type == "IHDR") { w = BE(png, d); h = BE(png, d + 4); depth = png[d + 8]; ctype = png[d + 9]; inter = png[d + 12]; }
            else if (type == "IDAT") idat.Write(png, d, len);
            else if (type == "IEND") break;
            pos = d + len + 4;
        }
        if (depth != 8 || inter != 0 || ctype is not (0 or 2 or 6)) throw new NotSupportedException($"PNG non pris en charge (profondeur {depth}, type {ctype}, entrelacement {inter})");
        int bpp = ctype == 6 ? 4 : ctype == 2 ? 3 : 1, stride = w * bpp;
        idat.Position = 0; using var z = new System.IO.Compression.ZLibStream(idat, System.IO.Compression.CompressionMode.Decompress); using var raw = new MemoryStream(); z.CopyTo(raw);
        var data = raw.ToArray(); var cur = new byte[stride]; var prev = new byte[stride]; var f = new Frame(w, h);
        for (int y = 0; y < h; y++)
        {
            int ft = data[y * (stride + 1)]; Buffer.BlockCopy(data, y * (stride + 1) + 1, cur, 0, stride);
            for (int i = 0; i < stride; i++)
            {
                int a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
                cur[i] = (byte)(cur[i] + ft switch { 1 => a, 2 => b, 3 => (a + b) / 2, 4 => Paeth(a, b, c), _ => 0 });
            }
            for (int x = 0; x < w; x++) { if (bpp == 1) f.Set(x, y, cur[x], cur[x], cur[x]); else f.Set(x, y, cur[x * bpp], cur[x * bpp + 1], cur[x * bpp + 2]); }
            (prev, cur) = (cur, prev);
        }
        return f;
    }
    static int BE(byte[] b, int o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    static int Paeth(int a, int b, int c) { int p = a + b - c, pa = Math.Abs(p - a), pb = Math.Abs(p - b), pc = Math.Abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
}
