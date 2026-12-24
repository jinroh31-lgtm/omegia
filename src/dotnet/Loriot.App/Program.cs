using System.IO;
using System.Windows;

namespace Loriot.App;

internal static class Program
{
    /// <summary>Un seul processus par session ; mode sans échec après trois démarrages interrompus (F-195).</summary>
    [STAThread]
    public static int Main(string[] args)
    {
        if (args is ["--peindre"]) return AppHost.PaintWorker();   // processus de calcul d'images : ni fenêtre, ni verrou
        if (args is ["--diagnostic-images", var pics]) { AppHost.DiagnoseImages(pics); return 0; }
        using var mutex = new Mutex(true, @"Local\loriot-app", out var first);
        if (!first) return 0;
        Directory.CreateDirectory(AppPaths.Root);
        var counter = Path.Combine(AppPaths.Root, "run", "demarrages.txt");
        Directory.CreateDirectory(Path.GetDirectoryName(counter)!);
        var n = File.Exists(counter) && int.TryParse(File.ReadAllText(counter), out var v) ? v : 0;
        // une vérification lancée en ligne de commande n'est pas un démarrage ; une fermeture normale, même rapide, n'est pas un plantage
        var check = args.Any(a => a.StartsWith("--diagnostic-", StringComparison.Ordinal)); void Clean() { try { File.Delete(counter); } catch (IOException) { } }
        if (!check) File.WriteAllText(counter, (n + 1).ToString(System.Globalization.CultureInfo.InvariantCulture));

        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        AppDomain.CurrentDomain.UnhandledException += (_, e) => { if (e.ExceptionObject is Exception x) Log.Error("fatal", x); };
        // Une erreur d'interface est journalisée ; aucune boîte modale (F-195).
        app.DispatcherUnhandledException += (_, e) => { Log.Error("interface", e.Exception); e.Handled = true; };
        var fromAddin = args.Contains("--from-addin");
        var host = new AppHost(app, (n >= 3 && !check) || args.Contains("--sans-echec"));
        app.Startup += (_, _) =>
        {
            var i = Array.IndexOf(args, "--diagnostic-video"); if (i >= 0 && i + 1 < args.Length) { host.DiagnoseVideo(args[i + 1]); return; }
            var b = Array.IndexOf(args, "--diagnostic-livre"); if (b >= 0 && b + 2 < args.Length) { host.DiagnoseBook(args[b + 1], args[b + 2]); return; }
            var a = Array.IndexOf(args, "--diagnostic-ia"); if (a >= 0 && a + 3 < args.Length) { host.DiagnoseAi(args[a + 1], args[a + 2], args[a + 3]); return; }
            var vx = Array.IndexOf(args, "--diagnostic-voix"); if (vx >= 0 && vx + 2 < args.Length) { host.DiagnoseSpeech(args[vx + 1], args[vx + 2], vx + 3 < args.Length ? args[vx + 3] : "turbo"); return; }
            var dx = Array.IndexOf(args, "--diagnostic-image"); if (dx >= 0 && dx + 2 < args.Length) { host.DiagnosePicture(args[dx + 1], args[dx + 2]); return; }
            var g = Array.IndexOf(args, "--diagnostic-langues"); if (g >= 0 && g + 2 < args.Length) { host.DiagnoseLanguages(args[g + 1], args[g + 2], args[(g + 3)..]); return; }
            var k = Array.IndexOf(args, "--diagnostic-cours"); if (k >= 0 && k + 2 < args.Length) { host.DiagnoseCourse(args[k + 1], args[k + 2]); return; }
            try { host.Start(!fromAddin); } catch (Exception e) { Log.Error("démarrage", e); app.Shutdown(1); return; }
            var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(10) };
            t.Tick += (_, _) => { t.Stop(); Clean(); };
            t.Start();
        };
        app.Exit += (_, e) => { host.Stop(); if (!check && e.ApplicationExitCode == 0) Clean(); };
        app.SessionEnding += (_, _) => host.Stop();
        return app.Run();
    }
}
