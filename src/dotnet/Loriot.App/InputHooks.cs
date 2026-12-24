using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Loriot.App;

/// <summary>
/// Clics et raccourcis pendant une capture (F-110, I-47) : crochets de bas niveau, droits d'un utilisateur ordinaire, actifs seulement
/// pendant la prise. Les frappes ordinaires ne sortent jamais d'ici (KeyNames) ; rien n'est journalisé.
/// </summary>
internal sealed class InputHooks : IDisposable
{
    public sealed record Gesture(string Kind, string Text, double? X, double? Y);
    private delegate IntPtr Proc(int code, IntPtr w, IntPtr l);
    private readonly Action<Gesture> _on; private readonly Func<(int, int, int, int)?> _source; private readonly bool _fr; private readonly Thread _thread; private uint _tid; private readonly HashSet<int> _down = new(); private Proc? _mouse, _keys; private readonly ManualResetEventSlim _ready = new();

    public InputHooks(string label, int w, int h, bool fr, Action<Gesture> on)
    {
        _on = on; _fr = fr; _source = Locate(label, w, h);
        _thread = new Thread(Loop) { IsBackground = true, Name = "gestes" }; _thread.Start(); _ready.Wait(2000);
    }
    private void Loop()
    {
        _tid = GetCurrentThreadId(); _mouse = Mouse; _keys = Keys; var m = SetWindowsHookEx(14, _mouse, GetModuleHandle(null), 0); var k = SetWindowsHookEx(13, _keys, GetModuleHandle(null), 0); if (m == IntPtr.Zero || k == IntPtr.Zero) Log.Write("gestes : crochet refusé"); _ready.Set();
        while (GetMessage(out var msg, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref msg); DispatchMessage(ref msg); }
        UnhookWindowsHookEx(m); UnhookWindowsHookEx(k);
    }
    public void Dispose() { if (_tid != 0) PostThreadMessage(_tid, 0x12 /* WM_QUIT */, IntPtr.Zero, IntPtr.Zero); _thread.Join(500); _ready.Dispose(); }

    private IntPtr Mouse(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0 && (int)w is 0x201 or 0x204 or 0x207)
            try { var p = Marshal.PtrToStructure<POINT>(l); if (!Own(p)) { var r = _source(); var at = r is { } b ? KeyNames.Within(p.X, p.Y, b) : null; if (r == null || at != null) _on(new Gesture("click", "", at?.X, at?.Y)); } } catch (Exception e) { Log.Error("gestes", e); }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
    }
    private static bool Own(POINT p) { GetWindowThreadProcessId(WindowFromPoint(p), out var id); if (id == Environment.ProcessId) return true; GetWindowThreadProcessId(GetAncestor(WindowFromPoint(p), 2), out id); return id == Environment.ProcessId; }
    private static bool Held(int vk) => (GetAsyncKeyState(vk) & 0x8000) != 0;

    private IntPtr Keys(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
            try
            {
                var vk = Marshal.ReadInt32(l); var scan = Marshal.ReadInt32(l, 4); if ((int)w is 0x101 or 0x105) _down.Remove(vk);
                else if (_down.Add(vk))
                {
                    bool ctrl = Held(0x11), alt = Held(0x12), shift = Held(0x10), win = Held(0x5B) || Held(0x5C), gr = Held(0xA5) && ctrl; if (!(ctrl && shift && vk is 0x78 or 0x79 or 0x7A))
                    { string? c = null; if (vk >= 0xBA) { var s = new StringBuilder(8); if (GetKeyNameText(scan << 16, s, 8) > 0 && s.Length <= 2) c = s.ToString(); } if (KeyNames.Of(vk, ctrl, alt, shift, win, gr, _fr, c) is { } t) _on(new Gesture("key", t, null, null)); }
                }
            }
            catch (Exception e) { Log.Error("gestes", e); }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
    }

    // ------------------------------------------------------------------ où se trouve la source filmée
    /// <summary>Source d'après son nom technique (« screen:n:0 », « window:poignée:0 »), sinon l'écran de même taille s'il est seul.</summary>
    private static Func<(int, int, int, int)?> Locate(string label, int w, int h)
    {
        var p = label.Split(':'); if (p.Length > 1 && p[0] == "window" && long.TryParse(p[1], out var hwnd)) return () => DwmGetWindowAttribute((IntPtr)hwnd, 9, out var r, 16) == 0 || GetWindowRect((IntPtr)hwnd, out r) ? (r.L, r.T, r.R - r.L, r.B - r.T) : null;
        var all = new List<(string Name, RECT R)>(); EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, _, _, _) => { var i = new MONITORINFOEX { Size = Marshal.SizeOf<MONITORINFOEX>() }; if (GetMonitorInfo(m, ref i)) all.Add((i.Device, i.Monitor)); return true; }, IntPtr.Zero);
        RECT? got = all.Count == 1 ? all[0].R : null; if (got == null && p.Length > 1 && p[0] == "screen" && uint.TryParse(p[1], out var n)) { var d = new DISPLAY_DEVICE { Size = Marshal.SizeOf<DISPLAY_DEVICE>() }; if (EnumDisplayDevices(null, n, ref d, 0)) { var f = all.FindIndex(x => x.Name == d.Name); if (f >= 0) got = all[f].R; } }
        if (got == null) { var same = all.Where(x => x.R.R - x.R.L == w && x.R.B - x.R.T == h).ToList(); if (same.Count == 1) got = same[0].R; } return () => got is { } r ? (r.L, r.T, r.R - r.L, r.B - r.T) : null;
    }

    [StructLayout(LayoutKind.Sequential)] private struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] private struct MSG { public IntPtr H; public uint M; public IntPtr W, L; public uint T; public POINT P; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct MONITORINFOEX { public int Size; public RECT Monitor, Work; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct DISPLAY_DEVICE { public int Size; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Text; public uint Flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Key; }
    private delegate bool MonitorProc(IntPtr m, IntPtr dc, IntPtr r, IntPtr d);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int id, Proc p, IntPtr mod, uint thread);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr h);
    [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr h, int c, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string? n);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
    [DllImport("user32.dll")] private static extern bool TranslateMessage(ref MSG m);
    [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref MSG m);
    [DllImport("user32.dll")] private static extern bool PostThreadMessage(uint t, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetKeyNameText(int l, StringBuilder s, int n);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr h, uint f);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
    [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc p, IntPtr d);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFOEX i);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool EnumDisplayDevices(string? d, uint n, ref DISPLAY_DEVICE x, uint f);
}
