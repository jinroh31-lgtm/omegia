using System.IO;
using System.Text.Json.Nodes;
using Loriot.App.Ui;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App;

/// <summary>Fenêtres « Documents » (F-060) et « Page web » (F-062).</summary>
internal sealed partial class AppHost
{
    private void ShowDocs()
    {
        if (_session is not { } s) return;
        Window("docs", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdDocuments"], Page("docs"), null, 980, 700); void Said(string t, bool bad = false) => w.Post(new JsonObject { ["type"] = "said", ["text"] = t, ["bad"] = bad });
            w.Message += m => _ = Run("documents", async () =>
            {
                if (_session != s) return;
                switch ((string?)m["type"])
                {
                    case "ready": w.Post(new JsonObject { ["type"] = "init", ["docs"] = new JsonArray(DocsContent.Items(s.Document).Select(d => { var o = (JsonObject)d.DeepClone(); if ((string?)o["ref"] is { } r && QuizContent.MediaFile(s.DataDir, r) == null) o["missing"] = true; return (JsonNode)o; }).ToArray()), ["glossary"] = s.Document.Course["glossary"]?.DeepClone(), ["readOnly"] = s.ReadOnly }); break;
                    case "save": if (!s.ReadOnly) { var g = GlossaryContent.Clean(m["glossary"] as JsonArray, false); if (g.Count > 0) s.Document.Course["glossary"] = g; else s.Document.Course.Remove("glossary"); var l = DocsContent.Clean(m["docs"] as JsonArray); if (l.Count > 0) s.Document.Course["docs"] = l; else s.Document.Course.Remove("docs"); s.Save(); Post("preview", new JsonObject { ["type"] = "stale" }); } break;
                    case "pick":
                        {
                            var one = (string?)m["replace"]; var d = new Microsoft.Win32.OpenFileDialog { Multiselect = one == null, Filter = _s["docs.files"] + "|*.*" }; if (s.ReadOnly || d.ShowDialog(w) != true) break; Said(_s["docs.copying"]);
                            var bad = new List<string>(); var ok = new JsonArray(); foreach (var f in d.FileNames) { var x = await Task.Run(() => Attachments.AddFile(s.DataDir, f)); if (x == null) bad.Add(Path.GetFileName(f)); else ok.Add(x); }
                            w.Post(new JsonObject { ["type"] = "files", ["files"] = ok, ["replace"] = one }); Said(bad.Count == 0 ? "" : _s["docs.refused", ("file", string.Join(", ", bad))], bad.Count > 0); break;
                        }
                    case "open": if ((string?)m["ref"] is { } r2 && QuizContent.MediaFile(s.DataDir, r2) is { } file && !DocsContent.Refused.Contains(Path.GetExtension(file).ToLowerInvariant())) Native.Open(file); else if (DocsContent.IsWeb((string?)m["url"])) Native.Open((string)m["url"]!); break;
                    case "check": await Probe(w, m); break;
                }
            });
            return w;
        });
    }

    /// <summary>Vérifie les adresses données, une par une, et rend chaque résultat dès qu'il est connu.</summary>
    private async Task Probe(WebWindow w, JsonObject m)
    {
        using var p = new LinkProbe(); foreach (var x in ((m["links"] as JsonArray) ?? new()).OfType<JsonObject>().Take(300)) w.Post(new JsonObject { ["type"] = "checked", ["id"] = (string?)x["id"], ["url"] = (string?)x["url"], ["state"] = await p.Check((string?)x["probe"] ?? (string?)x["url"] ?? "", _cts.Token) }); w.Post(new JsonObject { ["type"] = "checkedAll" });
    }

    private async Task ShowWeb(long active)
    {
        if (_session is not { } s) return; var dir = Path.Combine(_pipe!.CacheDir(s.Document.ProjectId), "web"); var slide = ActiveKey(active); string? picked = null; if (_windows.TryGetValue("web", out var open) && slide != null) open.Dispatcher.Invoke(() => (open as WebWindow)?.Post(new JsonObject { ["type"] = "slide", ["slide"] = slide }));
        Window("web", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdWebPage"], Page("web"), dir, 1360, 860); void Said(string t, bool bad = false) => w.Post(new JsonObject { ["type"] = "said", ["text"] = t, ["bad"] = bad });
            w.Message += m => _ = Run("contenus web", async () =>
            {
                if (_session != s) return;
                switch ((string?)m["type"])
                {
                    case "ready":
                        {
                            var all = new JsonObject(); foreach (var (k, _) in s.Document.Slides) { var l = WebContent.Items(s.Document, k).ToList(); if (l.Count > 0) all[k] = new JsonArray(l.Select(x => x.DeepClone()).ToArray()); }
                            w.Post(new JsonObject { ["type"] = "init", ["web"] = all, ["readOnly"] = s.ReadOnly }); await BuildPreview(dir, null, slide, "web"); break;
                        }
                    case "refresh": await BuildPreview(dir, null, (string?)m["slide"], "web"); break;
                    case "save":
                        {
                            if (s.ReadOnly) break; var all = m["web"] as JsonObject ?? new(); foreach (var (k, v) in s.Document.Slides.ToList()) if (v is JsonObject x && !all.ContainsKey(k)) x.Remove("web");
                            foreach (var (k, v) in all) { var l = WebContent.Clean(v as JsonArray); if (s.Document.Slides[k] is not JsonObject x) { if (l.Count == 0) continue; s.Document.Slides[k] = x = new JsonObject(); } if (l.Count > 0) x["web"] = l; else x.Remove("web"); }
                            s.Save(); Post("preview", new JsonObject { ["type"] = "stale" }); break;
                        }
                    case "pick":
                        {
                            var d = new Microsoft.Win32.OpenFileDialog { Filter = _s["web.html"] + "|*.html;*.htm" }; if (s.ReadOnly || d.ShowDialog(w) != true) break; picked = d.FileName; var f = await Task.Run(() => Attachments.Scan(Path.GetDirectoryName(picked)!));
                            w.Post(new JsonObject { ["type"] = "picked", ["id"] = (string?)m["id"], ["name"] = Path.GetFileName(picked), ["folder"] = Path.GetFileName(Path.GetDirectoryName(picked)), ["count"] = f.Files.Count, ["bytes"] = f.Bytes, ["tooBig"] = f.TooBig }); break;
                        }
                    case "import":
                        {
                            if (picked is not { } from || s.ReadOnly) break; Said(_s["docs.copying"]); var whole = (bool?)m["whole"] == true;
                            try { var o = await Task.Run(() => Attachments.AddWeb(s.DataDir, from, whole)); o["type"] = "imported"; o["id"] = (string?)m["id"]; w.Post(o); Said(""); } catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException) { Log.Error("page web", e); Said(_s["web.failed", ("e", e.Message)], true); }
                            break;
                        }
                    case "open": if (DocsContent.IsWeb((string?)m["url"])) Native.Open((string)m["url"]!); break;
                    case "check": await Probe(w, m); break;
                }
            });
            return w;
        });
        await Task.CompletedTask;
    }
}

/// <summary>Fenêtre « Intervenants » (F-061).</summary>
internal sealed partial class AppHost
{
    private const string PeopleFormat = "omegia.people";
    private JsonArray PeopleFor(ProjectSession s, bool share) => new(SpeakerContent.Items(s.Document).Select(d =>
    {
        var o = (JsonObject)d.DeepClone(); foreach (var k in new[] { "photo", "logo" }) if ((string?)o[k] is { } r) { var f = QuizContent.MediaFile(s.DataDir, r); if (f == null || !LogoTypes.ContainsKey(Path.GetExtension(f))) o.Remove(k); else o[k + "Src"] = DataUri(File.ReadAllBytes(f), Path.GetExtension(f)); if (share) o.Remove(k); }
        return (JsonNode)o;
    }).ToArray());

    private async Task ShowPeople()
    {
        if (_session is not { } s) return; if (_conv == null) await Convert(); if (_session != s) return;
        Window("people", () =>
        {
            var w = new WebWindow(_s, _s["ribbon.cmdSpeakers"], Page("people"), null, 1180, 760); void Said(string t, bool bad = false) => w.Post(new JsonObject { ["type"] = "said", ["text"] = t, ["bad"] = bad });
            w.Message += m => Guard("intervenants", () =>
            {
                if (_session != s) return;
                switch ((string?)m["type"])
                {
                    case "ready":
                        {
                            var l = new JsonArray(); var model = ((_conv?.Model["slides"] as JsonArray) ?? new()).OfType<JsonObject>().ToDictionary(x => (string)x["key"]!); var n = 0;
                            foreach (var (k, v) in s.Document.Slides) l.Add(new JsonObject { ["key"] = k, ["n"] = ++n, ["title"] = model.TryGetValue(k, out var x) ? PlayerConfigBuilder.SlideTitle(x, v as JsonObject) : (string?)v?["titleOverride"] ?? "", ["speaker"] = (string?)v?["speaker"] });
                            w.Post(new JsonObject { ["type"] = "init", ["people"] = PeopleFor(s, false), ["def"] = (string?)SpeakerContent.Of(s.Document)?["def"], ["slides"] = l, ["readOnly"] = s.ReadOnly }); break;
                        }
                    case "save":
                        {
                            if (s.ReadOnly) break; if (SpeakerContent.Clean(m["speakers"] as JsonObject) is { } o) s.Document.Course["speakers"] = o; else s.Document.Course.Remove("speakers");
                            var own = m["slides"] as JsonObject; foreach (var (k, v) in s.Document.Slides.ToList()) if (v is JsonObject x) { if ((string?)own?[k] is { Length: > 0 } id) x["speaker"] = id; else x.Remove("speaker"); } s.Save(); Post("preview", new JsonObject { ["type"] = "stale" }); break;
                        }
                    case "pick":
                        {
                            var d = new Microsoft.Win32.OpenFileDialog { Filter = "Images|" + string.Join(';', LogoTypes.Keys.Select(x => "*" + x)) }; if (s.ReadOnly || d.ShowDialog(w) != true) break; if (new FileInfo(d.FileName).Length > LogoMax) { Said(_s["look.logoBig"], true); break; }
                            var (r, src) = StoreLogo(s, File.ReadAllBytes(d.FileName), Path.GetExtension(d.FileName)); w.Post(new JsonObject { ["type"] = "image", ["id"] = (string?)m["id"], ["kind"] = (string?)m["kind"], ["ref"] = r, ["src"] = src }); break;
                        }
                    case "export":
                        {
                            var d = new Microsoft.Win32.SaveFileDialog { FileName = _s["people.file"] + ".omegia-people", Filter = _s["people.type"] + "|*.omegia-people", InitialDirectory = Path.GetDirectoryName(s.PresentationPath) }; if (d.ShowDialog(w) != true) break;
                            AtomicFile.Write(d.FileName, DeterministicJson.ToBytes(new JsonObject { ["format"] = PeopleFormat, ["version"] = 1, ["people"] = PeopleFor(s, true) })); Said(_s["people.exported", ("file", d.FileName)]); break;
                        }
                    case "import":
                        {
                            var d = new Microsoft.Win32.OpenFileDialog { Filter = _s["people.type"] + "|*.omegia-people;*.eapsilon-people" }; if (s.ReadOnly || d.ShowDialog(w) != true) break; var l = ReadPeople(s, d.FileName); if (l == null) Said(_s["people.bad"], true); else { w.Post(new JsonObject { ["type"] = "imported", ["people"] = l }); Said(_s["people.imported", ("n", l.Count)]); } break;
                        }
                }
            });
            return w;
        });
    }
    /// <summary>Fiches d'un fichier, sous des identifiants neufs, images rangées dans le projet ; null si le fichier n'en contient pas.</summary>
    private static JsonArray? ReadPeople(ProjectSession s, string file)
    {
        try
        {
            if (new FileInfo(file).Length > 60_000_000 || JsonNode.Parse(File.ReadAllText(file)) is not JsonObject f || FormerName.Format(f) != PeopleFormat || f["people"] is not JsonArray src) return null; var o = new JsonArray();
            foreach (var p in src.OfType<JsonObject>().Take(100))
            {
                var x = new JsonObject { ["id"] = "p" + Guid.NewGuid().ToString("N")[..8] }; foreach (var k in SpeakerContent.Texts) if (p[k] is JsonValue v && v.TryGetValue<string>(out var t)) x[k] = t;
                foreach (var k in new[] { "photo", "logo" }) if (p[k + "Src"] is JsonValue v && v.TryGetValue<string>(out var u) && System.Text.RegularExpressions.Regex.Match(u, "^data:([a-z+/]+);base64,(.+)$") is { Success: true } g && LogoTypes.FirstOrDefault(t => t.Value == g.Groups[1].Value).Key is { } ext) { var (r, d) = StoreLogo(s, System.Convert.FromBase64String(g.Groups[2].Value), ext); x[k] = r; x[k + "Src"] = d; }
                o.Add(x);
            }
            return o.Count == 0 ? null : o;
        }
        catch (Exception e) when (e is System.Text.Json.JsonException or FormatException or IOException or InvalidOperationException) { Log.Error("fiches d'intervenants importées", e); return null; }
    }
}
