using System.IO;
using System.Windows.Controls;
using Loriot.App.Translation;
using Loriot.App.Ui;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Traduction d'un cours (F-155) : export des textes en XLIFF, puis copie du cours dans l'autre langue. Le cours d'origine n'est jamais modifié.</summary>
internal sealed partial class AppHost
{
    private string _trg = "en", _other = ""; private bool _v12, _translating; private readonly List<string> _said = new(); private string? _made;

    private void ShowTranslate()
    {
        var s = _session!; if (_windows.TryGetValue("translate", out var old)) old.Close(); _said.Clear(); _made = null; var src = (string?)s.Document.Course["lang"] ?? "fr"; if (_trg == src) _trg = src == "en" ? "fr" : "en";
        Window("translate", () => new PanelWindow(_s, _s["ribbon.cmdTranslate"], w =>
        {
            w.Heading(_s["tr.step1"]); w.Text(_s["tr.help1", ("lang", LangName(src))]);
            var langs = new[] { "fr", "en", "es", "de", "it", "pt" }.Where(l => l != src).Select(l => (l, LangName(l))).Append(("other", _s["tr.other"])).ToArray(); w.Choice(_s["tr.target"], _trg, langs, v => { _trg = v; w.Refresh(); });
            if (_trg == "other") { TextBox i = w.Input(_s["tr.code"], _other); i.TextChanged += (_, _) => _other = i.Text.Trim(); }
            w.Choice(_s["tr.format"], _v12 ? "1.2" : "2.1", new[] { ("2.1", "XLIFF 2.1"), ("1.2", _s["tr.v12"]) }, v => _v12 = v == "1.2");
            w.Action(_s["tr.export"], () => _ = Run("traduction", () => Exclusive(w, () => ExportTexts(s, w, src))), !_translating);
            w.Heading(_s["tr.ai"]); w.Text(_s["tr.ai.help"]); w.Action(_s["tr.ai.go"], () => Guard("traduction", () => { var trg = _trg == "other" ? _other : _trg; if (!Tag(trg, src)) { _said.Clear(); _said.Add(_s["tr.badCode"]); w.Refresh(); return; } OpenReview(s, src, trg); }), !_translating);
            w.Heading(_s["tr.step2"]); w.Text(_s["tr.help2"]); w.Action(_s["tr.import"], () => _ = Run("traduction", () => Exclusive(w, () => ImportTexts(s, w))), !_translating);
            foreach (var t in _said) w.Text(t); if (_made is { } m) w.Action(_s["tr.open"], () => Guard("ouverture", () => Native.Open(m)));
        }, 660, 680));
    }
    private static bool Tag(string trg, string src) => System.Text.RegularExpressions.Regex.IsMatch(trg, "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$") && !trg.Equals(src, StringComparison.OrdinalIgnoreCase);
    private static string LangName(string tag) { try { return System.Globalization.CultureInfo.GetCultureInfo(tag).NativeName; } catch (System.Globalization.CultureNotFoundException) { return tag; } }
    private async Task Exclusive(PanelWindow w, Func<Task> a) { if (_translating) return; _translating = true; _said.Clear(); _made = null; try { w.Refresh(); await a(); } finally { _translating = false; w.Refresh(); } }

    private async Task ExportTexts(ProjectSession s, PanelWindow w, string src)
    {
        var trg = _trg == "other" ? _other : _trg; if (!Tag(trg, src)) { _said.Add(_s["tr.badCode"]); return; }
        var name = Path.GetFileNameWithoutExtension(s.PresentationPath); var d = new Microsoft.Win32.SaveFileDialog { FileName = $"{name} - {src} vers {trg}.{(_v12 ? "xlf" : "xliff")}", Filter = "XLIFF|*.xliff;*.xlf", InitialDirectory = Path.GetDirectoryName(s.PresentationPath) }; if (d.ShowDialog(w) != true) return;
        s.Save(); var copy = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "traduction.pptx"); await CopyPresentation(s, _link, copy); var v12 = _v12;
        var x = await Task.Run(() => { var e = CourseTexts.Extract(copy, s.DataDir, src); Xliff.Write(d.FileName, s.Document.ProjectId, src, trg, e.Docs, v12); return e; }); try { File.Delete(copy); } catch (IOException) { }
        _said.Add(_s["tr.exported", ("n", x.Docs.Sum(y => y.Units.Count)), ("w", x.Docs.Sum(y => y.Units.Sum(u => Inline.Plain(u.Source).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length))), ("file", d.FileName)]); if (x.Out.Count > 0) _said.Add(_s["tr.out"] + " " + string.Join(", ", x.Out.Select(o => _s["tr.out." + o.Key, ("n", o.Value)])) + ".");
    }

    private async Task ImportTexts(ProjectSession s, PanelWindow w)
    {
        var d = new Microsoft.Win32.OpenFileDialog { Filter = "XLIFF|*.xliff;*.xlf;*.xml", InitialDirectory = Path.GetDirectoryName(s.PresentationPath) }; if (d.ShowDialog(w) != true) return;
        XliffFile x; try { x = await Task.Run(() => Xliff.Read(d.FileName)); } catch (InvalidDataException e) { Log.Error("xliff", e); _said.Add(_s["tr.badFile"]); return; }
        if (x.ProjectId != s.Document.ProjectId) { _said.Add(_s["tr.otherCourse"]); return; } if (x.TargetLang.Length == 0 || x.Units.Values.All(u => u.Target == null || Inline.Key(u.Target) == Inline.Key(u.Source))) { _said.Add(_s["tr.empty"]); return; }
        await CreateTranslated(s, x);
    }
    /// <summary>Copie traduite de la présentation et de son projet, à côté de l'original.</summary>
    private async Task CreateTranslated(ProjectSession s, XliffFile x)
    {
        s.Save(); var stem = Path.Combine(Path.GetDirectoryName(s.PresentationPath)!, Path.GetFileNameWithoutExtension(s.PresentationPath) + " - " + x.TargetLang); var file = stem + ".pptx"; for (var i = 2; File.Exists(file) || Directory.Exists(ProjectStore.DataDirFor(file)); i++) file = $"{stem} ({i}).pptx";
        try
        {
            await CopyPresentation(s, _link, file);
            var r = await Task.Run(() => { using var c = _store.Duplicate(file, s.DataDir); var id = c.Document.ProjectId; var dir = c.DataDir; c.Document.Course["translatedFrom"] = LanguagePack.Family(s.Document); c.Document.Course.Remove("versions"); c.Save(); c.Dispose(); var y = CourseTexts.Apply(file, dir, x); CourseTexts.Relink(file, id, Path.GetFileName(dir)); return y; });
            PostVersions(s); _made = file; _said.Add(_s["tr.done", ("n", r.Done), ("lang", LangName(x.TargetLang)), ("file", file)]); if (r.Same > 0) _said.Add(_s["tr.same", ("n", r.Same)]);
            string Few(List<string> l) => string.Join(", ", l.Take(12)) + (l.Count > 12 ? "…" : ""); if (r.Missing > 0) _said.Add(_s["tr.missing", ("n", r.Missing), ("where", Few(r.MissingIn))]); if (r.Marks > 0) _said.Add(_s["tr.marks", ("n", r.Marks)]); if (r.Longer.Count > 0) _said.Add(_s["tr.longer", ("where", Few(r.Longer))]); _said.Add(_s["tr.left"]);
        }
        catch { try { File.Delete(file); var dir = ProjectStore.DataDirFor(file); if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch (IOException) { } throw; }   // ne pas laisser une copie à moitié faite
    }
}
