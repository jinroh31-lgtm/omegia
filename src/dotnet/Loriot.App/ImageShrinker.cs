using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Loriot.App;

/// <summary>Allègement des images d'un module (F-143) avec les codecs de Windows : taille bornée, JPEG recomprimé, PNG réduit sans perte de transparence.</summary>
internal static class ImageShrinker
{
    public static Func<string, byte[], byte[]?> For(int side, int quality) => (name, bytes) =>
    {
        try
        {
            var dec = BitmapDecoder.Create(new MemoryStream(bytes), BitmapCreateOptions.PreservePixelFormat | BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.OnLoad);
            if (dec.Frames.Count != 1) return null; var f = dec.Frames[0]; var jpeg = dec is JpegBitmapDecoder; if (!jpeg && dec is not PngBitmapDecoder) return null;
            // orientation enregistrée par l'appareil photo ou profil de couleur : l'image est laissée telle quelle plutôt que faussée
            if (jpeg && ((f.Metadata as BitmapMetadata)?.GetQuery("/app1/ifd/{ushort=274}") is ushort and not 1 || f.ColorContexts is { Count: > 0 })) return null;
            BitmapSource s = f; var k = side / (double)Math.Max(s.PixelWidth, s.PixelHeight); if (k >= 1 && !jpeg) return null; if (k < 1) s = new TransformedBitmap(s, new ScaleTransform(k, k));
            BitmapEncoder e = jpeg ? new JpegBitmapEncoder { QualityLevel = quality } : new PngBitmapEncoder(); e.Frames.Add(BitmapFrame.Create(s)); using var o = new MemoryStream(); e.Save(o); return o.ToArray();
        }
        catch (Exception e) when (e is NotSupportedException or FileFormatException or ArgumentException or InvalidOperationException or OverflowException or IOException or System.Runtime.InteropServices.COMException) { return null; }
    };
}
