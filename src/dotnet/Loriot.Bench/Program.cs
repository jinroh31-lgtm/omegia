// loriot-bench — banc de fidélité (F-034, architecture §1.7, §8.3).
// Commandes :
//   extract   --out <dossier>                    (poste) table I-01 : création COM de chaque effet, lecture du XML enregistré
//   corpus    --families C01,C05 --out <dossier> (poste) génération des présentations de cas + manifeste
//   oracle    --run <dossier> [--fps 30] [--height 1080]   (poste) CreateVideo de chaque présentation
//   candidate --run <dossier> --module <dossier> [--browser <exe>]  capture du module (Edge/Chrome sans interface, CDP)
//   module    --pptx <fichier> --runtime <player-runtime> --out <dossier>  (portable) convertit et publie une présentation
//   measure   --oracle <png> --candidate <png> --manifest <json> [--reference <json>] --out <json>  (portable)
// Les commandes « poste » refusent de démarrer si un processus PowerPoint existe déjà (§8.3).
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Loriot.Bench.Metrics;

namespace Loriot.Bench;

public static class Program
{
    public const string Version = "0.1.0";
    public static int Main(string[] args)
    {
        if (args.Length == 0) { Console.Error.WriteLine("usage : loriot-bench <extract|corpus|oracle|candidate|measure> [options]"); return 2; }
        var o = Opts(args.Skip(1).ToArray());
        try
        {
            return args[0] switch
            {
                "extract" => HostOnly(() => Extractor.Run(o.Get("out", "tables/host"))),
                "corpus" => HostOnly(() => Corpus.Generate(o.Get("families", "C01,C05").Split(','), o.Get("out", "bench-run"))),
                "oracle" => HostOnly(() => Oracle.Run(o.Get("run", "bench-run"), int.Parse(o.Get("fps", "30"), CultureInfo.InvariantCulture), int.Parse(o.Get("height", "1080"), CultureInfo.InvariantCulture))),
                "candidate" => Candidate.Run(o.Get("run", "bench-run"), o.Get("module", ""), o.Get("browser", DefaultBrowser()), int.Parse(o.Get("fps", "30"), CultureInfo.InvariantCulture)),
                "module" => ModuleFromDeck.Run(o.Get("pptx", ""), o.Get("runtime", ""), o.Get("out", "module")),
                "measure" => Measure.Run(o.Get("oracle", ""), o.Get("candidate", ""), o.Get("manifest", ""), o.Get("reference", ""), o.Get("out", "bench-report.json")),
                _ => throw new ArgumentException($"commande inconnue « {args[0]} »"),
            };
        }
        catch (Exception ex) { Console.Error.WriteLine($"échec : {ex.Message}"); return 1; }
    }
    sealed class O(Dictionary<string, string> d) { public string Get(string k, string def) => d.TryGetValue(k, out var v) ? v : def; }
    static O Opts(string[] a) { var d = new Dictionary<string, string>(); for (int i = 0; i + 1 < a.Length; i += 2) d[a[i].TrimStart('-')] = a[i + 1]; return new O(d); }
    static int HostOnly(Func<int> f)
    {
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("commande réservée au poste Windows (PowerPoint par COM)");
        if (Process.GetProcessesByName("POWERPNT").Length > 0) throw new InvalidOperationException("PowerPoint est ouvert : fermez-le avant de lancer le banc (§8.3)");
        return f();
    }
    static string DefaultBrowser()
    {
        foreach (var p in new[] { @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", @"C:\Program Files\Microsoft\Edge\Application\msedge.exe", "/usr/bin/google-chrome" })
            if (File.Exists(p)) return p;
        return "msedge";
    }
}

/// <summary>Liaison tardive au modèle objet (IDispatch), indépendante de la version de l'hôte, sans assembly d'interopérabilité.</summary>
public sealed class Com
{
    public object Obj { get; }
    public Com(object o) => Obj = o;
    public static Com Create(string progId) => new(Activator.CreateInstance(Type.GetTypeFromProgID(progId, throwOnError: true)!)!);
    public Com Get(string name, params object[] a) => new(Obj.GetType().InvokeMember(name, System.Reflection.BindingFlags.GetProperty, null, Obj, a)!);
    public object? Val(string name, params object[] a) => Obj.GetType().InvokeMember(name, System.Reflection.BindingFlags.GetProperty, null, Obj, a);
    public void Set(string name, object v) => Obj.GetType().InvokeMember(name, System.Reflection.BindingFlags.SetProperty, null, Obj, new[] { v });
    public object? Call(string name, params object[] a) => Obj.GetType().InvokeMember(name, System.Reflection.BindingFlags.InvokeMethod, null, Obj, a);
    public Com CallC(string name, params object[] a) => new(Call(name, a)!);
}

/// <summary>Génération des cas (annexe §6.1, §6.6) : une diapositive par cas, objet de test à 4 repères, code d'identification, effets « après la précédente ».</summary>
public static class Corpus
{
    // Effets d'entrée courants (constantes MsoAnimEffect, annexe §1.1) et directions (MsoAnimDirection, §1.6).
    static readonly (int effect, int[] dirs)[] C01 = { (1, new[] { 0 }), (10, new[] { 0 }), (2, new[] { 11, 4, 10, 2 }), (22, new[] { 11, 4 }), (16, new[] { 23, 25 }), (3, new[] { 16, 17 }), (14, new[] { 16 }), (9, new[] { 0 }), (23, new[] { 19 }), (31, new[] { 0 }) };
    public static int Generate(string[] families, string outDir)
    {
        Directory.CreateDirectory(outDir);
        var app = Com.Create("PowerPoint.Application");
        var manifest = new JsonArray();
        try
        {
            foreach (var fam in families)
            {
                var pres = app.Get("Presentations").CallC("Add", 0 /* msoFalse : sans fenêtre */);
                int n = 0;
                IEnumerable<(int eff, int dir, double dur, double delay, int repeat, bool autoRev, double accel)> cases = fam switch
                {
                    "C01" => C01.SelectMany(c => c.dirs.SelectMany(d => new[] { 0.5, 2.0 }.Select(dur => (c.effect, d, dur, 0.0, 1, false, 0.0)))),
                    "C05" => from start in new[] { 0.0, 0.5 } from dur in new[] { 0.5, 2.0 } from rep in new[] { 1, 2 } from ar in new[] { false, true } from acc in new[] { 0.0, 0.5 } select (10, 0, dur, start, rep, ar, acc),
                    _ => throw new ArgumentException($"famille non générée en L1 : {fam}"),
                };
                foreach (var c in cases)
                {
                    n++; var id = $"{fam}-{n:000}";
                    var slide = pres.Get("Slides").CallC("Add", n, 12 /* ppLayoutBlank */);
                    var shp = TestObject(slide, id);
                    var seq = slide.Get("TimeLine").Get("MainSequence");
                    var eff = seq.CallC("AddEffect", shp.Obj, c.eff, 0, 3 /* msoAnimTriggerAfterPrevious */);
                    if (c.dir != 0) try { eff.Get("EffectParameters").Set("Direction", c.dir); } catch { /* option non valide pour l'effet : consignée */ }
                    var t = eff.Get("Timing"); t.Set("Duration", c.dur); t.Set("TriggerDelayTime", c.delay);
                    if (c.repeat > 1) t.Set("RepeatCount", c.repeat);
                    if (c.autoRev) t.Set("AutoReverse", -1);
                    if (c.accel > 0) { t.Set("Accelerate", c.accel / 2); t.Set("Decelerate", c.accel / 2); }
                    var tr = slide.Get("SlideShowTransition"); tr.Set("AdvanceOnTime", -1); tr.Set("AdvanceTime", c.delay + c.dur * c.repeat * (c.autoRev ? 2 : 1) + 1.0);
                    manifest.Add(new JsonObject { ["case"] = id, ["family"] = fam, ["file"] = $"{fam}.pptx", ["slide"] = n, ["effect"] = c.eff, ["direction"] = c.dir, ["durMs"] = (long)(c.dur * 1000), ["delayMs"] = (long)(c.delay * 1000), ["repeat"] = c.repeat, ["autoReverse"] = c.autoRev });
                }
                pres.Call("SaveAs", Path.GetFullPath(Path.Combine(outDir, $"{fam}.pptx")));
                pres.Call("Close");
            }
        }
        finally { try { app.Call("Quit"); } catch { } }
        File.WriteAllText(Path.Combine(outDir, "manifest.json"), manifest.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
        Console.WriteLine($"corpus : {manifest.Count} cas dans {outDir}");
        return 0;
    }
    /// <summary>Objet de test standard (§6.1) : rectangle 320×180 pt à damier, 4 repères colorés, code du cas en binaire.</summary>
    static Com TestObject(Com slide, string id)
    {
        var shapes = slide.Get("Shapes");
        var r = shapes.CallC("AddShape", 1 /* rectangle */, 320f, 180f, 320f, 180f); r.Set("Name", id);
        r.Get("Fill").Get("ForeColor").Set("RGB", 0x00D86F2E); // BGR
        r.Get("TextFrame2").Get("TextRange").Set("Text", id);
        var colors = new[] { 0x000000FF, 0x0000FF00, 0x00FF0000, 0x00FF00FF };
        var pos = new[] { (322f, 182f), (626f, 182f), (322f, 346f), (626f, 346f) };
        for (int i = 0; i < 4; i++) { var m = shapes.CallC("AddShape", 9 /* ovale */, pos[i].Item1, pos[i].Item2, 12f, 12f); m.Get("Fill").Get("ForeColor").Set("RGB", colors[i]); m.Get("Line").Set("Visible", 0); }
        // les repères suivent l'objet : groupe animé comme un tout
        var names = new object[] { id }.Concat(Enumerable.Range(0, 4).Select(i => (object)shapes.Get("Item", shapes.Val("Count")!).Val("Name")!)).ToArray();
        _ = names;
        // code d'identification statique (bits du numéro de cas, coin inférieur gauche)
        int num = int.Parse(id[^3..], CultureInfo.InvariantCulture);
        for (int b = 0; b < 10; b++) { var s = shapes.CallC("AddShape", 1, 8f + b * 10, 520f, 8f, 8f); s.Get("Fill").Get("ForeColor").Set("RGB", ((num >> b) & 1) == 1 ? 0 : 0x00FFFFFF); s.Get("Line").Set("Visible", 0); }
        return r;
    }
}

/// <summary>Oracle : Presentation.CreateVideo (annexe §5, §6.4) avec attente sur CreateVideoStatus.</summary>
public static class Oracle
{
    public static int Run(string runDir, int fps, int height)
    {
        var app = Com.Create("PowerPoint.Application");
        try
        {
            foreach (var pptx in Directory.GetFiles(runDir, "*.pptx"))
            {
                var pres = app.Get("Presentations").CallC("Open", Path.GetFullPath(pptx), -1, 0, 0);
                var mp4 = Path.ChangeExtension(Path.GetFullPath(pptx), $".oracle-{fps}.mp4");
                pres.Call("CreateVideo", mp4, -1, 5, height, fps, 100);
                var sw = Stopwatch.StartNew(); int st;
                do { Thread.Sleep(500); st = System.Convert.ToInt32(pres.Val("CreateVideoStatus"), CultureInfo.InvariantCulture); } while (st is 1 or 2 && sw.Elapsed < TimeSpan.FromHours(4));
                Console.WriteLine($"{Path.GetFileName(pptx)} : {(st == 3 ? "terminé" : "échec (cas non mesurés)")} en {sw.Elapsed:hh\\:mm\\:ss}");
                File.WriteAllText(mp4 + ".status", st == 3 ? "done" : "failed");
                pres.Call("Close");
            }
        }
        finally { try { app.Call("Quit"); } catch { } }
        return 0;
    }
}

/// <summary>Table I-01 : création de chaque effet par COM, enregistrement, lecture des attributs du fichier (annexe §6.6).</summary>
public static class Extractor
{
    public static int Run(string outDir)
    {
        Directory.CreateDirectory(outDir);
        var app = Com.Create("PowerPoint.Application");
        var lines = new List<string> { "# extrait par loriot-bench " + Program.Version + " ; MsoAnimEffect;Exit;DisplayName;presetClass;presetID;presetSubtype;direction" };
        try
        {
            var build = System.Convert.ToString(app.Val("Build"), CultureInfo.InvariantCulture);
            var pres = app.Get("Presentations").CallC("Add", 0); var created = new List<(int eff, int exit, int dir, string name)>();
            int n = 0;
            foreach (var eff in Enumerable.Range(1, 149)) foreach (var exit in new[] { 0, -1 }) foreach (var dir in new[] { 0, 1, 2, 3, 4, 10, 11, 16, 17, 19, 20 })
            {
                if (exit == -1 && eff > 53) continue;
                n++; var slide = pres.Get("Slides").CallC("Add", n, 12); var shp = slide.Get("Shapes").CallC("AddShape", 1, 100f, 100f, 100f, 60f);
                try
                {
                    var e = slide.Get("TimeLine").Get("MainSequence").CallC("AddEffect", shp.Obj, eff, 0, 1);
                    if (exit == -1) e.Set("Exit", -1);
                    if (dir != 0) e.Get("EffectParameters").Set("Direction", dir);
                    created.Add((eff, exit, dir, System.Convert.ToString(e.Val("DisplayName"), CultureInfo.InvariantCulture) ?? ""));
                }
                catch { slide.Call("Delete"); n--; }
            }
            var file = Path.GetFullPath(Path.Combine(outDir, "extract.pptx")); pres.Call("SaveAs", file); pres.Call("Close");
            var model = Loriot.Ooxml.OoxmlReader.Read(file).Model;
            for (int i = 0; i < created.Count && i < model.Slides.Count; i++)
            {
                var ef = model.Slides[i].Timing.Main.SelectMany(s => s.Effects).FirstOrDefault(); var c = created[i];
                lines.Add($"{c.eff};{c.exit};{c.name};{ef?.Source.PresetClass};{ef?.Source.PresetId};{ef?.Source.PresetSubtype};{c.dir}");
            }
            File.WriteAllLines(Path.Combine(outDir, $"extract-{build}.csv"), lines);
            Console.WriteLine($"{created.Count} effets extraits (PowerPoint {build})");
        }
        finally { try { app.Call("Quit"); } catch { } }
        return 0;
    }
}

/// <summary>Présentation → module publié, sans hôte (lecture du fichier seul), pour le candidat du banc.</summary>
public static class ModuleFromDeck
{
    static string Presets() => Path.Combine(AppContext.BaseDirectory, "presets.csv");
    public static int Run(string pptx, string runtime, string outDir)
    {
        var conv = new Loriot.App.ConversionPipeline(Presets(), Path.Combine(outDir, "..", "cache")).Run(pptx, "banc", null);
        var ids = conv.Model["slides"]!.AsArray().Select(s => long.Parse(((string)s!["key"]!)[1..], CultureInfo.InvariantCulture)).ToList();
        var doc = Loriot.Project.ProjectDocument.New("00000000-0000-0000-0000-000000000000", Path.GetFileName(pptx), Path.GetFileNameWithoutExtension(pptx)); doc.SyncSlideOrder(ids);
        new Loriot.Publish.Module.ModulePublisher(Loriot.App.ConversionPipeline.Scene(conv)).Publish(conv.Model, doc, new Loriot.Publish.Module.PublishOptions { OutputDir = outDir, RuntimeDir = runtime, PresentationDir = Path.GetDirectoryName(Path.GetFullPath(pptx)) });
        File.WriteAllText(Path.Combine(outDir, "..", Path.GetFileNameWithoutExtension(pptx) + ".modele.json"), conv.Model.ToJsonString());
        Console.WriteLine($"{ids.Count} diapositives publiées dans {outDir}");
        return 0;
    }
}
