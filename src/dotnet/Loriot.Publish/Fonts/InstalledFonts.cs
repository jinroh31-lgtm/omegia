// Recherche des fichiers de police du poste (F-005) : dossier Windows, polices de l'utilisateur, polices infonuagiques
// d'Office déjà téléchargées. Lecture de la table `name` (OpenType, spécification publique) ; rien n'est téléchargé.
using System.Text;

namespace Loriot.Publish.Fonts;

public sealed record FontFace(string Path, bool Bold, bool Italic);

public sealed class InstalledFonts
{
    readonly Lazy<Dictionary<string, List<FontFace>>> _index;
    public InstalledFonts(IEnumerable<string> folders) => _index = new(() => Build(folders));

    public static InstalledFonts ForWindows()
    {
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return new(new[] { Environment.GetFolderPath(Environment.SpecialFolder.Fonts), Path.Combine(local, "Microsoft", "Windows", "Fonts"), Path.Combine(local, "Microsoft", "FontCache", "4", "CloudFonts") });
    }

    public byte[]? Read(string family, bool bold, bool italic)
    {
        if (!_index.Value.TryGetValue(family, out var l) || l.FirstOrDefault(f => f.Bold == bold && f.Italic == italic) is not { } face) return null;
        try { return File.ReadAllBytes(face.Path); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    static Dictionary<string, List<FontFace>> Build(IEnumerable<string> folders)
    {
        var d = new Dictionary<string, List<FontFace>>(StringComparer.OrdinalIgnoreCase);
        var o = new EnumerationOptions { RecurseSubdirectories = true, MaxRecursionDepth = 3, IgnoreInaccessible = true };
        foreach (var f in folders.Where(x => x.Length > 0 && Directory.Exists(x)).SelectMany(x => Directory.EnumerateFiles(x, "*", o)))
        {
            if (Path.GetExtension(f).ToLowerInvariant() is not (".ttf" or ".otf")) continue; // collections .ttc : non lues par FontFace
            try
            {
                if (Describe(f) is not { } n) continue;
                if (!d.TryGetValue(n.Family, out var l)) d[n.Family] = l = new();
                if (!l.Any(x => x.Bold == n.Bold && x.Italic == n.Italic)) l.Add(new FontFace(f, n.Bold, n.Italic));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or IndexOutOfRangeException or ArgumentException) { }
        }
        return d;
    }

    /// <summary>Famille (nom 1), gras et italique (nom 2) ; seules les tables utiles sont lues.</summary>
    public static (string Family, bool Bold, bool Italic)? Describe(string path)
    {
        using var s = File.OpenRead(path);
        var head = Take(s, 0, 12); int n = U16(head, 4); var dir = Take(s, 12, n * 16);
        for (var i = 0; i < n; i++)
        {
            if (Encoding.ASCII.GetString(dir, i * 16, 4) != "name") continue;
            var t = Take(s, U32(dir, i * 16 + 8), (int)U32(dir, i * 16 + 12));
            int count = U16(t, 2), strings = U16(t, 4); string? fam = null, sub = null;
            for (var k = 0; k < count; k++)
            {
                var r = 6 + k * 12; int platform = U16(t, r), lang = U16(t, r + 4), id = U16(t, r + 6);
                if (platform != 3 || id is not (1 or 2)) continue;
                var v = Encoding.BigEndianUnicode.GetString(t, strings + U16(t, r + 10), U16(t, r + 8));
                if (id == 1 && (fam == null || lang == 0x409)) fam = v;
                if (id == 2 && (sub == null || lang == 0x409)) sub = v;
            }
            if (fam == null) return null;
            sub ??= "";
            return (fam, sub.Contains("Bold", StringComparison.OrdinalIgnoreCase), sub.Contains("Italic", StringComparison.OrdinalIgnoreCase) || sub.Contains("Oblique", StringComparison.OrdinalIgnoreCase));
        }
        return null;
    }
    static byte[] Take(Stream s, long off, int len)
    { if (len < 0 || off + len > s.Length) throw new IndexOutOfRangeException(); var b = new byte[len]; s.Position = off; s.ReadExactly(b); return b; }
    static int U16(byte[] b, int o) => (b[o] << 8) | b[o + 1];
    static long U32(byte[] b, int o) => ((long)b[o] << 24) | ((long)b[o + 1] << 16) | ((long)b[o + 2] << 8) | b[o + 3];
}
