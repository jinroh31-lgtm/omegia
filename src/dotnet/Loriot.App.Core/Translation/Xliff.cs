using System.Xml;
using System.Xml.Linq;

namespace Loriot.App.Translation;

public sealed record XliffUnit(IReadOnlyList<Tok> Source, IReadOnlyList<Tok>? Target);
public sealed record XliffFile(string ProjectId, string SourceLang, string TargetLang, IReadOnlyDictionary<(string Doc, string Unit), XliffUnit> Units);

/// <summary>XLIFF 2.1 (OASIS) ou 1.2 : écriture d'un export, lecture d'une traduction, quel que soit l'outil qui l'a remplie.</summary>
public static class Xliff
{
    private static readonly XNamespace N2 = "urn:oasis:names:tc:xliff:document:2.0", N1 = "urn:oasis:names:tc:xliff:document:1.2";
    private const string Origin = "omegia:";
    private static string Clean(string s) => string.Concat(s.Where(c => c is '\t' or '\n' or >= ' ' && XmlConvert.IsXmlChar(c) || char.IsSurrogate(c)));

    public static void Write(string file, string projectId, string src, string trg, IEnumerable<TextDoc> docs, bool v12)
    {
        var x = new XDocument(new XDeclaration("1.0", "utf-8", null), v12 ? V12(projectId, src, trg, docs) : V2(projectId, src, trg, docs));
        using var o = File.Create(file); using var w = XmlWriter.Create(o, new XmlWriterSettings { Encoding = new System.Text.UTF8Encoding(false), Indent = false }); x.Save(w);
    }
    private static XElement V2(string id, string src, string trg, IEnumerable<TextDoc> docs) => new(N2 + "xliff", new XAttribute("version", "2.1"), new XAttribute("srcLang", src), new XAttribute("trgLang", trg), docs.Select(d =>
        new XElement(N2 + "file", new XAttribute("id", d.Key), new XAttribute("original", Origin + id + "/" + d.Key), new XElement(N2 + "notes", new XElement(N2 + "note", Clean(d.Name))), d.Units.Select(u =>
            new XElement(N2 + "unit", new XAttribute("id", u.Id), u.Note == null ? null : new XElement(N2 + "notes", new XElement(N2 + "note", Clean(u.Note))), new XElement(N2 + "segment", new XElement(N2 + "source", new XAttribute(XNamespace.Xml + "space", "preserve"), Nodes(u.Source, N2, "pc", "ph"))))))));
    private static XElement V12(string id, string src, string trg, IEnumerable<TextDoc> docs) => new(N1 + "xliff", new XAttribute("version", "1.2"), docs.Select(d =>
        new XElement(N1 + "file", new XAttribute("original", Origin + id + "/" + d.Key), new XAttribute("source-language", src), new XAttribute("target-language", trg), new XAttribute("datatype", "plaintext"), new XElement(N1 + "header", new XElement(N1 + "note", Clean(d.Name))), new XElement(N1 + "body", d.Units.Select(u =>
            new XElement(N1 + "trans-unit", new XAttribute("id", u.Id), new XAttribute(XNamespace.Xml + "space", "preserve"), new XElement(N1 + "source", Nodes(u.Source, N1, "g", "x")), u.Note == null ? null : new XElement(N1 + "note", Clean(u.Note))))))));

    private static List<object> Nodes(IReadOnlyList<Tok> l, XNamespace n, string pair, string alone)
    {
        var top = new List<object>(); var stack = new Stack<(XElement E, string Id)>(); void Add(object o) { if (stack.Count > 0) stack.Peek().E.Add(o); else top.Add(o); }
        foreach (var t in l)
            switch (t.Kind)
            {
                case TokKind.Text: Add(new XText(Clean(t.V))); break;
                case TokKind.Open: { var e = new XElement(n + pair, new XAttribute("id", t.V)); Add(e); stack.Push((e, t.V)); break; }
                case TokKind.Close: if (stack.Count > 0) stack.Pop(); break;
                default: { var e = new XElement(n + alone, new XAttribute("id", "x" + t.V)); if (n == N2 && t.Shown != null) e.Add(new XAttribute("disp", Clean(t.Shown))); if (n == N1 && t.Shown != null) e.Add(new XAttribute("equiv-text", Clean(t.Shown))); Add(e); break; }
            }
        return top;
    }

    public static XliffFile Read(string file)
    {
        if (new FileInfo(file).Length > 200_000_000) throw new InvalidDataException("fichier trop gros"); XDocument x;
        try { using var r = XmlReader.Create(file, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null }); x = XDocument.Load(r, LoadOptions.PreserveWhitespace); } catch (XmlException e) { throw new InvalidDataException(e.Message); }
        var root = x.Root!; if (root.Name.LocalName != "xliff") throw new InvalidDataException("pas un fichier XLIFF"); var units = new Dictionary<(string, string), XliffUnit>(); string id = "", src = (string?)root.Attribute("srcLang") ?? "", trg = (string?)root.Attribute("trgLang") ?? ""; XElement? One(XElement e, string n) => e.Elements().FirstOrDefault(c => c.Name.LocalName == n);
        foreach (var f in root.Elements().Where(e => e.Name.LocalName == "file"))
        {
            var o = (string?)f.Attribute("original") ?? ""; if (o.StartsWith(Loriot.Project.FormerName.Of(Origin), StringComparison.Ordinal)) o = Origin + o[Loriot.Project.FormerName.Of(Origin).Length..]; if (!o.StartsWith(Origin, StringComparison.Ordinal)) continue; var cut = o.LastIndexOf('/'); if (cut < 0) continue; id = o[Origin.Length..cut]; var doc = o[(cut + 1)..]; if (src.Length == 0) src = (string?)f.Attribute("source-language") ?? ""; if ((string?)f.Attribute("target-language") is { Length: > 0 } tl) trg = tl;
            foreach (var u in f.Descendants().Where(e => e.Name.LocalName is "unit" or "trans-unit"))
            {
                if ((string?)u.Attribute("id") is not { } uid) continue; if (u.Name.LocalName == "trans-unit") { if (One(u, "source") is { } s1) units[(doc, uid)] = new(Toks(s1), One(u, "target") is { } t1 && !Blank(t1) ? Toks(t1) : null); continue; }
                // un outil peut avoir découpé le texte en phrases ; `order` donne leur place dans la traduction
                var segs = u.Elements().Where(e => e.Name.LocalName is "segment" or "ignorable").ToList(); var a = new List<Tok>(); var b = new List<(int, List<Tok>)>(); var all = true;
                for (var i = 0; i < segs.Count; i++) { var s = One(segs[i], "source"); var t = One(segs[i], "target"); if (s != null) a.AddRange(Toks(s)); if (t != null && !Blank(t)) b.Add(((int?)t.Attribute("order") ?? i + 1, Toks(t))); else { if (segs[i].Name.LocalName == "segment") all = false; if (s != null) b.Add((i + 1, Toks(s))); } }
                units[(doc, uid)] = new(Inline.Merge(a), all && segs.Count > 0 ? Inline.Merge(b.OrderBy(k => k.Item1).SelectMany(k => k.Item2)) : null);
            }
        }
        if (id.Length == 0) throw new InvalidDataException("pas un export d'Omegia"); return new(id, src, trg, units);
    }
    private static bool Blank(XElement e) => string.IsNullOrWhiteSpace(e.Value) && !e.HasElements;
    private static List<Tok> Toks(XElement e)
    {
        var o = new List<Tok>(); static string Id(XElement x) => (string?)x.Attribute("id") ?? "";
        void Walk(XElement p)
        {
            foreach (var n in p.Nodes())
                if (n is XText t) o.Add(new(TokKind.Text, t.Value.Replace("\r\n", "\n")));
                else if (n is XElement c)
                    switch (c.Name.LocalName)
                    {
                        case "pc": case "g": o.Add(new(TokKind.Open, Id(c))); Walk(c); o.Add(new(TokKind.Close, Id(c))); break;
                        case "sc": case "bpt": case "bx": o.Add(new(TokKind.Open, Id(c))); break;
                        case "ec": case "ept": case "ex": o.Add(new(TokKind.Close, (string?)c.Attribute("startRef") ?? (string?)c.Attribute("rid") ?? Id(c))); break;
                        case "ph": case "x": o.Add(new(TokKind.Ph, Id(c) is ['x', ..] i ? i[1..] : Id(c), (string?)c.Attribute("disp") ?? (string?)c.Attribute("equiv-text"))); break;
                        case "cp": try { o.Add(new(TokKind.Text, ((char)System.Convert.ToInt32((string?)c.Attribute("hex") ?? "20", 16)).ToString())); } catch (FormatException) { } break;
                        case "sm": case "em": case "note": break;
                        default: Walk(c); break;   // mrk : découpage ou annotation de l'outil
                    }
        }
        Walk(e); return Inline.Merge(o);
    }
}
