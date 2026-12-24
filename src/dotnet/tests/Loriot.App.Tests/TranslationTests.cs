using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Loriot.App;
using Loriot.App.Translation;
using Loriot.Project;
using Xunit;

namespace Loriot.App.Tests;

public class TranslationTests
{
    private static string Src { get { var r = AppContext.BaseDirectory; while (!File.Exists(Path.Combine(r, "Loriot.sln"))) r = Path.GetDirectoryName(r)!; return r; } }
    private static string Sha(string f) => System.Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(f)));
    /// <summary>Un cours complet : présentation, projet, un contenu de chaque sorte, narration.</summary>
    private static (string Pptx, string Data, ProjectStore Store, string Id, string Root) Course()
    {
        var root = Path.Combine(Path.GetTempPath(), "trad-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(root); var pptx = Path.Combine(root, "jardin.pptx"); File.Copy(Path.Combine(Src, "dotnet", "tests", "Loriot.App.Tests", "traduction.pptx"), pptx);
        using (var z = System.IO.Compression.ZipFile.Open(pptx, System.IO.Compression.ZipArchiveMode.Update)) using (var w = new StreamWriter(z.CreateEntry("customXml/item1.xml").Open())) w.Write(CustomXmlLink.BuildPart("ancien", "jardin.loriot"));
        var store = new ProjectStore(Path.Combine(root, "local")); string data, id; using (var s = store.Create(pptx, "Le petit jardin")) { s.Document.Slide("s256")["titleOverride"] = "Accueil du jardin"; s.Save(); data = s.DataDir; id = s.Document.ProjectId; }
        var c = Path.Combine(data, "contents"); Directory.CreateDirectory(c); foreach (var f in new[] { "tous.quiz.json", "act-tabs.activity.json", "client.dialogue.json" }) File.Copy(Path.Combine(Src, "web", "fixtures", "quiz", "contents", f), Path.Combine(c, f));
        File.WriteAllText(Path.Combine(c, "g.book.json"), """{"format":"eapsilon.book","version":1,"id":"g","title":"Guide","lang":"fr","pages":[{"img":{"ref":"media/a.webp"},"text":[["Mot imprimé",0,0,1,1]],"alt":"Une fleur"}],"toc":[{"title":"Semer","page":0,"level":0}]}""");
        File.WriteAllText(Path.Combine(c, "narration.json"), """{"format":"eapsilon.narration","version":1,"slides":{"s256":{"clips":[{"id":"c","name":"Prise 1","tts":{"text":"Bonjour à tous","voice":"v"}}],"cues":[{"id":"q","start":0,"end":9,"text":"Bonjour"}]}},"music":[{"name":"Fond"}]}"""); return (pptx, data, store, id, root);
    }
    /// <summary>Traducteur simulé : chaque mot est mis à l'envers en majuscules, les balises restent où elles sont.</summary>
    private static void Fake(string file, bool v12, Func<string, bool>? only = null)
    {
        var x = XDocument.Load(file, LoadOptions.PreserveWhitespace); var n = x.Root!.Name.Namespace; foreach (var s in x.Descendants(n + "source").ToList())
        { var u = s.Ancestors().First(e => e.Name.LocalName is "unit" or "trans-unit"); if (only != null && !only((string)u.Attribute("id")!)) continue; var t = new XElement(s) { Name = n + "target" }; foreach (var k in t.DescendantNodes().OfType<XText>().ToList()) k.Value = Regex.Replace(k.Value, @"\w+", m => "<" + m.Value.ToUpperInvariant() + ">"); s.AddAfterSelf(t); }
        x.Save(file, SaveOptions.DisableFormatting);
    }
    private static List<string> All(string pptx, string data) => CourseTexts.Extract(pptx, data, "fr").Docs.SelectMany(d => d.Units.Select(u => d.Key + "|" + u.Id + "|" + Inline.Key(u.Source))).OrderBy(x => x, StringComparer.Ordinal).ToList();

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void F155_1_reimport_sans_traduction_identique_puis_traduit_dans_une_copie(bool v12)
    {
        var (pptx, data, store, id, root) = Course(); var before = Directory.EnumerateFiles(data, "*", SearchOption.AllDirectories).Append(pptx).ToDictionary(f => f, Sha); var e = CourseTexts.Extract(pptx, data, "fr"); var xf = Path.Combine(root, "t.xliff"); Xliff.Write(xf, id, "fr", "en", e.Docs, v12); Assert.Equal(new[] { "book", "voice" }, e.Out.Keys);
        // sans traduction : la source recopiée en cible laisse tout identique
        var same = XDocument.Load(xf, LoadOptions.PreserveWhitespace); var n = same.Root!.Name.Namespace; foreach (var s in same.Descendants(n + "source").ToList()) s.AddAfterSelf(new XElement(s) { Name = n + "target" }); var sf = Path.Combine(root, "s.xliff"); same.Save(sf, SaveOptions.DisableFormatting);
        var one = Copy("copie", sf, out var r1); Assert.Equal((0, 0, 0), (r1.Done, r1.Missing, r1.Marks)); Assert.Equal(e.Docs.Sum(d => d.Units.Count), r1.Same); Assert.Equal(All(pptx, data), All(one.P, one.D));
        Fake(xf, v12); var two = Copy("en", xf, out var r2); Assert.Equal((0, 0), (r2.Missing, r2.Marks)); Assert.True(r2.Done > 60, r2.Done.ToString()); var T = All(two.P, two.D); Assert.Equal(e.Docs.Sum(d => d.Units.Count), T.Count); Assert.All(T, t => Assert.Contains("<", t)); Assert.DoesNotContain(T, t => Regex.IsMatch(Regex.Replace(t[(t.LastIndexOf('|') + 1)..], "<[^>]*>|[\uE000\uE002\uE003][^\uE001]*\uE001", ""), "[a-zà-ü]{3}"));
        foreach (var (f, h) in before) Assert.Equal(h, Sha(f));   // l'original est intact
        var doc = ProjectDocument.Parse(File.ReadAllBytes(Path.Combine(two.D, "project.json"))); Assert.NotEqual(id, doc.ProjectId); Assert.Equal(doc.ProjectId, CustomXmlLink.ReadProjectId(two.P, new Local())); Assert.Equal(("en", "<LE> <PETIT> <JARDIN>"), ((string)doc.Course["lang"]!, (string)doc.Course["title"]!)); Assert.Equal("en.pptx", (string?)doc.Presentation["relativePath"]);
        var q = JsonNode.Parse(File.ReadAllText(Path.Combine(two.D, "contents", "tous.quiz.json")))!; Assert.Equal("en", (string?)q["lang"]); var q0 = JsonNode.Parse(File.ReadAllText(Path.Combine(data, "contents", "tous.quiz.json")))!; Assert.Equal(Shape(q0), Shape(q)); var nar = JsonNode.Parse(File.ReadAllText(Path.Combine(two.D, "contents", "narration.json")))!["slides"]!["s256"]!; Assert.Equal(("Prise 1", "<BONJOUR> <À> <TOUS>"), ((string)nar["clips"]![0]!["name"]!, (string)nar["clips"]![0]!["tts"]!["text"]!));
        if (Environment.GetEnvironmentVariable("EAPSILON_GARDE") is { } keep) { File.Copy(two.P, Path.Combine(keep, $"en-{v12}.pptx"), true); File.Copy(xf, Path.Combine(keep, $"t-{v12}.xliff"), true); Xliff.Write(Path.Combine(keep, $"s-{v12}.xliff"), id, "fr", "en", e.Docs, v12); }
        var m = Loriot.Ooxml.OoxmlReader.Read(two.P); Assert.Equal(3, m.Model.Slides.Count); Directory.Delete(root, true);

        (string P, string D) Copy(string name, string file, out ApplyReport r) { var p = Path.Combine(root, name + ".pptx"); File.Copy(pptx, p); string d, i; using (var c = store.Duplicate(p, data)) { d = c.DataDir; i = c.Document.ProjectId; } var x = Xliff.Read(file); Assert.Equal((id, "fr", "en"), (x.ProjectId, x.SourceLang, x.TargetLang)); r = CourseTexts.Apply(p, d, x); CourseTexts.Relink(p, i, Path.GetFileName(d)); return (p, d); }
    }
    /// <summary>Tout ce qui n'est pas du texte : identifiants, points, réponses justes, structure.</summary>
    private static string Shape(JsonNode n) => Regex.Replace(System.Text.Encoding.UTF8.GetString(DeterministicJson.ToBytes(n.AsObject())).Replace("\": ", "\":"), "\"(title|text|prompt|correct|incorrect|retry|any|feedback|left|right|label|comment|message|alt|name|lang)\":\"(\\\\.|[^\"\\\\])*\"|\"(accept|decoys|scale|options)\":\\[[^\\]]*\\]", "\"$1$3\"");
    private sealed class Local : IFileAttributesProbe { public FileAttributes? Get(string p) => File.GetAttributes(p); }

    [Fact]
    public void F155_2_mise_en_forme_gardee_segments_manquants_et_original_modifie()
    {
        var (pptx, data, _, id, root) = Course(); var e = CourseTexts.Extract(pptx, data, "fr"); var u = e.Docs[0].Units[1]; Assert.Equal("slide-256", e.Docs[0].Key); Assert.Equal(new[] { TokKind.Text, TokKind.Open, TokKind.Text, TokKind.Close, TokKind.Text, TokKind.Open, TokKind.Text, TokKind.Close, TokKind.Text }.Length, u.Source.Count); Assert.DoesNotContain(e.Docs.SelectMany(d => d.Units), x => Inline.Plain(x.Source) is "2026" or "1" or "Mot imprimé" or "Fond");
        var f = Path.Combine(root, "a.xliff"); Xliff.Write(f, id, "fr", "en", e.Docs, false); XNamespace n = "urn:oasis:names:tc:xliff:document:2.0"; var x = XDocument.Load(f, LoadOptions.PreserveWhitespace); XElement Seg(string d, string i) => x.Root!.Elements(n + "file").First(k => (string?)k.Attribute("id") == d).Elements(n + "unit").First(k => (string?)k.Attribute("id") == i).Element(n + "segment")!;
        // l'ordre des mots change : les mises en forme suivent les mots
        Seg("slide-256", "p2").Add(new XElement(n + "target", new XElement(n + "pc", new XAttribute("id", "2"), "Rainy days"), " aside, water ", new XElement(n + "pc", new XAttribute("id", "1"), "every morning"), ".")); Seg("slide-256", "p1").Add(new XElement(n + "target", "A small garden whose title is now very long indeed"));
        // phrase découpée par l'outil, avec une annotation
        var s3 = Seg("slide-256", "p3"); var ph = s3.Descendants(n + "ph").Single(); s3.AddAfterSelf(new XElement(n + "segment", new XElement(n + "source", new XElement(ph), "seconde ligne"), new XElement(n + "target", new XElement(ph), new XElement(n + "mrk", new XAttribute("id", "m"), "second"), " line"))); s3.ReplaceNodes(new XElement(n + "source", "Première ligne"), new XElement(n + "target", "First line")); x.Save(f, SaveOptions.DisableFormatting);
        // la présentation a changé depuis l'export : une diapositive de texte neuf, un titre déplacé
        var p = Path.Combine(root, "c.pptx"); File.Copy(pptx, p); var r = CourseTexts.Apply(p, data, Xliff.Read(f)); Assert.Equal(5, r.Done); Assert.True(r.Missing > 50); Assert.Contains("Diapositive 1", r.MissingIn); Assert.Equal(new[] { "Diapositive 1", "Diapositive 2" }, r.Longer);
        using var z = System.IO.Compression.ZipFile.OpenRead(p); using var st = z.GetEntry("ppt/slides/slide1.xml")!.Open(); var sx = XDocument.Load(st); XNamespace a = "http://schemas.openxmlformats.org/drawingml/2006/main"; var ps = sx.Descendants(a + "p").ToList(); var runs = ps[1].Elements(a + "r").ToList();
        Assert.Equal(new[] { "Rainy days", " aside, water ", "every morning", "." }, runs.Select(k => (string)k.Element(a + "t")!)); Assert.NotNull(runs[0].Descendants(a + "srgbClr").SingleOrDefault()); Assert.Equal("1", (string?)runs[2].Element(a + "rPr")!.Attribute("b")); Assert.Null(runs[1].Element(a + "rPr")!.Attribute("b")); Assert.All(runs, k => Assert.Equal("en", (string?)k.Element(a + "rPr")!.Attribute("lang")));
        Assert.Equal(new[] { "r", "br", "r" }, ps[2].Elements().Where(k => k.Name.LocalName is "r" or "br").Select(k => k.Name.LocalName)); Assert.Equal("First linesecond line", string.Concat(ps[2].Descendants(a + "t").Select(k => k.Value))); Directory.Delete(root, true);
    }

    [Fact]
    public void F155_3_fichiers_refuses_et_reperes_des_quiz()
    {
        var d = Path.Combine(Path.GetTempPath(), "x-" + Guid.NewGuid().ToString("N") + ".xliff"); foreach (var bad in new[] { "bonjour", "<a/>", "<xliff version='2.1' srcLang='fr' xmlns='urn:oasis:names:tc:xliff:document:2.0'><file id='f'/></xliff>" }) { File.WriteAllText(d, bad); Assert.Throws<InvalidDataException>(() => Xliff.Read(d)); } File.Delete(d);
        var s = "La **racine** de $x^2$ : [[*deux|trois]] sur [le site](https://e.org/a) pour %NOM_APPRENANT%."; var t = Inline.Parse(s, true); Assert.Equal(s, Inline.Build(t, t)); Assert.DoesNotContain(t, k => k.Kind == TokKind.Text && Regex.IsMatch(k.V, @"\$|\*|\[\[|https")); Assert.False(Inline.SameMarks(t, t.Skip(2).ToList()));
        Assert.True(Loriot.AddIn.RibbonModel.Delivered(Loriot.AddIn.RibbonModel.Find("cmdTranslate")!.Lot));
    }
}
