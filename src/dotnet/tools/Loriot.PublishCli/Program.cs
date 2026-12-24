using System.Text.Json.Nodes;
using Loriot.Project;
using Loriot.Publish.Checks;
using Loriot.Publish.Module;
using Loriot.Publish.Scorm;

// omegia-publish --model m.json --project p.json --runtime dir --out dir [--assets map.json] [--lms none|scorm12|scorm2004-2|scorm2004-3|scorm2004-4] [--validate] [--check]
var a = new Dictionary<string, string>();
for (var i = 0; i < args.Length; i++)
    if (args[i].StartsWith("--", StringComparison.Ordinal)) a[args[i][2..]] = i + 1 < args.Length && !args[i + 1].StartsWith("--", StringComparison.Ordinal) ? args[++i] : "true";
string Need(string k) => a.TryGetValue(k, out var v) ? v : throw new ArgumentException("--" + k + " manquant");
// --pptx deck.pptx --presets presets.csv [--fonts dossier] : conversion du fichier seul, sans PowerPoint (cours d'accueil)
Loriot.Convert.ConversionResult? conv = null; if (a.TryGetValue("pptx", out var pptx)) conv = new Loriot.Convert.Converter(Loriot.Convert.PresetTable.Load(Need("presets"))).Convert(Loriot.Ooxml.OoxmlReader.Read(pptx));
var model = conv != null ? JsonNode.Parse(Loriot.Model.ModelJson.Serialize(conv.Model))!.AsObject() : JsonNode.Parse(File.ReadAllText(Need("model")))!.AsObject();
var project = ProjectDocument.Parse(File.ReadAllBytes(Need("project")));
var assetsDir = a.TryGetValue("assets", out var am) ? Path.GetDirectoryName(Path.GetFullPath(am))! : "";
var map = a.ContainsKey("assets") ? JsonNode.Parse(File.ReadAllText(am!))!.AsObject() : new JsonObject();
var lms = (a.TryGetValue("lms", out var l) ? l : "none") switch
{
    "scorm12" => LmsTarget.Scorm12, "xapi" => LmsTarget.Xapi, "cmi5" => LmsTarget.Cmi5, "aicc" => LmsTarget.Aicc, "scorm2004-2" => LmsTarget.Scorm2004Second, "scorm2004-3" => LmsTarget.Scorm2004Third,
    "scorm2004-4" => LmsTarget.Scorm2004Fourth, _ => LmsTarget.None,
};
if (a.ContainsKey("check"))
    foreach (var issue in PrePublishCheck.Run(model, project, new CheckContext { Lms = lms, ContentDir = a.TryGetValue("content", out var held) ? held : null }))
        Console.Error.WriteLine($"{issue.Severity}\t{issue.Slide}\t{issue.Object}\t{issue.Message((string?)project.Course["lang"] ?? "fr")}");
var fonts = a.TryGetValue("fonts", out var fd) ? new Loriot.Publish.Fonts.InstalledFonts(new[] { fd }) : null;
if (conv != null) Console.Error.WriteLine(System.Text.Json.JsonSerializer.Serialize(conv.Report.Summary));
var scene = conv != null ? new Loriot.Publish.Scene.SceneCompiler(id => conv.Assets.TryGetValue(id, out var x) ? new Loriot.Publish.Scene.SceneAsset(x.Data, x.Ext) : null, f => fonts?.Read(f, false, false), (f, b, i) => fonts?.Read(f, b, i)) : new Loriot.Publish.Scene.SceneCompiler(id => (string?)map[id] is { } f && File.Exists(Path.Combine(assetsDir, "assets", f))
    ? new Loriot.Publish.Scene.SceneAsset(File.ReadAllBytes(Path.Combine(assetsDir, "assets", f)), Path.GetExtension(f)) : null);
if (a.TryGetValue("password", out var secret)) Protection.SetPassword(project, secret);
// --versions liste.json : [{ "model": …, "project": …, "content": … }], une entrée par autre langue (F-156)
var versions = a.TryGetValue("versions", out var vf) ? JsonNode.Parse(File.ReadAllText(vf))!.AsArray().Select(v => new CourseVersion(JsonNode.Parse(File.ReadAllText((string)v!["model"]!))!.AsObject(), ProjectDocument.Parse(File.ReadAllBytes((string)v["project"]!)), scene, (string?)v["content"], assetsDir)).ToList() : new List<CourseVersion>();
var r = new ModulePublisher(scene).Publish(model, project, new PublishOptions { Protect = true, Review = a.ContainsKey("review"), Versions = versions, OutputDir = Need("out"), RuntimeDir = Need("runtime"), Lms = lms, PresentationDir = assetsDir, ContentDir = a.TryGetValue("content", out var cd) ? cd : null, ConfirmNonEmpty = a.ContainsKey("force") });
Console.WriteLine($"{r.ModuleDir}\t{r.ZipPath}\t{r.Written} écrits\t{r.Unchanged} inchangés\t{r.Bytes} octets\t{r.Duration.TotalMilliseconds:0} ms");
if (a.ContainsKey("validate") && lms is not (LmsTarget.None or LmsTarget.Aicc) && !ActivityPackage.Is(lms))
{
    var errs = ScormValidator.Validate(r.ModuleDir, lms);
    foreach (var e in errs) Console.Error.WriteLine("manifeste : " + e);
    return errs.Count == 0 ? 0 : 2;
}
return 0;
