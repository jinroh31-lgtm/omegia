using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Interop;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Capture vidéo et montage (lot L6) : fenêtre, barre absente de l'image, raccourcis globaux, fichiers, insertion dans PowerPoint.</summary>
internal sealed partial class AppHost
{
    private sealed class VideoEditing { public required VideoStore Store { get; set; } public required WebWindow Window { get; init; } public InputHooks? Hooks; public bool Closing, Bar; public long Slide; public int SlideNo; public string? ExportTo; public Place.Placement? Was; public bool Top, Shade, Asked; public readonly List<IntPtr> Hidden = new(); }
    private VideoEditing? _video;
    public static string VideoRoot => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyVideos), "Omegia");
    private static readonly (string What, uint Vk, string Name)[] Hot = { ("pause", 0x78, "F9"), ("stop", 0x79, "F10"), ("abort", 0x7A, "F11") };

    /// <param name="file">projet à ouvrir ; null : nouvelle capture, ou reprise d'une capture interrompue</param>
    private async Task OpenVideo(long slide, string? file)
    {
        if (_video is { } o) { o.Window.Front(); if (slide > 0 && !o.Bar) { await VideoSlide(o, slide); o.Window.Post(new JsonObject { ["type"] = "slide", ["slide"] = SlideInfo(o, await VideoTag(slide)) }); } return; }
        var tag = slide > 0 ? await VideoTag(slide) : null; if (file == null && tag != null && File.Exists(tag)) file = tag;
        VideoStore store; JsonObject? project = null; JsonArray? cut = null;
        if (file != null) { store = new VideoStore(Path.GetDirectoryName(file)!); project = store.Load(); if (project == null) { Tell(_s["video.badFile"]); return; } if (store.Interrupted() is { Count: > 0 } more) cut = more; }
        else if (VideoStore.FindInterrupted(VideoRoot) is { } lost) { store = lost; cut = store.Interrupted(); }
        else store = new VideoStore(Path.Combine(VideoRoot, "."));                                        // dossier créé au début de la prise
        var win = Window("video", () => new WebWindow(_s, _s["video.title"], Page("video"), null, 1320, 860)); var e = _video = new VideoEditing { Store = store, Window = win }; if (project != null || cut != null) win.Map("content", store.Dir); if (slide > 0) await VideoSlide(e, slide);
        win.Message += m => _ = Run("vidéo", () => VideoMessage(e, m)); win.Closing += (_, a) => { if (e.Closing) return; a.Cancel = true; win.Post(new JsonObject { ["type"] = "askClose" }); if (e.Bar) Expect(e); }; win.Crashed += () => { if (_video == e && !e.Closing) _ = Run("vidéo", () => Reopen(e, "page arrêtée")); };
        win.Closed += (_, _) => { e.Hooks?.Dispose(); HotKeys(e, false); if (_video == e) _video = null; };
        var free = -1.0; try { free = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(VideoRoot))!).AvailableFreeSpace / 1048576.0; } catch (Exception x) when (x is IOException or ArgumentException or UnauthorizedAccessException) { }
        var shift = _s.Lang == "fr" ? "Ctrl+Maj+" : "Ctrl+Shift+"; var hot = new JsonObject(); var busy = new JsonArray(); var h = new WindowInteropHelper(win).EnsureHandle(); HwndSource.FromHwnd(h)?.AddHook((IntPtr _, int msg, IntPtr w, IntPtr _, ref bool handled) => { if (msg == 0x312 && (int)w is >= 7001 and <= 7003) { handled = true; win.Post(new JsonObject { ["type"] = "hotkey", ["what"] = Hot[(int)w - 7001].What }); Expect(e); } return IntPtr.Zero; });
        for (var i = 0; i < Hot.Length; i++) { hot[Hot[i].What] = shift + Hot[i].Name; if (RegisterHotKey(h, 7001 + i, 0x4006, Hot[i].Vk)) UnregisterHotKey(h, 7001 + i); else busy.Add(shift + Hot[i].Name); }
        win.Post(new JsonObject { ["type"] = "init", ["file"] = project?.DeepClone(), ["free"] = free, ["hot"] = hot, ["conflicts"] = busy, ["slide"] = SlideInfo(e, tag), ["recovered"] = cut, ["hwnd"] = h.ToInt64() });
    }
    private void HotKeys(VideoEditing e, bool on) { var h = new WindowInteropHelper(e.Window).Handle; if (h == IntPtr.Zero) return; for (var i = 0; i < Hot.Length; i++) if (on) RegisterHotKey(h, 7001 + i, 0x4006 /* Ctrl, Maj, sans répétition */, Hot[i].Vk); else UnregisterHotKey(h, 7001 + i); }

    private async Task<string?> VideoTag(long slide) { if (_link == null) return null; try { return await _link.Gateway.VideoTagAsync(slide, _cts.Token); } catch (Exception x) when (x is not OperationCanceledException) { Log.Error("vidéo liée", x); return null; } }
    private Task VideoSlide(VideoEditing e, long slide) { e.Slide = slide; var i = 0; e.SlideNo = 0; foreach (var id in _link?.Tracker.SlideIds ?? Array.Empty<long>()) { i++; if (id == slide) e.SlideNo = i; } return Task.CompletedTask; }
    private JsonNode? SlideInfo(VideoEditing e, string? tag) => e.Slide > 0 && _link != null ? new JsonObject { ["n"] = e.SlideNo, ["linked"] = tag != null && string.Equals(tag, e.Store.ProjectFile, StringComparison.OrdinalIgnoreCase) } : null;

    /// <summary>Pendant la prise, la fenêtre devient un petit aperçu avec les commandes, que Windows retire de toute capture d'écran. `w`, `h` : contenu.</summary>
    private void VideoBar(VideoEditing e, bool on, double w, double h)
    {
        var win = e.Window; var hw = new WindowInteropHelper(win).Handle; if (on) { w = Math.Clamp(w, 240, 900); h = Math.Clamp(h, 80, 900); } if (e.Bar == on) { if (on) Place.Corner(hw, w, h); return; } e.Bar = on;
        if (on)
        {
            e.Was = Place.Save(hw); e.Top = win.Topmost; if (!SetWindowDisplayAffinity(hw, 0x11 /* WDA_EXCLUDEFROMCAPTURE */)) { Log.Write("vidéo : commandes visibles dans la capture (" + Marshal.GetLastWin32Error() + ")"); win.Post(new JsonObject { ["type"] = "seen" }); }
            win.WindowState = WindowState.Normal; win.Compact(true); win.Topmost = true; Place.Corner(hw, w, h); win.Dispatcher.InvokeAsync(() => { if (e.Bar) Place.Corner(hw, w, h); }, System.Windows.Threading.DispatcherPriority.ApplicationIdle); // après la mise en page, qui peut changer l'échelle
        }
        else
        {
            e.Asked = false; SetWindowDisplayAffinity(hw, e.Shade ? 0x11u : 0u); win.Compact(false); if (e.Was is { } p) { Place.Restore(hw, p); win.Dispatcher.InvokeAsync(() => { if (!e.Bar && IsWindow(hw)) Place.Restore(hw, p); }, System.Windows.Threading.DispatcherPriority.ApplicationIdle); } win.Topmost = e.Top; win.Front();
        }
        HotKeys(e, on); ShareBar(e, on);
    }
    /// <summary>Un ordre donné à la page (arrêter, fermer) doit être reçu aussitôt ; sinon elle est bloquée : la fenêtre est refaite et la prise, déjà sur le disque, est retrouvée.</summary>
    private void Expect(VideoEditing e)
    {
        if (e.Asked) return; e.Asked = true; var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(6) };
        t.Tick += (_, _) => { t.Stop(); if (e.Asked && _video == e && !e.Closing) _ = Run("vidéo", () => Reopen(e, "page sans réponse")); }; t.Start();
    }
    private async Task Reopen(VideoEditing e, string why)
    {
        Log.Write("vidéo : " + why + ", fenêtre rouverte"); var file = File.Exists(e.Store.ProjectFile) ? e.Store.ProjectFile : null; var slide = e.Slide; e.Closing = true; if (e.Bar) { e.Bar = false; HotKeys(e, false); ShareBar(e, false); } e.Hooks?.Dispose(); e.Hooks = null; e.Window.Close(); await Task.Delay(400); await OpenVideo(slide, file);
    }
    /// <summary>La barre « … partage votre écran » du moteur web se retrouverait dans la vidéo : elle est masquée pendant la prise (la barre d'Omegia indique la capture et permet de l'arrêter), puis rendue.</summary>
    private void ShareBar(VideoEditing e, bool on)
    {
        if (!on) { foreach (var x in e.Hidden) if (IsWindow(x)) ShowWindow(x, 8 /* sans l'activer */); e.Hidden.Clear(); return; }
        void Hide()
        {
            if (!e.Bar || e.Window.BrowserPid is not { } pid) return; var name = new System.Text.StringBuilder(64);
            EnumWindows((x, _) => { GetWindowThreadProcessId(x, out var p); if (p == pid && IsWindowVisible(x) && GetWindow(x, 4) == IntPtr.Zero) { name.Clear(); GetClassName(x, name, 64); if (name.ToString().StartsWith("Chrome_WidgetWin", StringComparison.Ordinal) && ShowWindow(x, 0)) e.Hidden.Add(x); } return true; }, IntPtr.Zero);
        }
        Hide(); var n = 0; var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(400) }; t.Tick += (_, _) => { Hide(); if (++n >= 6 || !e.Bar) t.Stop(); }; t.Start();   // elle peut arriver un peu après
    }
    private delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr h, uint c);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr h, int c);

    private async Task VideoMessage(VideoEditing e, JsonObject m)
    {
        if (IsSpeech(m)) { await SpeechMessage(e.Window, m); return; }
        var w = e.Window; void Re(params (string, JsonNode?)[] a) { var o = new JsonObject { ["type"] = "r", ["id"] = m["id"]?.DeepClone() }; foreach (var (k, v) in a) o[k] = v; w.Post(o); } var kind = (string?)m["k"] ?? "";
        try
        {
            switch ((string?)m["type"])
            {
                case "take": if ((bool?)m["keep"] == true && Directory.Exists(e.Store.Dir)) { Re(); break; } Directory.CreateDirectory(VideoRoot); e.Store = VideoStore.New(VideoRoot, DateTime.Now); w.Map("content", e.Store.Dir); Re(); break;
                case "data": { var d = System.Convert.FromBase64String((string?)m["data"] ?? ""); var log = (string?)m["log"] ?? ""; await Task.Run(() => e.Store.Append(kind, d, log)); Re(); break; }
                case "finish": { var head = System.Convert.FromBase64String((string?)m["head"] ?? ""); var size = (long?)m["size"]; var to = kind == "export" ? e.ExportTo : null; var f = await Task.Run(() => e.Store.Finish(kind, head, size, to)); Re(("ref", kind == "export" ? f : VideoStore.Ref(f))); break; }
                case "dropTake": e.Store.Drop(VideoStore.Tracks); e.Store.RemoveIfEmpty(); Re(); break;
                case "dropExport": if (VideoStore.Outputs.Contains(kind)) e.Store.Drop(new[] { kind }); Re(); break;
                case "save": { var f = m["file"]!.AsObject(); await Task.Run(() => e.Store.Save(f)); Re(); break; }
                case "bar": VideoBar(e, (bool?)m["on"] == true, (double?)m["w"] ?? 560, (double?)m["h"] ?? 150); break;
                case "ack": e.Asked = false; break;
                case "shade": e.Shade = (bool?)m["on"] == true; if (!e.Bar) SetWindowDisplayAffinity(new WindowInteropHelper(w).Handle, e.Shade ? 0x11u : 0u); break;   // sans cela, l'aperçu de l'écran se filmerait lui-même
                case "interrupted": Re(("tracks", e.Store.Interrupted())); break;
                case "hooks": e.Hooks?.Dispose(); e.Hooks = null; if ((bool?)m["on"] == true) e.Hooks = new InputHooks((string?)m["label"] ?? "", (int?)m["w"] ?? 0, (int?)m["h"] ?? 0, _s.Lang == "fr", g => { var o = new JsonObject { ["type"] = "input", ["kind"] = g.Kind, ["text"] = g.Text }; if (g.X is { } x) { o["x"] = x; o["y"] = g.Y; } w.Post(o); }); break;
                case "exportTo": { var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName((string?)m["name"] ?? "video") + ".mp4", Filter = "MP4|*.mp4", InitialDirectory = e.Store.Dir }; var ok = d.ShowDialog(w) == true; e.ExportTo = ok ? d.FileName : null; e.Store.Drop(VideoStore.Outputs); Re(("ok", ok)); break; }
                case "insert":
                    {
                        if (_link == null || e.Slide <= 0) { Re(("error", _s["error.noHost"])); break; } var file = Path.Combine(e.Store.Dir, ((string?)m["ref"] ?? "").Replace('/', Path.DirectorySeparatorChar));
                        var r = await _link.Gateway.InsertVideoAsync(e.Slide, file, (string?)m["title"] ?? "", e.Store.ProjectFile, _cts.Token); if (r.Status == WriteStatus.Refused) Re(("error", r.Reason)); else { _conv = null; Re(); } break;
                    }
                case "pickMedia":
                    {
                        var ext = VideoStore.Extensions(kind); var d = new Microsoft.Win32.OpenFileDialog { Filter = _s["video.media"] + "|" + string.Join(";", ext.Select(x => "*" + x)) }; if (kind == "any") d.Multiselect = true; if (d.ShowDialog(w) != true) { Re(); break; }
                        if (kind == "any") { var all = new JsonArray(); foreach (var n in d.FileNames) { var one = await Task.Run(() => e.Store.Import(n, kind)); all.Add(new JsonObject { ["ref"] = one, ["name"] = Path.GetFileName(n) }); } Re(("files", all)); break; }
                        var r = await Task.Run(() => e.Store.Import(d.FileName, kind)); Re(("ref", r), ("name", Path.GetFileName(d.FileName))); break;
                    }
                case "pickText": { var d = new Microsoft.Win32.OpenFileDialog { Filter = "WebVTT|*.vtt" }; if (d.ShowDialog(w) != true || new FileInfo(d.FileName).Length > 4_000_000) { Re(); break; } Re(("text", await File.ReadAllTextAsync(d.FileName)), ("name", Path.GetFileName(d.FileName))); break; }
                case "saveText": { var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName((string?)m["name"] ?? "video") + ".vtt", Filter = "WebVTT|*.vtt", InitialDirectory = e.Store.Dir }; var ok = d.ShowDialog(w) == true; if (ok) await File.WriteAllTextAsync(d.FileName, (string?)m["text"] ?? ""); Re(("ok", ok)); break; }
                case "savePng": { var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName((string?)m["name"] ?? "image") + ".png", Filter = "PNG|*.png", InitialDirectory = e.Store.Dir }; var ok = d.ShowDialog(w) == true; if (ok) await File.WriteAllBytesAsync(d.FileName, System.Convert.FromBase64String((string?)m["data"] ?? "")); Re(("ok", ok)); break; }
                case "sidecar": if (e.ExportTo is { } mp4) await File.WriteAllTextAsync(Path.ChangeExtension(mp4, ".vtt"), (string?)m["text"] ?? ""); Re(); break;
                case "front": w.Front(); break;   // la barre de partage du navigateur vient de prendre le premier plan
                case "close": e.Closing = true; w.Close(); break;
            }
        }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException or InvalidDataException or FormatException) { Log.Error("vidéo", x); if (m["id"] != null) Re(("error", x.Message)); }
    }

    /// <summary>Autodiagnostic des encodeurs, image et son fabriqués : rapport et courte vidéo dans `dir`, puis l'application se ferme.</summary>
    public void DiagnoseVideo(string dir)
    {
        RefreshTheme(); Directory.CreateDirectory(dir); var win = new WebWindow(_s, _s["video.title"], Page("video"), null, 700, 400); var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(60) }; t.Tick += (_, _) => { File.WriteAllText(Path.Combine(dir, "diagnostic.json"), "{\"error\":\"sans réponse\"}"); _wpf.Shutdown(1); }; t.Start();
        win.Message += m => { if ((string?)m["type"] != "diag") return; var b = System.Convert.FromBase64String((string?)m["data"] ?? ""); if (b.Length > 0) File.WriteAllBytes(Path.Combine(dir, "diagnostic.mp4"), b); File.WriteAllText(Path.Combine(dir, "diagnostic.json"), m["report"]!.ToJsonString()); _wpf.Shutdown(); };
        win.Post(new JsonObject { ["type"] = "diag" }); win.Show();
    }

    private void PickVideo(Window owner) { var d = new Microsoft.Win32.OpenFileDialog { Filter = "Omegia|" + VideoStore.FileName, InitialDirectory = Directory.Exists(VideoRoot) ? VideoRoot : null }; if (d.ShowDialog(owner) == true) _ = Run("vidéo", () => OpenVideo(0, d.FileName)); }

    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
    [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr h, int id);
}
