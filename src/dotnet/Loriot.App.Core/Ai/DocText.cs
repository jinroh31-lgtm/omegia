using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace Loriot.App.Ai;

/// <summary>Texte d'un document donné par l'auteur (Word, PowerPoint, texte) ; les PDF sont lus par la page.</summary>
public static class DocText
{
    public static readonly string[] Extensions = { ".docx", ".pptx", ".txt", ".md", ".pdf" };
    private static readonly XNamespace W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main", A = "http://schemas.openxmlformats.org/drawingml/2006/main";

    public static string Read(string file)
    {
        var ext = Path.GetExtension(file).ToLowerInvariant(); using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); if (fs.Length > 200_000_000) throw new AiException("fileBig");
        if (ext is ".txt" or ".md") { using var ms = new MemoryStream(); fs.CopyTo(ms); return Clean(Loriot.App.TableReader.ReadText(ms.ToArray())); }
        if (fs.ReadByte() != 'P' || fs.ReadByte() != 'K') throw new AiException("fileLocked"); fs.Position = 0; using var z = new ZipArchive(fs, ZipArchiveMode.Read);
        if (ext == ".docx") return Clean(Paragraphs(Load(z, "word/document.xml") ?? throw new AiException("fileBad"), W, "p", "t", "tab", "br"));
        var b = new StringBuilder(); var slides = z.Entries.Select(e => Regex.Match(e.FullName, @"^ppt/slides/slide(\d+)\.xml$")).Where(m => m.Success).Select(m => int.Parse(m.Groups[1].Value)).Order().ToList(); if (slides.Count == 0) throw new AiException("fileBad");
        foreach (var n in slides) { b.Append(Paragraphs(Load(z, $"ppt/slides/slide{n}.xml")!, A, "p", "t", "tab", "br")).Append("\n\n"); } return Clean(b.ToString());
    }
    private static XDocument? Load(ZipArchive z, string part) { var e = z.GetEntry(part); if (e == null) return null; if (e.Length > 100_000_000) throw new AiException("fileBig"); using var s = e.Open(); return XDocument.Load(s); }
    private static string Paragraphs(XDocument d, XNamespace n, string p, string t, string tab, string br) => string.Join("\n", d.Descendants(n + p).Select(x => string.Concat(x.Descendants().Where(c => c.Name.Namespace == n && c.Ancestors(n + p).First() == x).Select(c => c.Name.LocalName == t ? c.Value : c.Name.LocalName == tab ? "\t" : c.Name.LocalName == br ? "\n" : ""))));
    public static string Clean(string s) => Regex.Replace(Regex.Replace(s.Replace("\r\n", "\n").Replace('\r', '\n').Replace("\0", ""), @"[ \t\u00a0]+", " "), @"\n\s*\n\s*(\n\s*)+", "\n\n").Trim();
}
