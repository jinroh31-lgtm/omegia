using System.IO.Compression;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using Loriot.Project;
using Loriot.Publish.Module;

namespace Loriot.App.Translation;

/// <summary>Bilan d'une réintégration : textes traduits, manquants, repères perdus, diapositives où le texte s'allonge beaucoup.</summary>
public sealed class ApplyReport { public int Done, Same, Missing, Marks; public List<string> MissingIn { get; } = new(); public List<string> Longer { get; } = new(); }
/// <summary>Textes d'un cours et ce que l'export ne peut pas contenir (textes dans des images, sons…), par nature et par nombre.</summary>
public sealed record Extraction(IReadOnlyList<TextDoc> Docs, IReadOnlyDictionary<string, int> Out);

/// <summary>
/// Textes d'un cours pour la traduction (F-155) : paragraphes de la présentation (mise en forme repérée), notes, descriptions, puis fichiers du projet.
/// La lecture et la réécriture suivent exactement le même parcours : `Visit` reçoit chaque texte et rend sa traduction, ou null pour le laisser.
/// </summary>
public static class CourseTexts
{
    private delegate IReadOnlyList<Tok>? Swap(string doc, Unit u);
    private static readonly XNamespace A = "http://schemas.openxmlformats.org/drawingml/2006/main", P = "http://schemas.openxmlformats.org/presentationml/2006/main", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", Rel = "http://schemas.openxmlformats.org/package/2006/relationships";

    public static Extraction Extract(string pptx, string dataDir, string lang)
    {
        var docs = new List<(string Key, string Name, List<Unit> Units)>(); var skipped = new SortedDictionary<string, int>(StringComparer.Ordinal); var known = new HashSet<string>(); IReadOnlyList<Tok>? Take(string k, Unit u) { var t = Inline.Key(u.Source); if (k.StartsWith("dessin", StringComparison.Ordinal) && known.Contains(t)) return null; known.Add(t); docs[^1].Units.Add(u); return null; }   // un schéma garde chaque texte en double : un seul est proposé
        using (var z = ZipFile.OpenRead(pptx)) foreach (var (part, key, name) in Parts(z)) { docs.Add((key, name, new())); var x = Load(z, part); if (x != null) { Slide(x, key, Take, null, null); if (key.StartsWith("slide-", StringComparison.Ordinal)) Count(z, part, skipped); } }
        foreach (var (file, key, name) in Files(dataDir)) { docs.Add((key, name, new())); if (Json(file) is { } o) { if (key == "projet") Course(o, key, Take); else Walk(o, "", key, Take); if (key.StartsWith("livre", StringComparison.Ordinal)) Bump(skipped, "book", ((o["pages"] as JsonArray)?.Count ?? 0)); if (key == "narration") Bump(skipped, "voice", (o["slides"] as JsonObject)?.Count(k => (k.Value?["clips"] as JsonArray)?.Count > 0) ?? 0); } }
        return new(docs.Where(d => d.Units.Count > 0).Select(d => new TextDoc(d.Key, d.Name, d.Units)).ToList(), skipped);
    }

    /// <summary>Réécrit la présentation et les données du projet, déjà copiées : l'original n'est jamais ouvert ici.</summary>
    public static ApplyReport Apply(string pptx, string dataDir, XliffFile x)
    {
        var rep = new ApplyReport(); var ui = x.TargetLang.StartsWith("fr", StringComparison.OrdinalIgnoreCase) ? "fr" : "en";
        // Texte retrouvé par sa place si l'original n'a pas changé ; sinon par son contenu, n'importe où dans le même document ou le cours.
        var here = x.Units.GroupBy(u => (u.Key.Doc, Inline.Key(u.Value.Source))).ToDictionary(g => g.Key, g => g.Select(u => u.Value).FirstOrDefault(u => u.Target != null) ?? g.First().Value); var any = x.Units.Values.GroupBy(u => Inline.Key(u.Source)).ToDictionary(g => g.Key, g => g.FirstOrDefault(u => u.Target != null) ?? g.First()); var title = "";
        IReadOnlyList<Tok>? Give(string doc, Unit u)
        {
            var k = Inline.Key(u.Source); var f = x.Units.TryGetValue((doc, u.Id), out var a) && Inline.Key(a.Source) == k && a.Target != null ? a : here.TryGetValue((doc, k), out var b) && b.Target != null ? b : any.TryGetValue(k, out var c) ? c : null;
            if (f?.Target == null) { rep.Missing++; if (!rep.MissingIn.Contains(title)) rep.MissingIn.Add(title); return null; } if (Inline.Key(f.Target) == k) { rep.Same++; return null; } if (!Inline.SameMarks(u.Source, f.Target)) rep.Marks++; rep.Done++; return f.Target;
        }
        using (var z = ZipFile.Open(pptx, ZipArchiveMode.Update))
            foreach (var (part, key, name) in Parts(z)) { title = name; var d = Load(z, part); if (d == null) continue; var grown = new List<bool>(); if (Slide(d, key, Give, x.TargetLang, grown)) Save(z, part, d); if (grown.Count > 0 && key.StartsWith("slide-", StringComparison.Ordinal)) rep.Longer.Add(name); }
        foreach (var (file, key, name) in Files(dataDir)) { title = name; if (Json(file) is not { } o) continue; if (key == "projet") { Course(o, key, Give); ((JsonObject)o["course"]!)["lang"] = x.TargetLang; } else { Walk(o, "", key, Give); if (o.ContainsKey("lang")) o["lang"] = ui; } AtomicFile.Write(file, DeterministicJson.ToBytes(o)); }
        return rep;
    }

    /// <summary>Inscrit l'identifiant du projet traduit dans la copie de la présentation.</summary>
    public static void Relink(string pptx, string projectId, string dataFolder)
    {
        using var z = ZipFile.Open(pptx, ZipArchiveMode.Update);
        foreach (var e in z.Entries.Where(e => Regex.IsMatch(e.FullName, @"^customXml/item\d+\.xml$", RegexOptions.IgnoreCase) && e.Length <= CustomXmlLink.MaxPartBytes).ToList()) { XDocument? d; try { d = Load(z, e.FullName); } catch (XmlException) { continue; } if (d?.Root?.Name != XName.Get("project", CustomXmlLink.Namespace)) continue; Save(z, e.FullName, XDocument.Parse(CustomXmlLink.BuildPart(projectId, dataFolder))); }
    }

    // ------------------------------------------------------------------ présentation
    private static XDocument? Load(ZipArchive z, string part) { var e = z.GetEntry(part); if (e == null) return null; using var s = e.Open(); using var r = XmlReader.Create(s, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null }); return XDocument.Load(r, LoadOptions.PreserveWhitespace); }
    private static void Save(ZipArchive z, string part, XDocument d) { z.GetEntry(part)?.Delete(); using var s = z.CreateEntry(part, CompressionLevel.Optimal).Open(); d.Declaration ??= new XDeclaration("1.0", "UTF-8", "yes"); using var w = XmlWriter.Create(s, new XmlWriterSettings { Encoding = new System.Text.UTF8Encoding(false), OmitXmlDeclaration = false }); d.Save(w); }
    private static List<(string Type, string Part)> Rels(ZipArchive z, string part)
    {
        var dir = part[..part.LastIndexOf('/')]; var d = Load(z, $"{dir}/_rels/{part[(dir.Length + 1)..]}.rels"); if (d == null) return new();
        return d.Root!.Elements(Rel + "Relationship").Where(r => (string?)r.Attribute("TargetMode") != "External").Select(r => { var t = (string)r.Attribute("Target")!; var p = t.StartsWith('/') ? t[1..] : new Uri(new Uri("http://x/" + dir + "/"), t).AbsolutePath[1..]; return (((string)r.Attribute("Type")!)[(((string)r.Attribute("Type")!).LastIndexOf('/') + 1)..], Uri.UnescapeDataString(p)); }).ToList();
    }
    /// <summary>Parties qui portent du texte, dans l'ordre du cours : diapositive, schémas et graphiques, notes ; puis dispositions et masques utilisés.</summary>
    private static List<(string Part, string Key, string Name)> Parts(ZipArchive z)
    {
        var o = new List<(string, string, string)>(); var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var pres = Load(z, "ppt/presentation.xml") ?? throw new InvalidDataException("présentation illisible"); var rels = Load(z, "ppt/_rels/presentation.xml.rels")!.Root!.Elements(Rel + "Relationship").ToDictionary(r => (string)r.Attribute("Id")!, r => (string)r.Attribute("Target")!); var n = 0; var late = new List<(string, string, string)>();
        foreach (var s in pres.Descendants(P + "sldId"))
        {
            n++; if (!rels.TryGetValue((string?)s.Attribute(R + "id") ?? "", out var t)) continue; var part = t.StartsWith('/') ? t[1..] : "ppt/" + t; var id = (string)s.Attribute("id")!; o.Add((part, "slide-" + id, "Diapositive " + n)); var k = 0;
            foreach (var (type, p) in Rels(z, part))
            {
                if (type is "diagramData" or "diagramDrawing" or "chart" or "chartEx") { if (seen.Add(p)) o.Add((p, $"{(type == "diagramDrawing" ? "dessin" : "objet")}-{id}-{++k}", $"Diapositive {n}, schéma ou graphique")); }
                else if (type == "notesSlide") { if (seen.Add(p)) o.Add((p, "notes-" + id, $"Diapositive {n}, notes")); }
                else if (type == "slideLayout" && seen.Add(p)) { late.Add((p, "disposition-" + Path.GetFileNameWithoutExtension(p), "Disposition " + Path.GetFileNameWithoutExtension(p))); foreach (var (mt, m) in Rels(z, p)) if (mt == "slideMaster" && seen.Add(m)) late.Add((m, "masque-" + Path.GetFileNameWithoutExtension(m), "Masque " + Path.GetFileNameWithoutExtension(m))); }
            }
        }
        o.AddRange(late); return o;
    }
    private static void Bump(IDictionary<string, int> d, string k, int n) { if (n > 0) d[k] = (d.TryGetValue(k, out var v) ? v : 0) + n; }
    private static void Count(ZipArchive z, string part, IDictionary<string, int> o) { foreach (var (t, p) in Rels(z, part)) { if (t == "image" && !Path.GetExtension(p).Equals(".svg", StringComparison.OrdinalIgnoreCase)) Bump(o, "image", 1); else if (t is "video" or "audio") Bump(o, "media", 1); else if (t is "chart" or "chartEx") Bump(o, "chart", 1); else if (t is "oleObject" or "package") Bump(o, "object", 1); } }

    /// <returns>vrai si la partie a changé</returns>
    private static bool Slide(XDocument x, string key, Swap swap, string? lang, List<bool>? grown)
    {
        var changed = false; var frame = key.StartsWith("disposition", StringComparison.Ordinal) || key.StartsWith("masque", StringComparison.Ordinal); var n = 0; var len = new Dictionary<XElement, (int A, int B)>();
        foreach (var p in x.Descendants(A + "p").ToList())
        {
            n++; if (frame && p.Ancestors(P + "sp").FirstOrDefault()?.Element(P + "nvSpPr")?.Element(P + "nvPr")?.Element(P + "ph") != null) continue;   // « Modifiez le titre… » : jamais montré
            if (key.StartsWith("notes", StringComparison.Ordinal) && (string?)p.Ancestors(P + "sp").FirstOrDefault()?.Element(P + "nvSpPr")?.Element(P + "nvPr")?.Element(P + "ph")?.Attribute("type") is not ("body" or null)) continue;
            var (toks, runs, alone) = Read(p); var body = p.Parent!; var plain = Inline.Plain(toks); var t = plain.Any(char.IsLetter) ? swap(key, new Unit("p" + n, toks)) : null;
            var l = len.TryGetValue(body, out var c) ? c : (0, 0); len[body] = (l.Item1 + plain.Length, l.Item2 + (t == null ? plain.Length : Inline.Plain(t).Length)); if (t == null) continue; Write(p, t, runs, alone, lang!); changed = true;
        }
        n = 0; foreach (var c in x.Descendants(P + "cNvPr").ToList()) { n++; if (frame) continue; foreach (var a in new[] { "descr", "title" }) if ((string?)c.Attribute(a) is { } s && s.Any(char.IsLetter) && swap(key, new Unit($"alt{n}.{a}", new Tok[] { new(TokKind.Text, s) }, "Description lue par les lecteurs d'écran")) is { } t) { c.SetAttributeValue(a, Inline.Plain(t)); changed = true; } }
        if (grown != null) grown.AddRange(len.Values.Where(v => v.B > v.A * 1.2 && v.B - v.A >= 12).Select(_ => true)); return changed;
    }

    private static readonly string[] Trivial = { "lang", "altLang", "dirty", "err", "noProof", "smtClean", "smtId", "bmk" };
    private static string Look(XElement? rPr) { if (rPr == null) return ""; var c = new XElement(rPr); foreach (var t in Trivial) c.SetAttributeValue(t, null); return !c.HasAttributes && !c.HasElements ? "" : c.ToString(SaveOptions.DisableFormatting); }
    /// <summary>Paragraphe → texte et repères. La mise en forme qui revient le plus n'est pas repérée : le traducteur ne voit que ce qui s'en écarte.</summary>
    private static (List<Tok> Toks, List<XElement?> Runs, List<XElement> Alone) Read(XElement p)
    {
        var parts = new List<(XElement E, string? Text, string Look)>(); foreach (var e in p.Elements()) if (e.Name == A + "r") { var t = (string?)e.Element(A + "t") ?? ""; var k = Look(e.Element(A + "rPr")); if (parts.Count > 0 && parts[^1].Text != null && parts[^1].Look == k) parts[^1] = (parts[^1].E, parts[^1].Text + t, k); else parts.Add((e, t, k)); } else if (e.Name != A + "pPr" && e.Name != A + "endParaRPr") parts.Add((e, null, ""));
        var main = parts.Where(x => x.Text != null).GroupBy(x => x.Look).OrderBy(g => g.Key.Contains("hlinkClick")).ThenByDescending(g => g.Count()).ThenByDescending(g => g.Sum(x => x.Text!.Length)).FirstOrDefault()?.Key; var toks = new List<Tok>(); var runs = new List<XElement?> { parts.FirstOrDefault(x => x.Text != null && x.Look == main).E?.Element(A + "rPr") }; var alone = new List<XElement>();
        foreach (var (e, t, k) in parts) if (t == null) { alone.Add(e); toks.Add(new(TokKind.Ph, alone.Count.ToString(), e.Name == A + "br" ? "\n" : (string?)e.Element(A + "t") ?? "…")); } else if (k == main) toks.Add(new(TokKind.Text, t)); else { runs.Add(e.Element(A + "rPr")); var i = (runs.Count - 1).ToString(); toks.Add(new(TokKind.Open, i)); toks.Add(new(TokKind.Text, t)); toks.Add(new(TokKind.Close, i)); }
        return (Inline.Merge(toks), runs, alone);
    }
    private static void Write(XElement p, IReadOnlyList<Tok> l, List<XElement?> runs, List<XElement> alone, string lang)
    {
        foreach (var e in p.Elements().Where(e => e.Name != A + "pPr" && e.Name != A + "endParaRPr").ToList()) e.Remove(); var end = p.Element(A + "endParaRPr"); void Put(XElement e) { if (end != null) end.AddBeforeSelf(e); else p.Add(e); } var open = new List<int>();
        foreach (var t in l)
            switch (t.Kind)
            {
                case TokKind.Open: if (int.TryParse(t.V, out var i) && i > 0 && i < runs.Count) open.Add(i); break;
                case TokKind.Close: if (int.TryParse(t.V, out var c)) open.Remove(c); break;
                case TokKind.Ph: if (int.TryParse(t.V, out var a) && a > 0 && a <= alone.Count) Put(new XElement(alone[a - 1])); break;
                default: { var r = runs[open.Count > 0 ? open[^1] : 0]; r = r == null ? new XElement(A + "rPr") : new XElement(r); r.SetAttributeValue("lang", lang); r.SetAttributeValue("err", null); Put(new XElement(A + "r", r, new XElement(A + "t", t.V.Replace('\n', ' ')))); break; }
            }
    }

    // ------------------------------------------------------------------ fichiers du projet
    private static JsonObject? Json(string f) { try { return JsonNode.Parse(File.ReadAllText(f)) as JsonObject; } catch (System.Text.Json.JsonException) { return null; } }
    private static IEnumerable<(string File, string Key, string Name)> Files(string dir)
    {
        var p = Path.Combine(dir, ProjectStore.ProjectFileName); if (File.Exists(p)) yield return (p, "projet", "Titres du cours"); var c = Path.Combine(dir, "contents"); if (!Directory.Exists(c)) yield break;
        foreach (var f in Directory.EnumerateFiles(c, "*.json").OrderBy(x => x, StringComparer.Ordinal))
        {
            var n = Path.GetFileName(f); if (n == "narration.json") { yield return (f, "narration", "Narration : sous-titres et voix de synthèse"); continue; }
            foreach (var (k, word) in new[] { (ContentKind.Quiz, "quiz"), (ContentKind.Activity, "activite"), (ContentKind.Dialogue, "dialogue"), (ContentKind.Book, "livre") }) if (n.EndsWith(k.Suffix, StringComparison.Ordinal)) yield return (f, word + "-" + Regex.Replace(n[..^k.Suffix.Length], "[^A-Za-z0-9_-]", "_"), char.ToUpperInvariant(word[0]) + word[1..] + " « " + ((string?)Json(f)?["title"] ?? n) + " »");
        }
    }
    private static void Course(JsonObject o, string key, Swap swap)
    {
        if (o["course"] is JsonObject c) One(c, "title", "cours.title", key, swap, "Titre du cours"); foreach (var (k, s) in (o["slides"] as JsonObject) ?? new()) if (s is JsonObject so) One(so, "titleOverride", k + ".title", key, swap, "Titre dans le plan du module");
        foreach (var d in ((o["course"]?["docs"] as JsonArray) ?? new()).OfType<JsonObject>()) One(d, "title", "document." + (string?)d["id"], key, swap, "Titre d'un document joint");
        { var n = 0; foreach (var g in ((o["course"]?["glossary"] as JsonArray) ?? new()).OfType<JsonObject>()) { n++; One(g, "term", $"glossaire.{n}.terme", key, swap, "Terme du glossaire"); One(g, "text", $"glossaire.{n}.definition", key, swap, "Définition du glossaire"); } }
        foreach (var d in ((o["course"]?["speakers"]?["list"] as JsonArray) ?? new()).OfType<JsonObject>()) foreach (var k in new[] { "role", "bio" }) One(d, k, $"intervenant.{(string?)d["id"]}.{k}", key, swap, k == "role" ? "Fonction d'un intervenant" : "Présentation d'un intervenant");
        foreach (var (k, s) in (o["slides"] as JsonObject) ?? new()) foreach (var w in ((s?["web"] as JsonArray) ?? new()).OfType<JsonObject>()) One(w, "title", $"{k}.web.{(string?)w["id"]}", key, swap, "Titre d'un contenu web");
        foreach (var r in ((o["course"]?["logic"]?["rules"] as JsonArray) ?? new()).OfType<JsonObject>()) foreach (var part in new[] { "do", "else" }) { var n = 0; foreach (var a in ((r[part] as JsonArray) ?? new()).OfType<JsonObject>()) { n++; if ((string?)a["do"] == "say") One(a, "val", $"regle.{(string?)r["id"]}.{part}.{n}", key, swap, "Message affiché par une règle ; garder les {{variables}} telles quelles"); } }
        foreach (var n in ((o["course"]?["scenario"]?["nodes"] as JsonArray) ?? new()).OfType<JsonObject>())
        {
            var id = (string?)n["id"]; if ((string?)n["kind"] is "ask" or "message" or "end") One(n, "text", $"parcours.{id}", key, swap, "Texte montré pendant le parcours ; garder les {{variables}} telles quelles");
            foreach (var x in ((n["options"] as JsonArray) ?? new()).OfType<JsonObject>()) One(x, "label", $"parcours.{id}.{(string?)x["id"]}", key, swap, "Réponse proposée à l'apprenant");
        }
    }
    // Ce qui se lit à l'écran ou s'entend ; tout le reste (identifiants, réglages, couleurs, fichiers) est laissé.
    private static readonly HashSet<string> Texts = new(StringComparer.Ordinal) { "title", "text", "prompt", "correct", "incorrect", "retry", "any", "feedback", "left", "right", "label", "comment", "message", "alt", "intro", "aside", "line", "when", "group", "name", "accept", "decoys", "scale", "options" };
    private static readonly HashSet<string> Skip = new(StringComparer.Ordinal) { "def", "check", "theme", "music", "dict", "edits", "speech", "look", "layoutTheme" };
    private static readonly string[] First = { "title", "name", "intro", "prompt", "aside", "line", "text", "choices", "items", "replies" };   // l'ordre dans lequel on les lit
    private static void Walk(JsonNode n, string path, string doc, Swap swap)
    {
        if (n is JsonArray a) { for (var i = 0; i < a.Count; i++) if (a[i] is JsonObject or JsonArray) Walk(a[i]!, path + "." + i, doc, swap); return; } if (n is not JsonObject o) return;
        foreach (var k in o.Select(x => x.Key).OrderBy(k => { var i = Array.IndexOf(First, k); return i < 0 ? 99 : i; }).ToList())
        {
            var v = o[k]; var at = (path.Length > 0 ? path.TrimStart('.') + "." : "") + k; if (Skip.Contains(k) || v == null) continue; if (doc == "narration" && k == "name") continue;
            if (v is JsonValue) { if (Texts.Contains(k)) One(o, k, at, doc, swap, Note(k, o)); }
            else if (v is JsonArray l && Texts.Contains(k) && l.Count > 0 && l.All(x => x is JsonValue y && y.TryGetValue<string>(out _))) { for (var i = 0; i < l.Count; i++) if (Text((string)l[i]!, $"{at}.{i}", doc, swap, Note(k, o), false) is { } t) l[i] = t; }
            else if (!(doc.StartsWith("livre", StringComparison.Ordinal) && k is "text" or "links")) Walk(v, "." + at, doc, swap);
        }
    }
    private static string? Note(string k, JsonObject o) => k switch { "accept" => "Réponse acceptée : à traduire comme l'apprenant l'écrirait", "alt" => "Description lue par les lecteurs d'écran", "decoys" => "Réponse piège", "text" when o.ContainsKey("clozeMode") || ((string?)o["type"]) == "cloze" => "Texte à trous : entre crochets, la bonne réponse puis ses variantes", _ => null };
    private static void One(JsonObject o, string k, string id, string doc, Swap swap, string? note) { if (o[k] is JsonValue v && v.TryGetValue<string>(out var s) && Text(s, id, doc, swap, note, (string?)o["type"] is { } y && y == "cloze" && k == "text") is { } t) o[k] = t; }
    private static string? Text(string s, string id, string doc, Swap swap, string? note, bool cloze) { if (!s.Any(char.IsLetter)) return null; var src = Inline.Parse(s, cloze); return swap(doc, new Unit(Regex.Replace(id, "[^A-Za-z0-9_.-]", "_"), src, note)) is { } t ? Inline.Build(src, t) : null; }
}
