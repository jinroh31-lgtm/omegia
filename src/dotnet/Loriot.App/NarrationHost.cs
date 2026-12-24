using System.ComponentModel;
using System.IO;
using System.Text;
using System.Text.Json.Nodes;
using System.Windows;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Narration (lot L2) : une fenêtre par projet, non modale (F-205) ; notes réécrites dans PowerPoint, voix de Windows, fichiers.</summary>
internal sealed partial class AppHost
{
    private sealed class NarrationEditing { public required NarrationStore Store { get; init; } public required WebWindow Window { get; init; } public required ProjectSession Session { get; init; } public JsonObject? Draft, Notes; public bool Dirty, Closing, Asked; }
    private NarrationEditing? _narration;
    private static string TermsFile => Path.Combine(AppPaths.Root, "prononciation.json");

    private async Task OpenNarration(long active, string? open)
    {
        var key = ActiveKey(active);
        if (_narration is { } n) { n.Window.Front(); if (open == "rec") n.Window.AllowMicOnce(); if (key != null) n.Window.Post(new JsonObject { ["type"] = "select", ["slide"] = key, ["open"] = open }); return; }
        if (!await Convert() || _conv == null || _session is not { } s) return;
        var store = new NarrationStore(s.DataDir); var file = store.Load(); var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "narration");
        var win = Window("narration", () => new WebWindow(_s, _s["narration.title"], Page("narration"), dir, 1360, 880)); win.Map("content", store.ContentDir); if (open == "rec") win.AllowMicOnce();
        var e = _narration = new NarrationEditing { Store = store, Window = win, Session = s };
        win.Message += m => _ = Run("narration", () => NarrationMessage(e, m));
        win.Closing += (_, a) => NarrationClosing(e, a); win.Closed += (_, _) => { if (_narration == e) _narration = null; };
        win.Post(new JsonObject { ["type"] = "init", ["file"] = file?.DeepClone(), ["slides"] = NarrationSlides(), ["voices"] = Speech.Voices(), ["common"] = NarrationStore.LoadTerms(TermsFile), ["start"] = key, ["readOnly"] = s.ReadOnly || file != null && NarrationContent.ReadOnly(file), ["open"] = open });
        await BuildNarrationPreview(e, dir);
    }

    private JsonArray NarrationSlides()
    {
        var a = new JsonArray(); var n = 0;
        foreach (var sl in ((_conv?.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>())
        {
            var key = (string)sl["key"]!; var set = _session!.Document.Slides[key] as JsonObject;
            a.Add(new JsonObject { ["key"] = key, ["n"] = ++n, ["title"] = PlayerConfigBuilder.SlideTitle(sl, set), ["notes"] = NarrationContent.Notes(sl), ["hidden"] = PlayerConfigBuilder.SlideHidden(sl, set), ["quiz"] = set?["content"] is JsonObject, ["host"] = HostRecording.Of(sl) });
        }
        return a;
    }

    /// <summary>Module d'aperçu sans habillage ni narration : l'éditeur lui fournit la voix et les repères en cours.</summary>
    private async Task BuildNarrationPreview(NarrationEditing e, string dir)
    {
        var conv = _conv!; var doc = ProjectDocument.Parse(e.Session.Document.ToBytes()); doc.Course["resume"] = "off"; doc.Course["skin"] = "none"; doc.Course["navigation"] = "free"; doc.Course["autoStart"] = true;
        foreach (var k in doc.Slides.Select(x => x.Key).ToList()) (doc.Slides[k] as JsonObject)?.Remove("content");
        await Task.Run(() => new ModulePublisher(ConversionPipeline.Scene(conv)).Publish(conv.Model, doc, new PublishOptions { OutputDir = dir, RuntimeDir = AppPaths.Web("player-runtime"), PresentationDir = Path.GetDirectoryName(e.Session.PresentationPath) }, _cts.Token));
        e.Window.Post(new JsonObject { ["type"] = "module" });
    }

    private async Task NarrationMessage(NarrationEditing e, JsonObject m)
    {
        if (IsSpeech(m)) { await SpeechMessage(e.Window, m); return; }
        var w = e.Window; void Reply(string type, params (string, JsonNode?)[] a) { var o = new JsonObject { ["type"] = type }; foreach (var (k, v) in a) o[k] = v; w.Post(o); }
        byte[] Data() => System.Convert.FromBase64String((string?)m["data"] ?? "");
        switch ((string?)m["type"])
        {
            case "draft": e.Draft = m["file"]?.DeepClone() as JsonObject; e.Notes = m["notes"]?.DeepClone() as JsonObject; e.Dirty = true; break;
            case "voice": { var d = Data(); Reply("media", ("ref", await Task.Run(() => e.Store.Media.SaveVoice(d)))); break; }
            case "track":
                try { var d = Data(); var key = (string?)m["slide"] ?? ""; var ext = (string?)m["ext"] ?? ""; if (ext == ".wav" && await Task.Run(() => Speech.ToM4a(d, _cts.Token)) is { } aac) (d, ext) = (aac, ".m4a"); Reply("track", ("ref", await Task.Run(() => e.Store.SaveTrack(key, ext, d)))); }
                catch (Exception x) when (x is IOException or InvalidDataException or UnauthorizedAccessException) { Log.Error("piste", x); Reply("track", ("error", x.Message)); }
                break;
            case "space": { var mb = -1.0; try { mb = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(e.Store.ContentDir))!).AvailableFreeSpace / 1048576.0; } catch (Exception x) when (x is IOException or ArgumentException or UnauthorizedAccessException) { } Reply("space", ("mb", mb)); break; }
            case "camera":
                try { var d = Data(); var ext = (string?)m["ext"] ?? ""; var first = (bool?)m["first"] == true; var part = await Task.Run(() => e.Store.CameraPart(d, first, ext)); if ((bool?)m["last"] != true) { Reply("camera"); break; } if (ext == ".mp4") await Speech.Optimize(part, _cts.Token); Reply("camera", ("ref", await Task.Run(() => e.Store.CameraDone(ext)))); }
                catch (Exception x) when (x is IOException or InvalidDataException or UnauthorizedAccessException) { Log.Error("caméra", x); Reply("camera", ("error", x.Message)); }
                break;
            case "hostAudio":
                try
                {
                    var a = HostRecording.Audio(_conv, (string?)m["slide"] ?? ""); if (a == null) { Reply("hostAudio", ("error", "absent")); break; }
                    var (d, ext) = (a.Data, a.Ext.ToLowerInvariant()); if (ext is not (".m4a" or ".mp3" or ".wav")) { if (await Speech.ToM4a(d, _cts.Token) is not { } aac) { Reply("hostAudio", ("error", "format " + ext)); break; } (d, ext) = (aac, ".m4a"); }
                    Reply("hostAudio", ("ref", await Task.Run(() => e.Store.Media.SaveFile(d, ext))));
                }
                catch (Exception x) when (x is IOException or InvalidDataException or UnauthorizedAccessException) { Log.Error("narration PowerPoint", x); Reply("hostAudio", ("error", x.Message)); }
                break;
            case "save":
                try
                {
                    var file = m["file"]!.DeepClone().AsObject(); await Task.Run(() => e.Store.Save(file)); e.Dirty = false; e.Draft = null;
                    await WriteNotes(m["notes"] as JsonObject); Reply("saved"); Post("preview", new JsonObject { ["type"] = "stale" });
                }
                catch (Exception x) when (x is IOException or UnauthorizedAccessException) { Log.Error("narration", x); Reply("saved", ("error", _s["error.generic", ("e", x.Message)])); }
                break;
            case "pickAudio":
                {
                    var files = new JsonArray(); var d = new Microsoft.Win32.OpenFileDialog { Multiselect = (bool?)m["multiple"] == true, Filter = "Sons et vidéos|" + string.Join(';', QuizStore.Audio.Concat(QuizStore.Video).Select(x => "*" + x)) };
                    if (d.ShowDialog(w) == true) foreach (var f in d.FileNames) try { files.Add(new JsonObject { ["ref"] = await Task.Run(() => e.Store.Media.ImportMedia(f)), ["name"] = Path.GetFileNameWithoutExtension(f) }); } catch (Exception x) when (x is IOException or InvalidDataException or UnauthorizedAccessException) { Log.Error("import", x); }
                    Reply("files", ("files", files)); break;
                }
            case "pickText":
                {
                    var d = new Microsoft.Win32.OpenFileDialog { Filter = "WebVTT|*.vtt" }; Reply("text", ("text", d.ShowDialog(w) == true ? await Task.Run(() => TableReader.ReadText(File.ReadAllBytes(d.FileName))) : null)); break;
                }
            case "saveText": case "saveWav":
                {
                    var wav = (string?)m["type"] == "saveWav"; var d = new Microsoft.Win32.SaveFileDialog { FileName = ModulePublisher.SafeName(Path.GetFileNameWithoutExtension((string?)m["name"] ?? "voix")) + (wav ? ".wav" : ".vtt"), Filter = wav ? "WAV|*.wav" : "WebVTT|*.vtt" }; if (d.ShowDialog(w) != true) break;
                    if (wav) await File.WriteAllBytesAsync(d.FileName, Data()); else await File.WriteAllTextAsync(d.FileName, (string?)m["text"] ?? "", new UTF8Encoding(false)); break;
                }
            case "tts":
                try { var a = new JsonArray(); foreach (var x in (m["ssml"] as JsonArray) ?? new()) a.Add(System.Convert.ToBase64String(await Speech.Wav((string?)m["voice"] ?? "", (string)x!, _cts.Token))); Reply("tts", ("data", a)); }
                catch (Exception x) when (x is not OperationCanceledException) { Log.Error("synthèse", x); Reply("tts", ("error", x.Message)); }
                break;
            case "openVoices": Native.Open("ms-settings:speech"); break;
            case "dict": if (m["terms"] is JsonArray t) NarrationStore.SaveTerms(TermsFile, t); break;
            case "close":
                e.Asked = false; if ((string?)m["answer"] is "discard" or "done") { e.Closing = true; w.Close(); }
                break;
        }
    }

    private async Task WriteNotes(JsonObject? notes)
    {
        if (notes == null || _link == null) return; var done = false;
        foreach (var (key, v) in notes) if (long.TryParse(key.TrimStart('s'), out var id) && (string?)v is { } text) { var r = await _link.Gateway.SetNotesAsync(id, text.Replace("\n", "\r"), _cts.Token); if (r.Status == WriteStatus.Refused) _narration?.Window.Post(new JsonObject { ["type"] = "notice", ["text"] = _s["narration.notesRefused"] }); else done = true; }
        if (done) _conv = null;
    }

    private void NarrationClosing(NarrationEditing e, CancelEventArgs a)
    {
        if (!e.Dirty || e.Closing) return; a.Cancel = true;
        if (!e.Asked) { e.Asked = true; e.Window.Post(new JsonObject { ["type"] = "askClose" }); return; }
        SaveNarrationDraft();                                                                       // seconde demande : rien n'est perdu
    }

    /// <summary>Présentation fermée pendant l'édition : brouillon gardé dans le projet ; les pistes manquantes seront calculées à la prochaine ouverture.</summary>
    private void SaveNarrationDraft()
    {
        if (_narration is not { } e) return;
        if (e is { Dirty: true, Draft: { } d }) Guard("brouillon de narration", () => e.Store.Save(d));
        e.Closing = true; e.Window.Close(); _narration = null;
    }
}
