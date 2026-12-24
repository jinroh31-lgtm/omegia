using System.IO;
using System.Net.Http;
using System.Text.Json.Nodes;
using Loriot.App.Ui;

namespace Loriot.App;

/// <summary>Transcription locale (F-169), commune aux éditeurs de narration et de vidéo : messages « speech… », une demande à la fois.</summary>
internal sealed partial class AppHost
{
    private readonly Transcriber _speech = new(AppPaths.Root); private CancellationTokenSource? _speaking;
    private static bool IsSpeech(JsonObject m) => ((string?)m["type"] ?? "").StartsWith("speech", StringComparison.Ordinal);

    /// <summary>`Eapsilon.exe --diagnostic-voix &lt;son 16 bits 16 kHz mono .wav&gt; &lt;dossier&gt; [modèle]` : transcrit deux fois, note le texte, les durées et le moteur ; ne télécharge rien.</summary>
    internal async void DiagnoseSpeech(string wav, string folder, string id)
    {
        Directory.CreateDirectory(folder); var o = new List<string>();
        try
        {
            var m = Transcriber.Models.First(x => x.Id == id); if (!_speech.Has(m)) throw new FileNotFoundException("modèle absent : " + _speech.PathOf(m)); var x = Transcriber.Pcm(File.ReadAllBytes(wav)[44..]); o.Add($"son : {x.Length / (double)Transcriber.Rate:0.0} s");
            for (var i = 0; i < 2; i++) { var t = System.Diagnostics.Stopwatch.StartNew(); var l = await _speech.Run(m, x, "fr", null, default); o.Add($"{t.Elapsed.TotalSeconds:0.0} s, moteur {Transcriber.Engine} : {string.Join(" ", l.Select(w => w.Text))}"); }
        }
        catch (Exception e) when (e is not OutOfMemoryException) { o.Add("ERREUR " + e); }
        File.WriteAllLines(Path.Combine(folder, "voix.txt"), o); System.Windows.Application.Current.Shutdown();
    }

    private async Task SpeechMessage(WebWindow w, JsonObject m)
    {
        void Re(JsonObject o) { o["type"] = "speechR"; o["id"] = m["id"]?.DeepClone(); w.Post(o); } var model = Transcriber.Models.FirstOrDefault(x => x.Id == (string?)m["model"]);
        if ((string?)m["type"] == "speechStop") { _speaking?.Cancel(); return; }
        if ((string?)m["type"] == "speechState") { var sec = (double?)m["seconds"] ?? 0; Re(new() { ["lang"] = CourseLang, ["models"] = new JsonArray(Transcriber.Models.Select(x => (JsonNode)new JsonObject { ["id"] = x.Id, ["size"] = x.Size, ["here"] = _speech.Has(x), ["expect"] = Math.Round(_speech.Expected(x, sec)) }).ToArray()) }); return; }
        if (model == null) return; if (_speaking != null) { Re(new() { ["error"] = _s["speech.busy"] }); return; }
        var c = _speaking = CancellationTokenSource.CreateLinkedTokenSource(_cts.Token); void Stop(object? s, EventArgs e) => c.Cancel(); w.Closed += Stop; void Progress(double k) => w.Post(new JsonObject { ["type"] = "speechP", ["k"] = Math.Clamp(k, 0, 1) });
        try
        {
            if ((string?)m["type"] == "speechGet") { await Task.Run(() => _speech.Download(model, n => Progress(n / (double)model.Size), c.Token)); Re(new() { ["ok"] = true }); }
            else if ((string?)m["type"] == "speechRun")
            {
                var x = Transcriber.Pcm(System.Convert.FromBase64String((string?)m["pcm"] ?? "")); var l = await _speech.Run(model, x, (string?)m["lang"] ?? "auto", k => Progress(k / 100.0), c.Token);
                Re(new() { ["words"] = new JsonArray(l.Select(t => (JsonNode)new JsonObject { ["t"] = t.Text, ["s"] = t.Start, ["e"] = t.End }).ToArray()) });
            }
        }
        catch (OperationCanceledException) { Re(new() { ["stopped"] = true }); }
        catch (Exception e) when (e is HttpRequestException or TimeoutException) { Log.Error("modèle de transcription", e); Re(new() { ["error"] = _s["speech.net"] }); }
        catch (InvalidDataException e) { Log.Error("modèle de transcription", e); Re(new() { ["error"] = _s["speech.hash"] }); }
        catch (IOException e) { Log.Error("modèle de transcription", e); Re(new() { ["error"] = _s["speech.disk"] }); }
        catch (Exception e) when (e is not OutOfMemoryException) { Log.Error("transcription", e); Re(new() { ["error"] = _s["error.generic", ("e", e.GetType().Name)] }); }
        finally { _speaking = null; w.Closed -= Stop; c.Dispose(); }
    }
}
