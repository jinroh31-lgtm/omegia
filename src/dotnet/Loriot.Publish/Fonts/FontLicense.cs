// Droits d'incorporation d'une police (F-005) : champ fsType de la table OS/2 (OpenType, spécification publique).
// Bit 1 (0x0002) « incorporation restreinte » ⇒ incorporation interdite ; bit 9 (0x0200) « bitmap seulement » ⇒ interdite
// pour du texte vectoriel. Les autres valeurs (installable 0, aperçu/impression 4, modifiable 8) autorisent l'incorporation
// dans le module en lecture seule.
namespace Loriot.Publish.Fonts;

public static class FontLicense
{
    /// <summary>Lit fsType dans un fichier TrueType/OpenType (sfnt) ; null si la table OS/2 est absente ou le fichier illisible.</summary>
    public static int? ReadFsType(byte[] font)
    {
        if (font.Length < 12) return null;
        int numTables = U16(font, 4);
        for (int i = 0; i < numTables; i++)
        {
            int rec = 12 + i * 16; if (rec + 16 > font.Length) return null;
            if (font[rec] == 'O' && font[rec + 1] == 'S' && font[rec + 2] == '/' && font[rec + 3] == '2')
            {
                long off = U32(font, rec + 8); if (off + 10 > font.Length) return null;
                return U16(font, (int)off + 8);
            }
        }
        return null;
    }
    public static bool Embeddable(int? fsType) => fsType is int f && (f & 0x0002) == 0 && (f & 0x0200) == 0;
    static int U16(byte[] b, int o) => (b[o] << 8) | b[o + 1];
    static long U32(byte[] b, int o) => ((long)b[o] << 24) | ((long)b[o + 1] << 16) | ((long)b[o + 2] << 8) | b[o + 3];
}
