using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows;
using Loriot.App.Ui;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>
/// Cours en vidéo (F-151) : le module publié est joué dans une fenêtre hors écran, instant par instant, et photographié par le moteur web ;
/// la page de réglages encode les images. La vidéo montre donc exactement ce que voit l'apprenant.
/// </summary>
internal sealed partial class AppHost
{
    private sealed class CourseFilm { public required VideoStore Store { get; init; } public required WebWindow Window { get; init; } public required WebWindow Stage { get; init; } public string? ExportTo; }
    private CourseFilm? _course;

    private async Task OpenCourseVideo()
    {
        if (_course is { } o) { o.Window.Front(); return; }
        if (_session == null) return; var dir = Path.Combine(_pipe!.CacheDir(_session.Document.ProjectId), "video-cours", "module"); var title = (string?)_session.Document.Course["title"] ?? "";
        var film = CourseWindows(dir); if (!await Convert() || _conv == null || _session == null) { film.Window.Post(new JsonObject { ["type"] = "failed", ["text"] = _s["course.noConversion"] }); return; }
        var conv = _conv; var doc = ProjectDocument.Parse(_session.Document.ToBytes()); doc.Course["resume"] = "off"; doc.Course["skin"] = "none"; doc.Course["autoStart"] = false;
        await Task.Run(() => new ModulePublisher(ConversionPipeline.Scene(conv)).Publish(conv.Model, doc, new PublishOptions { OutputDir = dir, RuntimeDir = AppPaths.Web("player-runtime"), PresentationDir = Path.GetDirectoryName(_session.PresentationPath), ContentDir = _session.DataDir }, _cts.Token));
        await StartFilm(film, title, null);
    }

    private CourseFilm CourseWindows(string dir)
    {
        Directory.CreateDirectory(dir); var store = new VideoStore(Path.Combine(Path.GetDirectoryName(dir)!, "sortie")); store.Drop(VideoStore.Outputs);
        var win = Window("course", () => new WebWindow(_s, _s["ribbon.cmdCourseVideo"], Page("course"), dir, 860, 820));
        var stage = new WebWindow(_s, _s["ribbon.cmdCourseVideo"], "/module/index.html", dir, 1300, 780) { WindowStyle = WindowStyle.None, ShowInTaskbar = false, ShowActivated = false, WindowStartupLocation = WindowStartupLocation.Manual, Left = -32000, Top = -32000, Focusable = false, IsHitTestVisible = false };
        var film = _course = new CourseFilm { Store = store, Window = win, Stage = stage }; win.Message += m => _ = Run("cours en vidéo", () => CourseMessage(film, m));
        win.Closed += (_, _) => { stage.Close(); store.Drop(VideoStore.Outputs); if (_course == film) _course = null; }; return film;
    }
    private static async Task StartFilm(CourseFilm f, string title, JsonObject? auto)
    {
        f.Stage.Show(); for (var i = 0; ; i++) { if (i > 300) throw new TimeoutException("module"); await Task.Delay(100); try { if ((bool?)await f.Stage.Evaluate("document.querySelector('.lp')?.dataset.ready === '1'") == true) break; } catch (InvalidOperationException) { } }
        // La vidéo ne dépend pas des réglages d'affichage du poste qui la crée : thème clair, animations actives, couleurs normales.
        await f.Stage.Cdp("Emulation.setEmulatedMedia", new JsonObject { ["features"] = new JsonArray(Feature("prefers-color-scheme", "light"), Feature("prefers-reduced-motion", "no-preference"), Feature("forced-colors", "none"), Feature("prefers-contrast", "no-preference")) });
        f.Window.Post(new JsonObject { ["type"] = "init", ["title"] = title, ["auto"] = auto });
    }

    private static JsonNode Feature(string n, string v) => new JsonObject { ["name"] = n, ["value"] = v };

    private async Task CourseMessage(CourseFilm f, JsonObject m)
    {
        var w = f.Window; void Re(params (string, JsonNode?)[] a) { var o = new JsonObject { ["type"] = "r", ["id"] = m["id"]?.DeepClone() }; foreach (var (k, v) in a) o[k] = v; w.Post(o); }
        try
        {
            switch ((string?)m["type"])
            {
                case "stage":
                    {
                        var call = (string?)m["call"]; if (call is not ("begin" or "look" or "open" or "frame")) { Re(("error", "appel inconnu")); break; }
                        var args = string.Join(",", ((JsonArray?)m["args"] ?? new()).Select(a => a?.ToJsonString() ?? "null")); Re(("value", (await f.Stage.Evaluate($"OmegiaPlayer.film.{call}({args})"))?.DeepClone())); break;
                    }
                case "size":
                    if ((double?)m["w"] is { } pw && (double?)m["h"] is { } ph) { var k = ph / 720; await f.Stage.Cdp("Emulation.setDeviceMetricsOverride", new JsonObject { ["width"] = (int)Math.Round(pw / k), ["height"] = 720, ["deviceScaleFactor"] = k, ["mobile"] = false }); }
                    else await f.Stage.Cdp("Emulation.clearDeviceMetricsOverride", new JsonObject()); Re(); break;
                case "shot": { var r = await f.Stage.Cdp("Page.captureScreenshot", new JsonObject { ["format"] = "jpeg", ["quality"] = 95 }).WaitAsync(TimeSpan.FromSeconds(30)); Re(("data", (string?)r?["data"])); break; }
                case "data": { var d = System.Convert.FromBase64String((string?)m["data"] ?? ""); await Task.Run(() => f.Store.Append("export", d, "")); Re(); break; }
                case "finish": { var head = System.Convert.FromBase64String((string?)m["head"] ?? ""); var to = await Task.Run(() => f.Store.Finish("export", head, null, f.ExportTo)); Re(("ref", to)); break; }
                case "dropExport": f.Store.Drop(VideoStore.Outputs); Re(); break;
                case "exportTo":
                    {
                        if (f.ExportTo != null && _diagnostic) { Re(("ok", true)); break; }
                        var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName((string?)m["name"] is { Length: > 0 } n ? n : "cours") + ".mp4", Filter = "MP4|*.mp4", InitialDirectory = _session != null ? Path.GetDirectoryName(_session.PresentationPath) : null }; var ok = d.ShowDialog(w) == true; f.ExportTo = ok ? d.FileName : null; f.Store.Drop(VideoStore.Outputs); Re(("ok", ok)); break;
                    }
                case "openFile": if (f.ExportTo is { } file && File.Exists(file)) Native.Open(file); Re(); break;
                case "share": if (f.ExportTo is { } v && File.Exists(v)) { try { Clipboard.SetText((string?)m["text"] ?? ""); } catch (System.Runtime.InteropServices.COMException) { } System.Diagnostics.Process.Start("explorer.exe", $"/select,\"{v}\""); Native.Open("https://www.youtube.com/upload"); } Re(); break;
                case "openFolder": if (f.ExportTo is { } g) Native.Open(Path.GetDirectoryName(g)!); Re(); break;
            }
        }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException or InvalidDataException or FormatException or InvalidOperationException or TimeoutException or System.Runtime.InteropServices.COMException) { Log.Error("cours en vidéo", x); if (m["id"] != null) Re(("error", x.Message)); }
    }

    private bool _diagnostic;
    /// <summary>`Omegia.exe --diagnostic-cours &lt;module&gt; &lt;dossier&gt;` : vidéo d'un module déjà publié, sans question, avec son compte rendu.</summary>
    public void DiagnoseCourse(string module, string dir)
    {
        RefreshTheme(); _diagnostic = true; Directory.CreateDirectory(dir); var film = CourseWindows(Path.GetFullPath(module)); film.ExportTo = Path.Combine(dir, "cours.mp4"); film.Window.Show(); var clock = System.Diagnostics.Stopwatch.StartNew();
        void End(JsonNode? r) { File.WriteAllText(Path.Combine(dir, "cours.json"), new JsonObject { ["secondes"] = clock.Elapsed.TotalSeconds, ["resultat"] = r?.DeepClone() }.ToJsonString()); _wpf.Shutdown(); }
        film.Window.Message += m => { if ((string?)m["type"] == "result") End(m["report"]); }; var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMinutes(5) }; t.Tick += (_, _) => End("délai dépassé"); t.Start();
        _ = StartFilm(film, "Essai", new JsonObject { ["h"] = 1080 }).ContinueWith(x => { if (x.Exception is { } e) _ui.InvokeAsync(() => End(e.GetBaseException().Message)); });
    }
}
