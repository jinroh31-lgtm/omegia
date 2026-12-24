using System.Globalization;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Loriot.HostBridge;

/// <summary>IDispatch par Type.InvokeMember (aucune assembly d'interopérabilité de l'hôte).</summary>
public sealed class ReflectionComInvoker : IComInvoker
{
    public object? Get(object t, string p, params object[] a) => t.GetType().InvokeMember(p, BindingFlags.GetProperty, null, t, a.Length == 0 ? null : a, CultureInfo.InvariantCulture);
    public object? Call(object t, string m, params object[] a) => t.GetType().InvokeMember(m, BindingFlags.InvokeMethod | BindingFlags.GetProperty /* Item est une propriété dans certaines collections Office (CustomXMLParts) */, null, t, a.Length == 0 ? null : a, CultureInfo.InvariantCulture);
    public void Set(object t, string p, object v) => t.GetType().InvokeMember(p, BindingFlags.SetProperty, null, t, new[] { v }, CultureInfo.InvariantCulture);
    public void Release(object? o) { if (o != null && Marshal.IsComObject(o)) try { Marshal.ReleaseComObject(o); } catch (ArgumentException) { } }
}

[ComImport, Guid("00000016-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IOleMessageFilter
{
    [PreserveSig] int HandleInComingCall(int dwCallType, IntPtr hTaskCaller, int dwTickCount, IntPtr lpInterfaceInfo);
    [PreserveSig] int RetryRejectedCall(IntPtr hTaskCallee, int dwTickCount, int dwRejectType);
    [PreserveSig] int MessagePending(IntPtr hTaskCallee, int dwTickCount, int dwPendingType);
}

/// <summary>
/// Filtre de messages COM du fil STA (§1.3) : nouvel essai avec attente croissante 50 → 800 ms sur SERVERCALL_RETRYLATER,
/// abandon signalé après 30 s.
/// </summary>
[ComVisible(true)]
public sealed class MessageFilter : IOleMessageFilter
{
    [DllImport("ole32.dll")] private static extern int CoRegisterMessageFilter(IOleMessageFilter? newFilter, out IOleMessageFilter? oldFilter);
    private const int SERVERCALL_RETRYLATER = 2;
    public static int GiveUpMs { get; set; } = 30000;

    /// <summary>À appeler sur le fil STA de la passerelle (DedicatedWorker onStart).</summary>
    public static void Register() => CoRegisterMessageFilter(new MessageFilter(), out _);

    int IOleMessageFilter.HandleInComingCall(int dwCallType, IntPtr hTaskCaller, int dwTickCount, IntPtr lpInterfaceInfo) => 0; // SERVERCALL_ISHANDLED
    int IOleMessageFilter.RetryRejectedCall(IntPtr hTaskCallee, int dwTickCount, int dwRejectType)
    {
        if (dwRejectType != SERVERCALL_RETRYLATER || dwTickCount > GiveUpMs) return -1; // abandon : l'appel échoue (signalé)
        return Math.Min(800, Math.Max(50, dwTickCount / 2)); // attente croissante avant nouvel essai
    }
    int IOleMessageFilter.MessagePending(IntPtr hTaskCallee, int dwTickCount, int dwPendingType) => 2; // PENDINGMSG_WAITDEFPROCESS
}

/// <summary>Obtention de l'objet Application de l'hôte (table des objets actifs) et vérification du PID annoncé.</summary>
public static class HostLocator
{
    [DllImport("ole32.dll", CharSet = CharSet.Unicode)] private static extern int CLSIDFromProgID(string progId, out Guid clsid);
    [DllImport("oleaut32.dll")] private static extern int GetActiveObject(ref Guid rclsid, IntPtr reserved, [MarshalAs(UnmanagedType.IUnknown)] out object ppunk);

    public static object? Find(int expectedPid, IComInvoker c)
    {
        if (CLSIDFromProgID("PowerPoint.Application", out var clsid) != 0) return null;
        if (GetActiveObject(ref clsid, IntPtr.Zero, out var app) != 0) return null;
        // Application.HWND n'est pas exposé par IDispatch : l'instance est vérifiée par ses fenêtres (l'hôte est mono-instance par session).
        if (expectedPid != 0 && HostWindows.Of(expectedPid).Count == 0) { c.Release(app); return null; }
        return app;
    }
}

/// <summary>Fenêtres principales visibles de l'hôte (classe PPTFrameClass) d'un processus donné.</summary>
public static class HostWindows
{
    private delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
    public static List<IntPtr> Of(int pid)
    {
        var l = new List<IntPtr>();
        EnumWindows((h, _) =>
        {
            GetWindowThreadProcessId(h, out var p); if (p != pid || !IsWindowVisible(h)) return true;
            var c = new System.Text.StringBuilder(64); GetClassName(h, c, 64); if (c.ToString() == "PPTFrameClass") l.Add(h);
            return true;
        }, IntPtr.Zero);
        return l;
    }
}

/// <summary>Garde d'hôte (§1.3) : fenêtre principale désactivée (boîte de dialogue), diaporama en cours, enregistrement.</summary>
public sealed class Win32HostGuard
{
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsHungAppWindow(IntPtr hWnd);
    private readonly int _pid;
    private readonly Func<object?> _app;
    private readonly IComInvoker _c;
    public volatile bool Saving;

    public Win32HostGuard(int hostPid, Func<object?> app, IComInvoker c) { _pid = hostPid; _app = app; _c = c; }

    public HostBusyReason Check()
    {
        var w = HostWindows.Of(_pid); // aucune fenêtre trouvée : inconnu, donc pas de blocage
        if (w.Any(IsHungAppWindow)) return HostBusyReason.NotResponding;
        if (w.Count > 0 && !w.Any(IsWindowEnabled)) return HostBusyReason.ModalDialog;
        if (Saving) return HostBusyReason.Saving;
        try
        {
            var a = _app();
            if (a != null && Convert.ToInt32(_c.Get(_c.Get(a, "SlideShowWindows")!, "Count"), CultureInfo.InvariantCulture) > 0) return HostBusyReason.SlideShow;
        }
        catch (COMException) { return HostBusyReason.NotResponding; }
        return HostBusyReason.None;
    }
}

/// <summary>
/// Thème de l'interface Office lu par l'application (§1.11) dans HKCU\Software\Microsoft\Office\16.0\Common.
/// Nom et valeurs de la valeur de registre : table provisoire (fichier host-theme.json), à confirmer en P-01.
/// Le contraste élevé de Windows est prioritaire.
/// </summary>
public static class OfficeTheme
{
    public sealed record Table(string ValueName, Dictionary<int, string> Map);

    public static string Read(Table t, bool highContrast, bool highContrastDarkBackground)
    {
        if (highContrast) return highContrastDarkBackground ? Loriot.Ipc.Themes.HighContrastDark : Loriot.Ipc.Themes.HighContrastLight;
        using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Office\16.0\Common");
        var v = k?.GetValue(t.ValueName);
        if (v is int i && t.Map.TryGetValue(i, out var theme))
            return theme == "system" ? (AppsUseLight() ? Loriot.Ipc.Themes.Light : Loriot.Ipc.Themes.Dark) : theme;
        return AppsUseLight() ? Loriot.Ipc.Themes.Light : Loriot.Ipc.Themes.Dark;
    }

    private static bool AppsUseLight()
    {
        using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        return k?.GetValue("AppsUseLightTheme") is not int v || v != 0;
    }
}
