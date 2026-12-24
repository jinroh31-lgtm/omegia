// Repli par rendu de l'hôte (F-033, I-13, §1.10) — partie indépendante de l'hôte :
// planification des segments, transparence par double fond, planche de sprites, cache par empreinte.
// L'export lui-même (`CreateVideo` d'une présentation temporaire, décodage des images) passe par
// IHostExport (IF-3, Dev B) et ne s'exécute que sur le poste.
using System.Security.Cryptography;
using System.Text;
using Loriot.Model;

namespace Loriot.Convert.Fallback;

/// <summary>Image RVBA 8 bits, rangée par lignes.</summary>
public sealed class Rgba
{
    public int W { get; } public int H { get; } public byte[] Px { get; }
    public Rgba(int w, int h, byte[]? px = null) { W = w; H = h; Px = px ?? new byte[w * h * 4]; }
    public int I(int x, int y) => (y * W + x) * 4;
}

public static class Matting
{
    /// <summary>Transparence par double fond (I-13) : α = 1 − (C_blanc − C_noir) / 255, couleur = C_noir / α (prémultipliée sur noir).</summary>
    public static Rgba FromBlackWhite(Rgba onBlack, Rgba onWhite)
    {
        if (onBlack.W != onWhite.W || onBlack.H != onWhite.H) throw new ArgumentException("tailles différentes");
        var o = new Rgba(onBlack.W, onBlack.H);
        for (int i = 0; i < onBlack.Px.Length; i += 4)
        {
            double d = ((onWhite.Px[i] - onBlack.Px[i]) + (onWhite.Px[i + 1] - onBlack.Px[i + 1]) + (onWhite.Px[i + 2] - onBlack.Px[i + 2])) / 3.0;
            double a = Math.Clamp(1 - d / 255.0, 0, 1);
            o.Px[i + 3] = (byte)Math.Round(a * 255);
            for (int c = 0; c < 3; c++) o.Px[i + c] = a <= 0 ? (byte)0 : (byte)Math.Clamp(Math.Round(onBlack.Px[i + c] / a), 0, 255);
        }
        return o;
    }
    /// <summary>Boîte englobante des pixels non transparents sur toute la durée (recadrage du segment).</summary>
    public static (int x, int y, int w, int h) Bounds(IEnumerable<Rgba> frames, byte threshold = 2)
    {
        int x0 = int.MaxValue, y0 = int.MaxValue, x1 = -1, y1 = -1;
        foreach (var f in frames) for (int y = 0; y < f.H; y++) for (int x = 0; x < f.W; x++)
            if (f.Px[f.I(x, y) + 3] > threshold) { x0 = Math.Min(x0, x); y0 = Math.Min(y0, y); x1 = Math.Max(x1, x); y1 = Math.Max(y1, y); }
        return x1 < 0 ? (0, 0, 0, 0) : (x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    }
}

public static class SpriteSheet
{
    public const int MaxFrames = 120; public const long MaxBytes = 4L * 1024 * 1024;
    /// <summary>Assemble les images recadrées en planche (colonnes × lignes), ordre ligne par ligne.</summary>
    public static (Rgba sheet, int columns) Pack(IReadOnlyList<Rgba> frames, (int x, int y, int w, int h) crop)
    {
        int n = frames.Count, cols = (int)Math.Ceiling(Math.Sqrt(n)), rows = (int)Math.Ceiling(n / (double)cols);
        var sheet = new Rgba(cols * crop.w, rows * crop.h);
        for (int k = 0; k < n; k++)
        {
            int ox = (k % cols) * crop.w, oy = (k / cols) * crop.h; var f = frames[k];
            for (int y = 0; y < crop.h; y++) Buffer.BlockCopy(f.Px, f.I(crop.x, crop.y + y), sheet.Px, sheet.I(ox, oy + y), crop.w * 4);
        }
        return (sheet, cols);
    }
    /// <summary>Choix I-13 : planche alpha si ≤ 120 images et ≤ 4 Mo, sinon MP4 opaque de la diapositive entière.</summary>
    public static string ChooseMode(int frames, long encodedBytes) => frames <= MaxFrames && encodedBytes <= MaxBytes ? "spriteAlpha" : "videoOpaque";
}

/// <summary>Écriture PNG 32 bits (sans dépendance) pour les planches de sprites. WebP : à la publication par SkiaSharp (A6).</summary>
public static class Png
{
    public static byte[] Encode(Rgba img)
    {
        var raw = new byte[(img.W * 4 + 1) * img.H];
        for (int y = 0; y < img.H; y++) { raw[y * (img.W * 4 + 1)] = 0; Buffer.BlockCopy(img.Px, y * img.W * 4, raw, y * (img.W * 4 + 1) + 1, img.W * 4); }
        using var ms = new MemoryStream();
        ms.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        var ihdr = new byte[13]; BE(ihdr, 0, img.W); BE(ihdr, 4, img.H); ihdr[8] = 8; ihdr[9] = 6;
        Chunk(ms, "IHDR", ihdr);
        using (var z = new MemoryStream()) { using (var zl = new System.IO.Compression.ZLibStream(z, System.IO.Compression.CompressionLevel.Optimal, true)) zl.Write(raw); Chunk(ms, "IDAT", z.ToArray()); }
        Chunk(ms, "IEND", Array.Empty<byte>());
        return ms.ToArray();
    }
    static void BE(byte[] b, int o, int v) { b[o] = (byte)(v >> 24); b[o + 1] = (byte)(v >> 16); b[o + 2] = (byte)(v >> 8); b[o + 3] = (byte)v; }
    static void Chunk(Stream s, string type, byte[] data)
    {
        var len = new byte[4]; BE(len, 0, data.Length); s.Write(len);
        var td = Encoding.ASCII.GetBytes(type).Concat(data).ToArray(); s.Write(td);
        var c = new byte[4]; BE(c, 0, (int)Crc(td)); s.Write(c);
    }
    static uint Crc(byte[] b) { uint c = 0xFFFFFFFF; foreach (var x in b) { c ^= x; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320 ^ (c >> 1) : c >> 1; } return ~c; }
}

/// <summary>Demande de rendu de repli adressée à l'hôte (exécutée par la file de repli, §1.10, sur le poste).</summary>
public sealed record FallbackRequest(string CacheKey, string SlideKey, string EffectId, string TargetNode, long BeginMs, long DurMs, int Fps);

public static class FallbackPlanner
{
    /// <summary>Clé de cache : empreinte de la diapositive + build de l'hôte + effet (I-13).</summary>
    public static string CacheKey(string slideFingerprint, string? hostBuild, string effectId)
        => System.Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{slideFingerprint}|{hostBuild}|{effectId}"))).ToLowerInvariant()[..16];

    /// <summary>Liste les segments à demander à l'hôte : effets et transitions « non pris en charge », non présents en cache.</summary>
    public static List<FallbackRequest> Plan(PresentationModel m, IReadOnlySet<string> cached, int fps = 30)
    {
        var o = new List<FallbackRequest>();
        foreach (var s in m.Slides)
        {
            foreach (var e in s.Timing.Main.SelectMany(x => x.Effects).Concat(s.Timing.Interactive.SelectMany(x => x.Effects)))
            {
                if (e.Fidelity.Status != "unsupported") continue;
                var key = CacheKey(s.Fingerprint, m.HostBuild, e.Id);
                if (!cached.Contains(key)) o.Add(new FallbackRequest(key, s.Key, e.Id, e.Target.Node, 0, Math.Max(1, e.DurMs), fps));
            }
            if (s.Transition?.Fidelity.Status == "unsupported")
            {
                var key = CacheKey(s.Fingerprint, m.HostBuild, $"{s.Key}/transition");
                if (!cached.Contains(key)) o.Add(new FallbackRequest(key, s.Key, $"{s.Key}/transition", "", 0, Math.Max(1, s.Transition.DurMs), fps));
            }
        }
        return o;
    }
}
