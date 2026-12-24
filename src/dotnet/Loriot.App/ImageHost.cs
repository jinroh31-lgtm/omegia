using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json.Nodes;
using Loriot.App.Ai;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;

namespace Loriot.App;

/// <summary>Création d'images (F-163), onglet « Images » de l'assistant : sur l'ordinateur ou par un service choisi ; rien n'entre dans la présentation sans un clic.</summary>
internal sealed partial class AppHost
{
    private readonly ModelStore _painter = new(Path.Combine(AppPaths.Root, "modeles-images")); private bool PainterReady => Painter.Files.All(_painter.Has);
    private static readonly HashSet<string> ImageMessages = new() { "imgState", "imgGet", "imgForget", "imgSettings", "imgMake", "imgInsert", "imgSave" };
    private static ProcessStartInfo PainterProcess() => new(Environment.ProcessPath!, "--peindre");
    /// <summary>`Eapsilon.exe --peindre` : processus de calcul, piloté par l'application (voir Painter.Work).</summary>
    internal static int PaintWorker() { var i = new StreamReader(Console.OpenStandardInput(), new System.Text.UTF8Encoding(false)); var o = new StreamWriter(Console.OpenStandardOutput(), new System.Text.UTF8Encoding(false)); return Painter.Work(Path.Combine(AppPaths.Root, "modeles-images"), i, o, Path.Combine(AppContext.BaseDirectory, "stable-diffusion.dll")); }

    private JsonObject ImageState() { var v = Native.GraphicsMemory(); return new() { ["type"] = "images", ["settings"] = _ai.Images.ToJson(), ["host"] = _ai.Images.Host, ["hasKey"] = _ai.Images.Host.Length > 0 && _secrets.Get(_ai.Images.SecretName) != null, ["service"] = AiSettings.Presets.First(p => p.Id == "openai").Url, ["model"] = Painter.Model, ["here"] = PainterReady, ["size"] = Painter.Size, ["got"] = _painter.Got(Painter.Files), ["translator"] = _ai.OnThisComputer ? _ai.Model : null, ["gpu"] = v >= Painter.Vram, ["vram"] = v }; }

    /// <summary>Description en anglais, par le moteur de texte s'il est sur cet ordinateur ; sinon, ou s'il échoue, la description telle quelle.</summary>
    private async Task<string> Depicted(string prompt, CancellationToken ct)
    {
        if (!_ai.OnThisComputer) return prompt;
        using var e = new AiClient(_ai, _secrets.Get(_ai.SecretName), _aiLog); using var c = CancellationTokenSource.CreateLinkedTokenSource(ct); c.CancelAfter(TimeSpan.FromSeconds(90));
        try { var x = await AiTasks.Depict(e, prompt, c.Token); await e.Unload(ct); return x; }
        catch (Exception x) when (x is AiException || x is OperationCanceledException && !ct.IsCancellationRequested) { Log.Error("traduction de la description", x); return prompt; }
    }

    private async Task ImageMessage(WebWindow w, JsonObject m, string dir)
    {
        void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); } string? Made() => (string?)m["file"] is { } f && f == Path.GetFileName(f) && File.Exists(Path.Combine(dir, f)) ? Path.Combine(dir, f) : null;
        switch ((string?)m["type"])
        {
            case "imgState": w.Post(ImageState()); break;
            case "imgForget": try { _painter.Remove(Painter.Files); } catch (IOException e) { Log.Error("modèle d'images", e); } w.Post(ImageState()); Re(new() { ["ok"] = true }); break;
            case "imgSettings":
                {
                    var n = ImageSettings.From(m["settings"] as JsonObject); if (n.Problem() is { } bad) { Re(new() { ["error"] = _s["ai.e." + bad, ("d", ""), ("host", n.Host), ("model", n.Model)] }); break; }
                    _ai.Images = n; if ((string?)m["key"] is { } key && n.Host.Length > 0) _secrets.Set(n.SecretName, key.Trim()); _ai.Save(AppPaths.Root); PostAiState(); w.Post(ImageState()); Re(new() { ["ok"] = true }); break;
                }
            case "imgGet":
                await ImageRun(w, m, async ct =>
                {
                    try { await Task.Run(() => _painter.Get(Painter.Files, n => w.Post(new JsonObject { ["type"] = "imgP", ["k"] = n / (double)Painter.Size }), ct)); }
                    catch (Exception e) when (e is HttpRequestException or TimeoutException) { Log.Error("modèle d'images", e); return new() { ["error"] = _s["img.net"] }; }
                    catch (InvalidDataException e) { Log.Error("modèle d'images", e); return new() { ["error"] = _s["speech.hash"] }; }
                    catch (IOException e) { Log.Error("modèle d'images", e); return new() { ["error"] = _s["speech.disk"] }; }
                    finally { w.Post(ImageState()); } return new() { ["ok"] = true };
                }); break;
            case "imgMake":
                await ImageRun(w, m, async ct =>
                {
                    var prompt = ((string?)m["prompt"] ?? "").Trim(); if (prompt.Length is 0 or > 4000) throw new AiException(prompt.Length == 0 ? "empty" : "tooLong"); var shape = (string?)m["shape"] ?? "wide"; var style = (string?)m["style"] ?? "none"; var full = Painter.Full(prompt, style); string? sent = null; Directory.CreateDirectory(dir); w.Map("import", dir); var name = "image-" + Guid.NewGuid().ToString("N")[..10]; var watch = Stopwatch.StartNew(); byte[] b; string from; long? seed = null;
                    if (_ai.Images.Mode == "local")
                    {
                        if (!PainterReady) throw new AiException("noPainter"); seed = Random.Shared.NextInt64(1, int.MaxValue); var (W, H) = Painter.Shapes.GetValueOrDefault(shape, (1024, 576)); var file = Path.Combine(dir, name + ".png"); w.Post(new JsonObject { ["type"] = "imgP", ["k"] = 0 }); sent = await Depicted(prompt, ct); full = Painter.Full(sent, style); await Painter.Run(PainterProcess(), new(full, W, H, seed.Value, file), s => w.Post(new JsonObject { ["type"] = "imgP", ["k"] = s / (double)Painter.Steps }), ct); b = await File.ReadAllBytesAsync(file, ct); from = Painter.Model;
                    }
                    else if (_ai.Images.Mode == "service") { b = await new ImageClient(_ai.Images, _secrets.Get(_ai.Images.SecretName), _aiLog).Make(full, shape, (bool?)m["clear"] == true, ct); from = _ai.Images.Model; await File.WriteAllBytesAsync(Path.Combine(dir, name + ImageClient.Ext(b)), b, ct); }
                    else throw new AiException("none");
                    var (iw, ih) = ImageClient.SizeOf(b); return new() { ["file"] = name + ImageClient.Ext(b), ["src"] = "/import/" + name + ImageClient.Ext(b), ["w"] = iw, ["h"] = ih, ["ms"] = watch.ElapsedMilliseconds, ["engine"] = from, ["where"] = _ai.Images.Mode == "local" ? "local" : _ai.Images.Host, ["seed"] = seed, ["sent"] = sent == prompt ? null : sent };
                }); break;
            case "imgInsert":
                {
                    if (_session == null && !await Need()) { Re(new() { ["error"] = NeedReason() }); break; } if (_session is not { } s || _link is not { } l || s.ReadOnly) { Re(new() { ["error"] = _s["error.noHost"] }); break; } if (Made() is not { } file) { Re(new() { ["error"] = _s["ai.e.noImage"] }); break; }
                    var sl = l.Tracker.Selection.FirstOrDefault(); if (sl <= 0) { Re(new() { ["error"] = _s["quiz.noSlide"] }); break; } var (r, shape) = await l.Gateway.InsertPictureAsync(sl, file, ((string?)m["alt"] ?? "").Trim(), _cts.Token); if (r.Status != WriteStatus.Written) { Re(new() { ["error"] = _s["img.refused", ("e", r.Reason ?? "")] }); break; }
                    // Provenance (F-163) : gardée dans le projet, jamais publiée.
                    if (s.Document.Course["aiImages"] is not JsonArray list) s.Document.Course["aiImages"] = list = new JsonArray(); list.Add(new JsonObject { ["date"] = DateTime.Now.ToString("s"), ["slide"] = ProjectDocument.SlideKey(sl), ["shape"] = shape, ["engine"] = (string?)m["engine"], ["where"] = (string?)m["where"], ["prompt"] = (string?)m["prompt"], ["sent"] = (string?)m["sent"], ["style"] = (string?)m["style"], ["seed"] = m["seed"]?.DeepClone(), ["sha256"] = System.Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(file))).ToLowerInvariant() });
                    _conv = null; s.Save(); Post("preview", new JsonObject { ["type"] = "stale" }); Re(new() { ["slide"] = SlideNumber(ProjectDocument.SlideKey(sl)) }); break;
                }
            case "imgSave":
                {
                    if (Made() is not { } file) { Re(new() { ["error"] = _s["ai.e.noImage"] }); break; } var x = Path.GetExtension(file); var d = new Microsoft.Win32.SaveFileDialog { FileName = "image" + x, Filter = "Image|*" + x, DefaultExt = x }; if (d.ShowDialog(w) != true) { Re(new() { ["stopped"] = true }); break; }
                    try { File.Copy(file, d.FileName, true); Re(new() { ["ok"] = true }); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Log.Error("image", e); Re(new() { ["error"] = _s["speech.disk"] }); } break;
                }
        }
    }
    private async Task ImageRun(WebWindow w, JsonObject m, Func<CancellationToken, Task<JsonObject>> work)
    {
        void Re(JsonObject o) { o["type"] = "r"; o["id"] = m["id"]?.DeepClone(); w.Post(o); } if (_asking.ContainsKey(w)) { Re(new() { ["error"] = _s["ai.e.already"] }); return; }
        var c = CancellationTokenSource.CreateLinkedTokenSource(_cts.Token); _asking[w] = c; void Stop(object? s, EventArgs e) => c.Cancel(); w.Closed += Stop;
        try { Re(await work(c.Token)); }
        catch (OperationCanceledException) { Re(new() { ["stopped"] = true }); }
        catch (AiException e) { Re(new() { ["error"] = _s["ai.e." + e.Code, ("d", e.Detail), ("host", _ai.Images.Host), ("model", _ai.Images.Model)] }); }
        catch (Exception e) when (e is not OutOfMemoryException) { Log.Error("images", e); Re(new() { ["error"] = _s["error.generic", ("e", e.GetType().Name)] }); }
        finally { _asking.Remove(w); w.Closed -= Stop; c.Dispose(); }
    }

    /// <summary>`Eapsilon.exe --diagnostic-image &lt;dossier&gt; &lt;description&gt;` : une image par le moteur local ; ne télécharge rien.</summary>
    internal async void DiagnosePicture(string folder, string prompt)
    {
        Directory.CreateDirectory(folder); var o = new List<string> { $"mémoire graphique : {Native.GraphicsMemory() / 1e9:0.0} Go", $"modèle présent : {PainterReady}" };
        try { var t = Stopwatch.StartNew(); var said = await Depicted(prompt, _cts.Token); o.Add($"{t.Elapsed.TotalSeconds:0.0} s : description transmise : {said}"); await Painter.Run(PainterProcess(), new(Painter.Full(said, "flat"), 1024, 576, 7, Path.Combine(Path.GetFullPath(folder), "image.png")), s => o.Add($"{t.Elapsed.TotalSeconds:0.0} s : étape {s}"), _cts.Token); o.Add($"{t.Elapsed.TotalSeconds:0.0} s : terminé"); }
        catch (Exception e) when (e is not OutOfMemoryException) { o.Add("ERREUR " + e); }
        File.WriteAllLines(Path.Combine(folder, "image.txt"), o); System.Windows.Application.Current.Shutdown();
    }
}
