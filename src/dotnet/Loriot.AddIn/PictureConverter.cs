using System;
using System.Drawing;
using System.Runtime.InteropServices;

namespace Loriot.AddIn
{
    /// <summary>
    /// Image → IPictureDisp avec canal alpha (P01 v1.2) : DIB 32 bits descendante prémultipliée + OleCreatePictureIndirect.
    /// La voie AxHost perd l'alpha (fond opaque autour des icônes).
    /// </summary>
    internal static class PictureConverter
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct BITMAPINFOHEADER { public int biSize, biWidth, biHeight; public short biPlanes, biBitCount; public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant; }
        [StructLayout(LayoutKind.Sequential)]
        private struct PICTDESC_BMP { public int cbSizeofstruct; public int picType; public IntPtr hbitmap; public IntPtr hpal; }
        [DllImport("gdi32.dll")] private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFOHEADER bmi, uint usage, out IntPtr bits, IntPtr hSection, uint offset);
        [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr h);
        [DllImport("oleaut32.dll", PreserveSig = false)]
        private static extern void OleCreatePictureIndirect(ref PICTDESC_BMP desc, ref Guid riid, bool fOwn, [MarshalAs(UnmanagedType.IDispatch)] out object pic);
        private static Guid _iidPictureDisp = new Guid("7BF80981-BF32-101A-8BBB-00AA00300CAB");

        internal static object ToIPictureDisp(Bitmap src)
        {
            int w = src.Width, h = src.Height;
            var bmi = new BITMAPINFOHEADER { biSize = Marshal.SizeOf(typeof(BITMAPINFOHEADER)), biWidth = w, biHeight = -h, biPlanes = 1, biBitCount = 32 };
            var hbmp = CreateDIBSection(IntPtr.Zero, ref bmi, 0, out var bits, IntPtr.Zero, 0);
            if (hbmp == IntPtr.Zero) throw new InvalidOperationException("CreateDIBSection");
            try
            {
                var data = src.LockBits(new Rectangle(0, 0, w, h), System.Drawing.Imaging.ImageLockMode.ReadOnly, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
                try
                {
                    var row = new byte[w * 4];
                    for (var y = 0; y < h; y++)
                    {
                        Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, row.Length);
                        Marshal.Copy(row, 0, bits + y * w * 4, row.Length);
                    }
                }
                finally { src.UnlockBits(data); }
                var desc = new PICTDESC_BMP { cbSizeofstruct = Marshal.SizeOf(typeof(PICTDESC_BMP)), picType = 1, hbitmap = hbmp };
                OleCreatePictureIndirect(ref desc, ref _iidPictureDisp, true, out var pic);
                return pic;
            }
            catch { DeleteObject(hbmp); throw; }
        }
    }
}
