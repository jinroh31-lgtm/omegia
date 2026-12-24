using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Loriot.Ipc;
using Loriot.Publish.Checks;
using Microsoft.Win32;

namespace Loriot.App;

internal static class Native
{
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] internal static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("dwmapi.dll")] internal static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

    internal static void Front(IntPtr h) { if (h == IntPtr.Zero) return; if (IsIconic(h)) ShowWindow(h, 9 /* SW_RESTORE */); SetForegroundWindow(h); }
    /// <summary>Mémoire de la plus grosse carte graphique, en octets (registre du pilote ; 0 si inconnue).</summary>
    internal static long GraphicsMemory()
    {
        long best = 0; try { using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"); foreach (var n in k?.GetSubKeyNames() ?? Array.Empty<string>()) try { using var a = k!.OpenSubKey(n); if (a?.GetValue("HardwareInformation.qwMemorySize") is long v) best = Math.Max(best, v); } catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException) { } } catch (Exception e) when (e is System.Security.SecurityException or IOException or UnauthorizedAccessException) { }
        return best;
    }
    /// <summary>Montre un fichier dans l'Explorateur.</summary>
    internal static void Show(string file) { if (File.Exists(file)) Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + file + "\"") { UseShellExecute = false }); }
    internal static void Open(string target) => Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
}

/// <summary>Dossiers de l'outil (hors dossier synchronisé, I-49).</summary>
internal static class AppPaths
{
    public static readonly string LocalAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    public static readonly string Root = Path.Combine(LocalAppData, "loriot");
    public static readonly string Cache = Path.Combine(Root, "cache");
    public static readonly string Logs = Path.Combine(Root, "logs");
    public static readonly string Bin = AppContext.BaseDirectory;
    public static string Web(string sub) => Path.Combine(Bin, "web", sub);
}

/// <summary>Journal local, sans donnée personnelle : types d'événements et d'erreurs, jamais de chemin ni de titre (F-195).</summary>
internal static class Log
{
    private static readonly object Gate = new();
    public static string File => Path.Combine(AppPaths.Logs, "app.log");
    public static void Write(string m)
    {
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(AppPaths.Logs);
                if (new FileInfo(File) is { Exists: true, Length: > 2_000_000 }) System.IO.File.Move(File, File + ".1", true);
                System.IO.File.AppendAllText(File, DateTime.UtcNow.ToString("o") + " " + m + Environment.NewLine);
            }
        }
        catch (IOException) { }
    }
    public static void Error(string where, Exception e) => Write(where + " : " + e.GetType().Name + " 0x" + e.HResult.ToString("X8") + (e.InnerException is { } i ? " <- " + i.GetType().Name + " 0x" + i.HResult.ToString("X8") : "") + " " + (e.StackTrace?.Split('\n').FirstOrDefault()?.Trim() ?? ""));
}

/// <summary>
/// Serveur du canal nommé (§1.3). `CurrentUserOnly` pose lui-même l'ACL limitée au SID de l'utilisateur ; .NET refuse qu'on
/// lui ajoute une PipeSecurity explicite (constat contraire au prototype P02, qui combinait les deux).
/// </summary>
internal sealed class IpcListener(IAppHandlers handlers)
{
    public readonly string Token = System.Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();

    public void Start(CancellationToken ct)
    {
        var name = PipeNaming.ForSid(WindowsIdentity.GetCurrent().User!.Value);
        var f = SessionFile.PathIn(AppPaths.LocalAppData);
        Loriot.Project.AtomicFile.Write(f, System.Text.Encoding.UTF8.GetBytes(new SessionFile { AppPid = Environment.ProcessId, SessionToken = Token, PipeName = name, AppPath = Environment.ProcessPath ?? "" }.Serialize()));
        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                NamedPipeServerStream? s = null;
                try
                {
                    s = new NamedPipeServerStream(name, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances, PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                    await s.WaitForConnectionAsync(ct).ConfigureAwait(false);
                    var stream = s; s = null;
                    _ = Task.Run(async () => { using (stream) await new IpcServerSession(stream, Token, Environment.ProcessId, handlers).RunAsync(ct).ConfigureAwait(false); }, ct);
                }
                catch (OperationCanceledException) { return; }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Log.Error("canal", e); await Task.Delay(1000, CancellationToken.None).ConfigureAwait(false); }
                finally { s?.Dispose(); }
            }
        }, ct);
    }
}

internal static class OneDriveMounts
{
    public static List<(string, string)> Read()
    {
        var l = new List<(string, string)>();
        using var root = Registry.CurrentUser.OpenSubKey(@"Software\SyncEngines\Providers\OneDrive");
        foreach (var n in root?.GetSubKeyNames() ?? Array.Empty<string>())
        {
            using var k = root!.OpenSubKey(n);
            if (k?.GetValue("UrlNamespace") is string u && k.GetValue("MountPoint") is string m) l.Add((u, m));
        }
        return l;
    }
    public static bool HostInstalled() { using var k = Registry.ClassesRoot.OpenSubKey(@"PowerPoint.Application\CLSID"); return k != null; }
}

/// <summary>Correcteur orthographique de Windows (§1.13) : COM du système, une instance par langue, aucune dépendance livrée.</summary>
internal sealed class WindowsSpellChecker : ISpellChecker
{
    [ComImport, Guid("8E018A9D-2415-4677-BF08-794EA61F94BB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFactory
    {
        void get_SupportedLanguages([MarshalAs(UnmanagedType.IUnknown)] out object v);
        void IsSupported([MarshalAs(UnmanagedType.LPWStr)] string tag, [MarshalAs(UnmanagedType.Bool)] out bool v);
        void CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string tag, out IChecker c);
    }
    [ComImport, Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IChecker { void get_LanguageTag([MarshalAs(UnmanagedType.LPWStr)] out string v); void Check([MarshalAs(UnmanagedType.LPWStr)] string text, out IErrors e); }
    [ComImport, Guid("803E3BD4-2828-4410-8290-418D1D73C762"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IErrors { [PreserveSig] int Next(out IError? e); }
    [ComImport, Guid("B7C82D61-FBE8-4B47-9B27-6C0D2E0DE0A3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IError { void get_StartIndex(out uint v); void get_Length(out uint v); }

    private readonly Dictionary<string, IChecker?> _by = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyList<string>? Misspelled(string text, string lang)
    {
        try
        {
            if (!_by.TryGetValue(lang, out var c))
            {
                var f = (IFactory)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("7AB36653-1796-484B-BDFA-E74F1DB7C1DC"), true)!)!;
                var tag = lang switch { "fr" => "fr-FR", "en" => "en-US", _ => lang };
                f.IsSupported(tag, out var ok);
                if (ok) f.CreateSpellChecker(tag, out c);
                _by[lang] = c;
            }
            if (c == null) return null;
            c.Check(text, out var errs);
            var res = new List<string>();
            while (errs.Next(out var e) == 0 && e != null) { e.get_StartIndex(out var i); e.get_Length(out var n); if (i + n <= text.Length) res.Add(text.Substring((int)i, (int)n)); }
            return res;
        }
        catch (Exception e) when (e is COMException or InvalidCastException) { Log.Error("orthographe", e); return null; } // « non vérifié », jamais une erreur
    }
}
