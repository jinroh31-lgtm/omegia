using System.Runtime.InteropServices;

namespace Loriot.App.Ui;

/// <summary>Place d'une fenêtre en pixels réels de son écran : juste quand les écrans n'ont ni la même taille, ni la même échelle, ni la même origine.</summary>
internal static class Place
{
    /// <summary>Coin bas droit de l'écran où se trouve la fenêtre, toujours en entier dans la zone de travail ; `w`, `h` : contenu, en unités d'affichage.</summary>
    public static bool Corner(IntPtr h, double w, double hh)
    {
        var i = new Info { Size = Marshal.SizeOf<Info>() }; if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref i) || !GetWindowRect(h, out var r) || !GetClientRect(h, out var c)) return false; var k = Math.Max(96, GetDpiForWindow(h)) / 96.0;
        var (x, y, pw, ph) = Fit((i.Work.L, i.Work.T, i.Work.R, i.Work.B), (int)Math.Round(w * k) + (r.R - r.L - c.R), (int)Math.Round(hh * k) + (r.B - r.T - c.B), (int)Math.Round(12 * k));
        return SetWindowPos(h, IntPtr.Zero, x, y, pw, ph, 0x0004 | 0x0010 /* ordre et premier plan inchangés */);
    }
    /// <summary>Calcul seul : taille bornée à l'écran, fenêtre collée au coin bas droit.</summary>
    internal static (int X, int Y, int W, int H) Fit((int L, int T, int R, int B) a, int w, int h, int gap) { w = Math.Min(w, a.R - a.L - 2 * gap); h = Math.Min(h, a.B - a.T - 2 * gap); return (a.R - w - gap, a.B - h - gap, w, h); }
    public static Placement? Save(IntPtr h) { var p = new Placement { Length = Marshal.SizeOf<Placement>() }; return GetWindowPlacement(h, ref p) ? p : null; }
    public static void Restore(IntPtr h, Placement p) { SetWindowPlacement(h, ref p); }

    [StructLayout(LayoutKind.Sequential)] public struct Rc { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] private struct Info { public int Size; public Rc Monitor, Work; public uint Flags; }
    [StructLayout(LayoutKind.Sequential)] public struct Placement { public int Length, Flags, Show, MinX, MinY, MaxX, MaxY; public Rc Normal; }
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr m, ref Info i);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out Rc r);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr h, out Rc r);
    [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
    [DllImport("user32.dll")] private static extern bool GetWindowPlacement(IntPtr h, ref Placement p);
    [DllImport("user32.dll")] private static extern bool SetWindowPlacement(IntPtr h, ref Placement p);
}
