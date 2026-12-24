using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>
/// Livre à feuilleter (F-120) : le document choisi est copié, converti en PDF par Word ou PowerPoint si besoin, puis lu par la page de l'éditeur.
/// L'original n'est jamais ouvert en écriture.
/// </summary>
internal sealed partial class AppHost
{
    private static readonly string[] WordFiles = { ".docx", ".doc", ".rtf" }, SlideFiles = { ".pptx", ".ppt" };
    private readonly Dictionary<QuizEditing, string> _imports = new();

    private async Task BookMessage(QuizEditing e, JsonObject m)
    {
        void Re(params (string, JsonNode?)[] a) { var o = new JsonObject { ["type"] = "r", ["id"] = m["id"]?.DeepClone() }; foreach (var (k, v) in a) o[k] = v; e.Window.Post(o); }
        try
        {
            switch ((string?)m["type"])
            {
                case "bookPage": { var d = System.Convert.FromBase64String((string?)m["data"] ?? ""); Re(("ref", await Task.Run(() => e.Store.SaveFile(d, ".webp")))); break; }
                case "bookDone": DropImport(e); break;
                case "pickBook":
                    {
                        var picked = e.Picked; e.Picked = null; if (picked == null) { var d = BookDialog(); if (d.ShowDialog(e.Window) != true) { Re(); break; } picked = d.FileName; }
                        var ext = Path.GetExtension(picked).ToLowerInvariant(); if (ext != ".pdf" && !WordFiles.Contains(ext) && !SlideFiles.Contains(ext)) { Re(("error", _s["quiz.mediaBad"])); break; }
                        DropImport(e); var dir = Path.Combine(AppPaths.Root, "import", Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dir); if (!_imports.ContainsKey(e)) e.Window.Closed += (_, _) => DropImport(e); _imports[e] = dir;
                        var (toc, busy) = await Task.Run(() => PreparePdf(picked, ext, dir)); e.Window.Map("import", dir); Re(("url", "/import/source.pdf"), ("name", Path.GetFileName(picked)), ("toc", toc), ("busy", busy)); break;
                    }
            }
        }
        catch (Exception x) when (x is not OperationCanceledException) { Log.Error("livre", x); Re(("error", x is InvalidOperationException or IOException or UnauthorizedAccessException or InvalidDataException or TimeoutException ? x.Message : _s["error.generic", ("e", x.GetType().Name)])); }
    }
    private Microsoft.Win32.OpenFileDialog BookDialog() => new() { Title = _s["book.pick"], Filter = _s["book.files"] + "|" + string.Join(';', new[] { ".pdf" }.Concat(WordFiles).Concat(SlideFiles).Select(x => "*" + x)) };
    /// <summary>Livre sans PowerPoint : on choisit le document, le livre se range à côté (ou dans Documents si le dossier est protégé) et la conversion démarre.</summary>
    private void NewBook(Window owner)
    {
        var d = BookDialog(); if (d.ShowDialog(owner) != true) return; var name = Path.GetFileNameWithoutExtension(d.FileName) + " - " + _s["book.folder"]; var dir = Fresh(Path.Combine(Path.GetDirectoryName(d.FileName)!, name));
        try { Directory.CreateDirectory(dir); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { dir = Fresh(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Eapsilon", name)); Directory.CreateDirectory(dir); }
        EditQuiz(new QuizStore(dir, ContentKind.Book), null, null, null, false); var e = _quizzes[^1]; e.Picked = d.FileName; e.Window.Post(new JsonObject { ["type"] = "auto" }); e.Window.Say(_s["book.where", ("dir", dir)]);
    }
    /// <summary>`Eapsilon.exe --diagnostic-livre &lt;document&gt; &lt;dossier&gt;` : conversion complète sans question, livre et compte rendu dans le dossier.</summary>
    public void DiagnoseBook(string file, string dir)
    {
        RefreshTheme(); Directory.CreateDirectory(dir); var clock = System.Diagnostics.Stopwatch.StartNew(); var store = new Loriot.App.QuizStore(Path.GetFullPath(dir), ContentKind.Book); EditQuiz(store, null, null, null, false); var e = _quizzes[^1]; e.Picked = Path.GetFullPath(file);
        void End(string? error) { var f = store.List().FirstOrDefault(); var q = f.Id == null ? null : store.Load(f.Id); File.WriteAllText(Path.Combine(dir, "livre.json"), new JsonObject { ["secondes"] = clock.Elapsed.TotalSeconds, ["erreur"] = error, ["titre"] = f.Title, ["pages"] = f.Questions, ["sommaire"] = q?["toc"]?.DeepClone(), ["lignes"] = (q?["pages"] as JsonArray)?.Sum(p => (p?["text"] as JsonArray)?.Count ?? 0) }.ToJsonString()); e.Closing = true; _wpf.Shutdown(); }
        e.Window.Message += m => { if ((string?)m["type"] == "bookDone") { var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(3) }; t.Tick += (_, _) => End(null); t.Start(); } }; var stop = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMinutes(4) }; stop.Tick += (_, _) => End("délai dépassé"); stop.Start();
        e.Window.Post(new JsonObject { ["type"] = "auto", ["save"] = true });
    }
    private void DropImport(QuizEditing e) { if (_imports.Remove(e, out var d)) try { Directory.Delete(d, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }

    private (JsonArray Toc, bool Busy) PreparePdf(string file, string ext, string dir)
    {
        var busy = false; try { using var t = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.None); } catch (IOException) { busy = true; }
        var pdf = Path.Combine(dir, "source.pdf"); var copy = ext == ".pdf" ? pdf : Path.Combine(dir, "original" + ext);
        using (var i = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var o = File.Create(copy)) i.CopyTo(o); if (ext == ".pdf") return (new(), busy);
        // Un fichier Office chiffré n'est pas une archive zip : Office demanderait son mot de passe dans une fenêtre que personne ne voit.
        if (ext is ".docx" or ".pptx") { using var z = File.OpenRead(copy); if (z.ReadByte() != 'P' || z.ReadByte() != 'K') throw new InvalidDataException(_s["book.locked"]); }
        var word = WordFiles.Contains(ext); var toc = new JsonArray(); Exception? bad = null; var th = new Thread(() => { try { if (word) WordToPdf(copy, pdf); else SlidesToPdf(copy, pdf, toc); } catch (Exception x) { bad = x; } }) { IsBackground = true }; th.SetApartmentState(ApartmentState.STA); th.Start();
        if (!th.Join(TimeSpan.FromMinutes(5))) throw new TimeoutException(_s["book.officeSlow"]); if (bad != null) throw bad; if (!File.Exists(pdf)) throw new IOException(_s["book.noPdf"]); return (toc, busy);
    }

    private void WordToPdf(string from, string to)
    {
        dynamic w = Activator.CreateInstance(Type.GetTypeFromProgID("Word.Application") ?? throw new InvalidOperationException(_s["book.noWord"]))!;   // une instance à part : celle de l'auteur n'est pas touchée
        try
        {
            w.Visible = false; w.DisplayAlerts = 0; w.AutomationSecurity = 3 /* macros bloquées */;
            dynamic d = w.Documents.Open(from, false, true, false); try { d.ExportAsFixedFormat(to, 17, false, 0, 0, 1, 1, 0, true, true, 1 /* signets tirés des titres */); } finally { d.Close(0); }
        }
        finally { w.Quit(0); }
    }
    private void SlidesToPdf(string from, string to, JsonArray toc)
    {
        var had = System.Diagnostics.Process.GetProcessesByName("POWERPNT").Length > 0; dynamic a = Activator.CreateInstance(Type.GetTypeFromProgID("PowerPoint.Application") ?? throw new InvalidOperationException(_s["book.noPowerPoint"]))!; int security = a.AutomationSecurity;
        try
        {
            a.AutomationSecurity = 3; dynamic p = a.Presentations.Open(from, 0, 0, 0 /* sans fenêtre */);
            try
            {
                for (var i = (int)p.Slides.Count; i >= 1; i--) if ((int)p.Slides[i].SlideShowTransition.Hidden != 0) p.Slides[i].Delete();   // sur la copie
                for (var i = 1; i <= (int)p.Slides.Count; i++) { dynamic sh = p.Slides[i].Shapes; if ((int)sh.HasTitle != 0 && ((string)sh.Title.TextFrame.TextRange.Text).Trim() is { Length: > 0 } t) toc.Add(new JsonObject { ["title"] = System.Text.RegularExpressions.Regex.Replace(t, @"\s+", " "), ["page"] = i - 1, ["level"] = 0 }); }
                p.SaveAs(to, 32 /* PDF */);
            }
            finally { p.Saved = -1; p.Close(); }
        }
        finally { try { a.AutomationSecurity = security; if (!had && (int)a.Presentations.Count == 0) a.Quit(); } catch (System.Runtime.InteropServices.COMException) { } }
    }
}
