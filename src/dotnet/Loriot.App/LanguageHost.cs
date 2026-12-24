using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Cours multilingue (F-156) : choix des versions dans « Publier » et conversion des présentations des autres langues, lues sur une copie.</summary>
internal sealed partial class AppHost
{
    private readonly Dictionary<string, (long Size, DateTime At, ConversionOutput Conv)> _versions = new(StringComparer.OrdinalIgnoreCase);

    private void PostVersions(ProjectSession s) => Post("publish", VersionsMessage(s));
    private JsonObject VersionsMessage(ProjectSession s) => new() { ["type"] = "versions", ["main"] = _s["publish.mainLang", ("lang", LanguagePack.NativeName((string?)s.Document.Course["lang"] ?? "fr"))], ["list"] = LanguageVersions.Json(LanguageVersions.List(s.PresentationPath, s.Document)) };

    /// <summary>Protection et filigrane (F-144) : réglages gardés dans le projet ; le mot de passe n'y est jamais écrit, seulement la clé qui en est tirée.</summary>
    private void ChangeProtection(ProjectSession s, Window w, JsonObject m)
    {
        switch ((string?)m["type"])
        {
            case "password": Protection.SetPassword(s.Document, (string?)m["value"]); break;
            case "protect": ProtectionSettings.Set(s.Document, m); break;
            case "pickMark": { var d = new Microsoft.Win32.OpenFileDialog { Filter = "Images|*.png;*.jpg;*.jpeg;*.svg;*.webp;*.gif" }; if (d.ShowDialog(w) != true) return; ProtectionSettings.SetMark(s.Document, s.DataDir, d.FileName); break; }
        }
        s.Save(); Post("publish", ProtectionSettings.State(s.Document));
    }

    private void ChangeVersions(ProjectSession s, Window w, JsonObject m)
    {
        var file = (string?)m["file"]; var on = (bool?)m["on"] ?? true;
        if ((string?)m["type"] == "addVersion") { var d = new Microsoft.Win32.OpenFileDialog { Title = _s["publish.pickVersion"], Filter = "PowerPoint|*.pptx", InitialDirectory = Path.GetDirectoryName(s.PresentationPath) }; if (d.ShowDialog(w) != true) return; file = d.FileName; }
        if (file == null || string.Equals(Path.GetFullPath(file), Path.GetFullPath(s.PresentationPath), StringComparison.OrdinalIgnoreCase)) return; LanguageVersions.Set(s.PresentationPath, s.Document, file, on); s.Save(); PostVersions(s);
    }

    private async Task<IReadOnlyList<CourseVersion>> LoadVersions(string presentation, ProjectDocument course, CancellationToken ct)
    {
        var res = new List<CourseVersion>();
        foreach (var v in LanguageVersions.List(presentation, course).Where(v => v.On))
        {
            var name = Path.GetFileName(v.File); if (v.Problem == "sameLang") throw new PublishRefusedException("sameLanguage", v.Lang ?? "");
            if (v.Problem != null || LanguageVersions.Read(v.File) is not { } doc) throw new PublishRefusedException("version", _s["publish.versionBad", ("file", name), ("e", _s["error.missingFile"])]);
            Post("publish", new JsonObject { ["type"] = "notice", ["text"] = _s["publish.preparing", ("lang", v.Name)] });
            var i = new FileInfo(v.File); ConversionOutput conv;
            if (_versions.TryGetValue(v.File, out var c) && c.Size == i.Length && c.At == i.LastWriteTimeUtc) conv = c.Conv;
            else
                try { conv = await Task.Run(() => ConvertVersion(v.File, doc.ProjectId), ct); _versions[v.File] = (i.Length, i.LastWriteTimeUtc, conv); }
                catch (Exception e) when (e is not OperationCanceledException and not PublishRefusedException) { Log.Error("langue", e); throw new PublishRefusedException("version", _s["publish.versionBad", ("file", name), ("e", e.Message)]); }
            doc.SyncSlideOrder(conv.Typed.Slides.Select(x => long.Parse(x.Key[1..], System.Globalization.CultureInfo.InvariantCulture)).ToList());
            res.Add(new CourseVersion(conv.Model, doc, ConversionPipeline.Scene(conv), ProjectStore.DataDirFor(v.File), Path.GetDirectoryName(v.File)));
        }
        return res;
    }

    private ConversionOutput ConvertVersion(string file, string projectId)
    {
        var pipe = new ConversionPipeline(Path.Combine(AppPaths.Bin, "tables", "presets.csv"), AppPaths.Cache); var copy = Path.Combine(pipe.CacheDir(projectId), "langue.pptx");
        if (!ConversionPipeline.TryCopyFromDisk(file, copy, true, new SystemAttributesProbe())) throw new PublishRefusedException("version", _s["publish.versionCloud", ("file", Path.GetFileName(file))]);
        try { return pipe.Run(copy, projectId, ReadHidden(copy)); } finally { try { File.Delete(copy); } catch (IOException) { } }
    }

    /// <summary>`Eapsilon.exe --diagnostic-langues &lt;présentation&gt; &lt;dossier&gt; [autres présentations]` : module SCORM 1.2 multilingue, sans question ; les projets ne sont pas modifiés.</summary>
    public void DiagnoseLanguages(string file, string dir, IReadOnlyList<string> others) => _ = Task.Run(async () =>
    {
        dir = Path.GetFullPath(dir); file = Path.GetFullPath(file); Directory.CreateDirectory(dir); var clock = System.Diagnostics.Stopwatch.StartNew(); var o = new JsonObject();
        static int Lines(JsonNode? n) => n switch { JsonObject x => (x["layout"] is JsonObject l && (string?)l["source"] == "host" ? (l["lines"] as JsonArray)?.Count ?? 0 : 0) + x.Sum(k => Lines(k.Value)), JsonArray a => a.Sum(Lines), _ => 0 };
        try
        {
            var doc = LanguageVersions.Read(file) ?? throw new InvalidDataException("projet absent"); o["proposees"] = LanguageVersions.Json(LanguageVersions.List(file, doc)); foreach (var x in others) LanguageVersions.Set(file, doc, Path.GetFullPath(x), true);
            var main = ConvertVersion(file, doc.ProjectId); var v = await LoadVersions(file, doc, _cts.Token);
            var r = new ModulePublisher(ConversionPipeline.Scene(main)).Publish(main.Model, doc, new PublishOptions { OutputDir = Path.Combine(dir, "module"), RuntimeDir = AppPaths.Web("player-runtime"), Lms = Loriot.Publish.Scorm.LmsTarget.Scorm12, PresentationDir = Path.GetDirectoryName(file), ContentDir = ProjectStore.DataDirFor(file), Versions = v });
            o["lignes"] = new JsonArray(v.Select(x => x.Model).Prepend(main.Model).Select(m => (JsonNode)Lines(m)).ToArray()); o["paquet"] = r.ZipPath; o["octets"] = r.Bytes; o["manifeste"] = new JsonArray(Loriot.Publish.Scorm.ScormValidator.Validate(r.ModuleDir, Loriot.Publish.Scorm.LmsTarget.Scorm12).Select(e => (JsonNode)e).ToArray()); o["notes"] = new JsonArray(r.Notes.Select(e => (JsonNode)e).ToArray());
        }
        catch (Exception e) { Log.Error("langues", e); o["erreur"] = e.ToString(); }
        o["secondes"] = clock.Elapsed.TotalSeconds; File.WriteAllText(Path.Combine(dir, "langues.json"), o.ToJsonString()); _wpf.Dispatcher.Invoke(() => _wpf.Shutdown());
    });

    /// <summary>Lignes de texte et ordre des effets vus par PowerPoint, lus sur la copie ouverte sans fenêtre ; null si PowerPoint ne répond pas (le fichier seul suffit, avec des coupures de ligne estimées).</summary>
    private OmSnapshot? ReadHidden(string copy)
    {
        OmSnapshot? res = null; var th = new Thread(() =>
        {
            try
            {
                MessageFilter.Register(); var had = System.Diagnostics.Process.GetProcessesByName("POWERPNT").Length > 0; if (Type.GetTypeFromProgID("PowerPoint.Application") is not { } t) return; dynamic a = Activator.CreateInstance(t)!; int security = a.AutomationSecurity;
                try { a.AutomationSecurity = 3; dynamic p = a.Presentations.Open(copy, -1, 0, 0); try { res = new OmReader(new ReflectionComInvoker()).Read((object)a, (object)p, null, _cts.Token); } finally { p.Saved = -1; p.Close(); } }
                finally { try { a.AutomationSecurity = security; if (!had && (int)a.Presentations.Count == 0) a.Quit(); } catch (System.Runtime.InteropServices.COMException) { } }
            }
            catch (Exception e) { Log.Error("langue, lecture par PowerPoint", e); }
        }) { IsBackground = true }; th.SetApartmentState(ApartmentState.STA); th.Start(); if (!th.Join(TimeSpan.FromMinutes(3))) Log.Error("langue, lecture par PowerPoint", new TimeoutException()); return res;
    }
}
