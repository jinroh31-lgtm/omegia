using System.IO;
using System.IO.Compression;
using System.Text.Json.Nodes;
using Loriot.App.Ui;
using Loriot.HostBridge;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Relecture (F-214), ressources (F-174, F-175) et module en exécutable (F-152).</summary>
internal sealed partial class AppHost
{
    private void ShowComments()
    {
        if (_session is not { } s) return;
        Window("comments", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdReview"], Page("comments"), null, 980, 760); var store = new Remarks(s.DataDir); void Said(string t) => w.Post(new JsonObject { ["type"] = "said", ["text"] = t }); void Push() => w.Post(new JsonObject { ["type"] = "init", ["list"] = store.View(s.Document.Slides.Select(x => x.Key).ToList()) });
            w.Message += m => _ = Run("relecture", async () =>
            {
                switch ((string?)m["type"])
                {
                    case "ready": Push(); break;
                    case "goto": await Goto((string?)m["slide"], null); break;
                    case "done": store.Done((string?)m["id"] ?? "", (bool?)m["on"] ?? false); break;
                    case "delete": store.Delete((string?)m["id"] ?? ""); break;
                    case "import":
                        {
                            var d = new Microsoft.Win32.OpenFileDialog { Multiselect = true, Filter = "JSON|*.json" }; if (d.ShowDialog(w) != true) break; var n = 0; var bad = new List<string>();
                            foreach (var f in d.FileNames) { var k = new FileInfo(f).Length > 20_000_000 ? -1 : store.Import(await File.ReadAllTextAsync(f, _cts.Token), s.Document.ProjectId); if (k < 0) bad.Add(Path.GetFileName(f) + " : " + _s[k == -2 ? "review.other" : "review.bad"]); else n += k; }
                            Push(); Said(string.Join("\n", new[] { _s["review.imported", ("n", n)] }.Concat(bad))); break;
                        }
                    case "make":
                        {
                            Said(_s["review.making"]); if (!await Convert() || _conv is not { } conv) { Said(_s["course.noConversion"]); break; }
                            var root = _prefs.PublishFolder.Length > 0 ? _prefs.PublishFolder : Path.GetDirectoryName(s.PresentationPath)!; var zip = Path.Combine(root, Path.GetFileNameWithoutExtension(s.PresentationPath) + " - " + _s["review.suffix"] + ".zip"); var tmp = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "relecture");
                            await Task.Run(() =>
                            {
                                if (Directory.Exists(tmp)) Directory.Delete(tmp, true); var doc = ProjectDocument.Parse(s.Document.ToBytes()); doc.Course["navigation"] = "free"; // un relecteur doit pouvoir aller partout
                                new ModulePublisher(ConversionPipeline.Scene(conv)).Publish(conv.Model, doc, new PublishOptions { OutputDir = tmp, RuntimeDir = AppPaths.Web("player-runtime"), PresentationDir = Path.GetDirectoryName(s.PresentationPath), ContentDir = s.DataDir, Review = true }, _cts.Token);
                                File.Delete(zip); ZipFile.CreateFromDirectory(tmp, zip); Directory.Delete(tmp, true);
                            });
                            Said(_s["review.made", ("file", zip)]); Native.Show(zip); break;
                        }
                }
            });
            return w;
        });
    }

    private void ShowResources() => Window("resources", () =>
    {
        var w = new WebWindow(_s, _s["ribbon.cmdResources"], Page("resources"), null, 1000, 760); var index = new ResourceIndex(AppPaths.Root); void Said(string t) => w.Post(new JsonObject { ["type"] = "said", ["text"] = t });
        void Push(bool busy)
        {
            var at = index.Folders.Select((f, i) => (f, i)).ToDictionary(x => x.f, x => "res" + x.i, StringComparer.OrdinalIgnoreCase); foreach (var (f, p) in at) if (Directory.Exists(f)) w.Map(p, f);
            var files = busy ? new JsonArray() : new JsonArray(index.All.OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase).Select(e => { var rel = Path.GetRelativePath(e.Folder, e.Path).Replace('\\', '/'); return (JsonNode)new JsonObject { ["id"] = e.Id, ["name"] = e.Name, ["kind"] = e.Kind, ["where"] = Path.GetDirectoryName(e.Path), ["credit"] = index.CreditOf(e), ["url"] = "/" + at[e.Folder] + "/" + string.Join('/', rel.Split('/').Select(Uri.EscapeDataString)) }; }).ToArray());
            w.Post(new JsonObject { ["type"] = "mine", ["busy"] = busy, ["files"] = files, ["folders"] = new JsonArray(index.Folders.Select(f => (JsonNode)new JsonObject { ["path"] = f, ["ok"] = Directory.Exists(f), ["n"] = index.All.Count(e => e.Folder.Equals(f, StringComparison.OrdinalIgnoreCase)) }).ToArray()) });
        }
        async Task Scan() { Push(true); await Task.Run(() => index.Scan(_cts.Token)); Push(false); }
        async Task Insert(string file, string alt)
        {
            if (_session == null && !await Need()) { Said(NeedReason()); return; } if (_session is not { } s || _link is not { } l || s.ReadOnly) { Said(_s["error.noHost"]); return; }
            var sl = l.Tracker.Selection.FirstOrDefault(); if (sl <= 0) { Said(_s["quiz.noSlide"]); return; } var (r, _) = await l.Gateway.InsertPictureAsync(sl, file, alt, _cts.Token); if (r.Status != WriteStatus.Written) { Said(_s["img.refused", ("e", r.Reason ?? "")]); return; }
            _conv = null; Post("preview", new JsonObject { ["type"] = "stale" }); Said(_s["resources.inserted", ("n", SlideNumber(ProjectDocument.SlideKey(sl)))]);
        }
        w.Message += m => _ = Run("ressources", async () =>
        {
            var alt = ((string?)m["alt"] ?? "").Trim(); switch ((string?)m["type"])
            {
                case "mine": await Scan(); break;
                case "add": { var d = new Microsoft.Win32.OpenFolderDialog(); if (d.ShowDialog(w) != true) break; index.Add(d.FolderName); await Scan(); break; }
                case "forget": index.Remove((string?)m["path"] ?? ""); await Scan(); break;
                case "credit": index.Credit((string?)m["id"] ?? "", (string?)m["text"] ?? ""); break;
                case "show": if (index.Find((string?)m["id"]) is { } e) Native.Show(e.Path); break;
                case "file": if (index.Find((string?)m["id"]) is { Kind: "image" } f && File.Exists(f.Path)) await Insert(f.Path, alt); break;
                case "icon":
                    {
                        var b = System.Convert.FromBase64String((string?)m["png"] ?? ""); if (b.Length is < 100 or > 3_000_000 || b[0] != 0x89 || b[1] != 'P') break; var name = new string(((string?)m["name"] ?? "").Where(c => char.IsAsciiLetterOrDigit(c) || c == ' ').ToArray()).Trim(); var dir = Path.Combine(AppPaths.Root, "cache", "icones"); Directory.CreateDirectory(dir); var file = Path.Combine(dir, (name.Length > 0 ? name.Replace(' ', '-') : "icone") + ".png");
                        await File.WriteAllBytesAsync(file, b, _cts.Token); await Insert(file, alt); break;
                    }
            }
        });
        return w;
    });

    /// <summary>`Omegia.exe --diagnostic-images &lt;dossier&gt;` : allège chaque image du dossier et note les tailles ; les originaux ne changent pas.</summary>
    internal static void DiagnoseImages(string folder)
    {
        var o = new List<string>(); foreach (var f in Directory.GetFiles(folder).Where(f => Path.GetExtension(f).ToLowerInvariant() is ".png" or ".jpg")) foreach (var (n, s, q) in new[] { ("equilibre", 2560, 82), ("leger", 1600, 68) }) { var b = File.ReadAllBytes(f); var r = ImageShrinker.For(s, q)(f, b); o.Add($"{Path.GetFileName(f)} {n} : {b.Length} -> {(r == null ? "inchangee" : r.Length.ToString())}"); if (r != null) { Directory.CreateDirectory(Path.Combine(folder, n)); File.WriteAllBytes(Path.Combine(folder, n, Path.GetFileName(f)), r); } }
        File.WriteAllLines(Path.Combine(folder, "images.txt"), o);
    }
}
