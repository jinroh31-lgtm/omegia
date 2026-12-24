using System.IO.Compression;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loriot.Project;
using Loriot.Publish.Checks;
using Loriot.Publish.Module;
using Loriot.Publish.Scorm;
using Xunit;

namespace Loriot.Publish.Tests;

public static class Paths
{
    public static string Src()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "global.json"))) d = d.Parent;
        return d!.FullName;
    }
    public static string Fixtures => Path.Combine(Src(), "web", "fixtures");
    public static string Runtime => Path.Combine(Src(), "web", "dist", "player-runtime");
    public static JsonObject SampleModel() => JsonNode.Parse(File.ReadAllText(Path.Combine(Fixtures, "sample-model.json")))!.AsObject();
    public static ISceneProvider Scene()
    {
        var map = JsonNode.Parse(File.ReadAllText(Path.Combine(Fixtures, "sample-assets.json")))!.AsObject();
        return new PassThroughSceneProvider(id => (string?)map[id] is { } f ? Path.Combine(Fixtures, "assets", f) : null);
    }
}

public sealed class TmpDir : IDisposable
{
    public string Dir { get; } = Path.Combine(Path.GetTempPath(), "eaps-pub", Guid.NewGuid().ToString("N")[..8]);
    public TmpDir() { Directory.CreateDirectory(Dir); }
    public string P(params string[] p) => Path.Combine(new[] { Dir }.Concat(p).ToArray());
    public void Dispose() { try { Directory.Delete(Dir, true); } catch (IOException) { } }
}

public class PublishTests
{
    internal static ProjectDocument Project(JsonObject model)
    {
        var p = ProjectDocument.New("3f2a1b4c-0000-4000-8000-000000000001", "demo.pptx", "Module de démonstration");
        p.SyncSlideOrder(((JsonArray)model["slides"]!).Select(s => long.Parse(((string)s!["key"]!)[1..])).ToList());
        return p;
    }

    private static PublishResult Pub(string outDir, LmsTarget lms = LmsTarget.None, JsonObject? model = null, ProjectDocument? project = null, bool confirm = false)
    {
        Assert.True(File.Exists(Path.Combine(Paths.Runtime, "runtime-manifest.json")), "construire d'abord le runtime : node scripts/build-player.mjs");
        model ??= Paths.SampleModel();
        return new ModulePublisher(Paths.Scene()).Publish(model, project ?? Project(model),
            new PublishOptions { OutputDir = outDir, RuntimeDir = Paths.Runtime, Lms = lms, PresentationDir = Paths.Fixtures, Keywords = new[] { "démo", "animations" }, Description = "Module d'essai", ConfirmNonEmpty = confirm });
    }

    [Theory]
    [InlineData(LmsTarget.Scorm12)]
    [InlineData(LmsTarget.Scorm2004Second)]
    [InlineData(LmsTarget.Scorm2004Third)]
    [InlineData(LmsTarget.Scorm2004Fourth)]
    public void F145_1_manifeste_valide_contre_les_schemas_ADL(LmsTarget lms)
    {
        using var t = new TmpDir();
        var r = Pub(t.P("module"), lms);
        var errors = ScormValidator.Validate(r.ModuleDir, lms);
        Assert.True(errors.Count == 0, string.Join("\n", errors));
        Assert.NotNull(r.ZipPath);
        using var z = ZipFile.OpenRead(r.ZipPath!);
        Assert.Contains(z.Entries, e => e.FullName == "imsmanifest.xml");
        Assert.Contains(z.Entries, e => e.FullName.EndsWith(".xsd", StringComparison.Ordinal) && !e.FullName.Contains('/'));
        Assert.All(z.Entries, e => Assert.Matches("^[A-Za-z0-9._/-]+$", e.FullName)); // noms ASCII normalisés
    }

    [Fact]
    public void F189_ordre_de_lecture_du_projet_dans_le_module_publie()
    {
        using var t = new TmpDir(); var model = Paths.SampleModel(); var p = Project(model); var s = (JsonObject)model["slides"]![0]!; var key = (string)s["key"]!; var host = ReadingOrder.Host(s); Assert.True(host.Count > 1);
        List<string> Order(string d)
        {
            new ModulePublisher(Paths.Scene()).Publish(model, p, new PublishOptions { OutputDir = t.P(d), RuntimeDir = Paths.Runtime, Lms = LmsTarget.None, PresentationDir = Paths.Fixtures });
            var js = Directory.GetFiles(Path.Combine(t.P(d), "data", "s")).Select(File.ReadAllText).First(x => x.StartsWith("LRT.put(\"s/" + key + "\"", StringComparison.Ordinal)); var put = js[(js.IndexOf(',') + 1)..js.LastIndexOf(')')];
            return ReadingOrder.Host(JsonNode.Parse((string)JsonNode.Parse(put)!)!["slide"]!.AsObject());
        }
        Assert.Equal(host, Order("a")); if (p.Slides[key] is not JsonObject set) p.Slides[key] = set = new JsonObject(); var back = host.AsEnumerable().Reverse().ToList(); ReadingOrder.Save(set, back); Assert.Equal(back, Order("b")); Assert.Equal(host, ReadingOrder.Host(s));
    }

    private static CourseVersion Version(string lang, ProjectDocument main, string? content = null)
    {
        var m = Paths.SampleModel(); var p = ProjectDocument.Parse(main.ToBytes()); p.Root["projectId"] = Guid.NewGuid().ToString("D"); p.Course["lang"] = lang; p.Course["title"] = "Demo " + lang; p.Course["translatedFrom"] = main.ProjectId;
        return new CourseVersion(m, p, Paths.Scene(), content, Paths.Fixtures);
    }

    [Theory]
    [InlineData(LmsTarget.Scorm12)]
    [InlineData(LmsTarget.Scorm2004Fourth)]
    public void F156_un_seul_paquet_pour_deux_langues_images_ecrites_une_fois(LmsTarget lms)
    {
        using var t = new TmpDir(); var model = Paths.SampleModel(); var p = Project(model);
        string Media(string dir, string text) { Directory.CreateDirectory(Path.Combine(t.P(dir), "media")); Directory.CreateDirectory(Path.Combine(t.P(dir), "contents")); File.WriteAllText(Path.Combine(t.P(dir), "media", "voix.wav"), text); File.WriteAllText(Path.Combine(t.P(dir), "contents", "narration.json"), "{\"format\":\"omegia.narration\",\"version\":1,\"slides\":{\"" + (string)model["slides"]![0]!["key"]! + "\":{\"track\":{\"ref\":\"media/voix.wav\",\"ms\":1000}}}}"); return t.P(dir); }
        var o = new PublishOptions { OutputDir = t.P("m"), RuntimeDir = Paths.Runtime, Lms = lms, PresentationDir = Paths.Fixtures, ContentDir = Media("fr", "voix française"), Versions = new[] { Version("en", p, Media("en", "english voice")) } };
        var one = Pub(t.P("seul"), lms); var r = new ModulePublisher(Paths.Scene()).Publish(model, p, o); Assert.Empty(ScormValidator.Validate(r.ModuleDir, lms));
        string[] Rel(string d, string sub) => Directory.Exists(Path.Combine(d, sub)) ? Directory.GetFiles(Path.Combine(d, sub), "*", SearchOption.AllDirectories).Select(f => Path.GetRelativePath(d, f)).Order().ToArray() : Array.Empty<string>();
        Assert.Equal(Rel(one.ModuleDir, "m"), Rel(r.ModuleDir, "m")); Assert.Equal(2, Rel(r.ModuleDir, "media").Length);
        Assert.Single(System.Xml.Linq.XDocument.Load(Path.Combine(r.ModuleDir, "imsmanifest.xml")).Descendants(), e => e.Name.LocalName == "resource");
        Assert.False(File.Exists(Path.Combine(r.ModuleDir, "data", "course.js"))); Assert.Contains("data-langs", File.ReadAllText(Path.Combine(r.ModuleDir, "index.html"))); Assert.DoesNotContain("data-langs", File.ReadAllText(Path.Combine(one.ModuleDir, "index.html")));
        var en = File.ReadAllText(Path.Combine(r.ModuleDir, "data", "en", "player.js")); var renamed = Rel(r.ModuleDir, "media").Select(Path.GetFileName).Single(f => f != "voix.wav")!; Assert.Contains(renamed, en); Assert.StartsWith("LRT.put(\"en/player\"", en);
        Assert.Equal("english voice", File.ReadAllText(Path.Combine(r.ModuleDir, "media", renamed)));
    }

    [Fact]
    public void F144_paquet_protege_valide_republie_a_l_identique_et_aucun_reglage_dans_l_apercu()
    {
        using var t = new TmpDir(); var model = Paths.SampleModel(); var p = Project(model); Protection.SetPassword(p, "Été 2027 !"); Assert.DoesNotContain("2027", p.Course["protect"]!.ToJsonString());
        PublishOptions O(string d, bool on) => new() { OutputDir = t.P(d), RuntimeDir = Paths.Runtime, Lms = LmsTarget.Scorm2004Fourth, PresentationDir = Paths.Fixtures, Protect = on }; var r = new ModulePublisher(Paths.Scene()).Publish(model, p, O("m", true)); Assert.Empty(ScormValidator.Validate(r.ModuleDir, LmsTarget.Scorm2004Fourth));
        Assert.False(Directory.Exists(Path.Combine(r.ModuleDir, "m"))); Assert.False(File.Exists(Path.Combine(r.ModuleDir, "a11y.html"))); Assert.Equal(0, new ModulePublisher(Paths.Scene()).Publish(model, p, O("m", true)).Written); Assert.False(File.Exists(Path.Combine(new ModulePublisher(Paths.Scene()).Publish(model, p, O("apercu", false)).ModuleDir, "data", "lock.js")));
        var k = (JsonObject)p.Course["protect"]!["password"]!; Assert.Equal((string)k["key"]!, Convert.ToBase64String(Protection.Derive("E\u0301te\u0301 2027 !", Convert.FromBase64String((string)k["salt"]!), Protection.Iterations)));   // accents décomposés
        Protection.SetPassword(p, null); Assert.Null(p.Course["protect"]);
    }

    [Theory]
    [InlineData("https://www.Exemple.fr/cours?x=1", "exemple.fr")]
    [InlineData("formation.exemple.org:8080", "formation.exemple.org")]
    [InlineData("*.exemple.fr", "exemple.fr")]
    [InlineData("école.fr", "xn--cole-9oa.fr")]
    [InlineData("pas un site", null)]
    [InlineData("a_b", null)]
    public void F144_adresses_de_sites(string text, string? site) => Assert.Equal(site, Protection.Domain(text));

    [Fact]
    public void F156_deux_fois_la_meme_langue_refuse()
    {
        using var t = new TmpDir(); var model = Paths.SampleModel(); var p = Project(model);
        var x = Assert.Throws<PublishRefusedException>(() => new ModulePublisher(Paths.Scene()).Publish(model, p, new PublishOptions { OutputDir = t.P("m"), RuntimeDir = Paths.Runtime, Versions = new[] { Version((string)p.Course["lang"]!, p) } }));
        Assert.Equal("sameLanguage", x.Code); Assert.False(Directory.Exists(t.P("m")));
        Assert.Equal("Français", LanguagePack.NativeName("fr")); Assert.Equal("English", LanguagePack.NativeName("en"));
    }

    [Fact]
    public void F209_manifeste_invalide_liste_les_erreurs()
    {
        using var t = new TmpDir();
        var r = Pub(t.P("m"), LmsTarget.Scorm2004Fourth);
        var mf = Path.Combine(r.ModuleDir, "imsmanifest.xml");
        File.WriteAllText(mf, File.ReadAllText(mf).Replace("<organizations", "<inconnu/><organizations"));
        File.Delete(Path.Combine(r.ModuleDir, "data", "course.js"));
        var errors = ScormValidator.Validate(r.ModuleDir, LmsTarget.Scorm2004Fourth);
        Assert.Contains(errors, e => e.StartsWith("manifeste", StringComparison.Ordinal));
        Assert.Contains(errors, e => e.Contains("data/course.js"));
    }

    [Fact]
    public void Identifiant_invalide_corrige_et_signale()
    {
        Assert.Equal("OMEG-1-cours-a", ScormManifest.SanitizeId("1 cours à", out var c));
        Assert.True(c);
        Assert.Equal("Cours_1", ScormManifest.SanitizeId("Cours_1", out c));
        Assert.False(c);
    }

    [Fact]
    public void F041_F057_narration_publiee_seule_la_piste_fond_sonore_et_controle()
    {
        using var t = new TmpDir(); var content = t.P("c"); Directory.CreateDirectory(Path.Combine(content, "contents")); Directory.CreateDirectory(Path.Combine(content, "media"));
        foreach (var f in new[] { "piste.m4a", "source.wav", "fond.mp3" }) File.WriteAllBytes(Path.Combine(content, "media", f), new byte[50]);
        JsonObject Slide(string text) => JsonNode.Parse("{\"timing\":{\"main\":[],\"interactive\":[]},\"layers\":[],\"notes\":{\"paragraphs\":[{\"runs\":[{\"text\":\"" + text + "\"}]},{\"runs\":[{\"text\":\"b\"}]}]}}")!.AsObject();
        Assert.Equal("a\nb", NarrationContent.Notes(Slide("a"))); var model = Paths.SampleModel(); var keys = ((JsonArray)model["slides"]!).Select(s => (string)s!["key"]!).ToList(); var k = keys[0];
        void Write(string slide) => File.WriteAllText(NarrationContent.FileOf(content), "{\"format\":\"omegia.narration\",\"version\":1,\"slides\":{\"" + k + "\":" + slide + "},\"music\":[{\"ref\":\"media/fond.mp3\",\"from\":\"" + k + "\",\"to\":\"" + keys[^1] + "\",\"volume\":0.4,\"duck\":10},{\"ref\":\"../x.mp3\"}]}");
        Write("{\"clips\":[{\"ref\":\"media/source.wav\"}],\"track\":{\"ref\":\"media/piste.m4a\",\"ms\":2000},\"tail\":500,\"marks\":[{\"k\":\"x\",\"t\":900}]}");
        var p = Project(model); var o = t.P("m"); new ModulePublisher(Paths.Scene()).Publish(model, p, new PublishOptions { OutputDir = o, RuntimeDir = Paths.Runtime, PresentationDir = Paths.Fixtures, ContentDir = content });
        Assert.True(File.Exists(Path.Combine(o, "media", "piste.m4a"))); Assert.False(File.Exists(Path.Combine(o, "media", "source.wav"))); Assert.True(File.Exists(Path.Combine(o, "media", "fond.mp3"))); var cfg = PlayerConfigBuilder.Build(p, ((JsonArray)model["slides"]!).OfType<JsonObject>().ToList(), null, "fr", content);
        Assert.Equal(2500, (double)cfg["slides"]![k]!["narration"]!["ms"]!); Assert.True((bool)cfg["slides"]![k]!["narration"]!["auto"]!); Assert.Single((JsonArray)cfg["music"]!); Assert.Equal(keys.Count, ((JsonArray)cfg["music"]![0]!["slides"]!).Count);
        List<string> Codes() => PrePublishCheck.Run(model, p, new CheckContext { ContentDir = content }).Select(i => i.Code).ToList(); Assert.Contains("narrationNoCaptions", Codes()); Assert.Contains("musicMissing", Codes()); Write("{\"clips\":[{\"ref\":\"media/source.wav\"}]}"); Assert.Contains("narrationNotReady", Codes());
    }

    [Fact]
    public void F142_lanceur_sans_script_ni_style_en_ligne_et_runtime_sans_ressource_distante()
    {
        using var t = new TmpDir();
        var r = Pub(t.P("m"));
        var html = File.ReadAllText(Path.Combine(r.ModuleDir, "index.html"));
        Assert.DoesNotMatch(new Regex("<script(?![^>]*\\bsrc=)[^>]*>", RegexOptions.IgnoreCase), html);
        Assert.DoesNotContain("<style", html, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotMatch(new Regex("\\sstyle=", RegexOptions.IgnoreCase), html);
        Assert.Contains("Content-Security-Policy", html);
        Assert.Contains("id=\"lrt-unsupported\" hidden", html);
        Assert.Contains("<noscript>", html);
        Assert.DoesNotMatch(new Regex(@"connect-src[^;]*https?:"), html); // hors suivi xAPI/cmi5, aucune connexion externe possible
        // Espaces de noms XML et identifiants du vocabulaire xAPI/cmi5 : des noms, jamais des adresses appelées.
        var ns = new Regex(@"http://www\.w3\.org/(2000/svg|1999/xhtml|1999/xlink|1998/Math/MathML)|http://adlnet\.gov/expapi/|https://w3id\.org/xapi/cmi5/|https://(www\.youtube-nocookie\.com/embed/|player\.vimeo\.com/video/|geo\.dailymotion\.com/player\.html)"); // F-063 : lecteurs appelés seulement pour une vidéo posée par l'auteur
        foreach (var f in Directory.EnumerateFiles(Path.Combine(r.ModuleDir, "lrt")).Where(f => f.EndsWith(".js") || f.EndsWith(".css")))
            Assert.DoesNotMatch(new Regex("https?://"), ns.Replace(File.ReadAllText(f), ""));
        Assert.True(File.Exists(Path.Combine(r.ModuleDir, "lrt", "LICENCES.txt")));
        Assert.True(File.Exists(Path.Combine(r.ModuleDir, "LORIOT-MANIFEST.json")));
        Assert.True(File.Exists(Path.Combine(r.ModuleDir, "a11y.html")));
    }

    [Fact]
    public void F192_republication_incrementale_et_zone_auteur_preservee()
    {
        using var t = new TmpDir();
        var dir = t.P("m");
        var first = Pub(dir);
        Assert.Equal(0, first.Unchanged);
        var index = Path.Combine(dir, "index.html");
        File.WriteAllText(index, File.ReadAllText(index).Replace(ModulePublisher.AuthorEnd, "<script src=\"mesure-audience.js\"></script>\n" + ModulePublisher.AuthorEnd));
        var second = Pub(dir);
        Assert.True(second.Unchanged > 10);
        Assert.True(second.Written <= 2, "écrits : " + second.Written);       // seul le lanceur (zone auteur) change
        Assert.Contains("mesure-audience.js", File.ReadAllText(index));
        // Diapositive retirée de la sélection : son fichier, et lui seul, est supprimé.
        var model = Paths.SampleModel();
        var keys = ((JsonArray)model["slides"]!).Select(s => (string)s!["key"]!).ToList();
        var third = new ModulePublisher(Paths.Scene()).Publish(model, Project(model), new PublishOptions { OutputDir = dir, RuntimeDir = Paths.Runtime, SlideSelection = keys.Take(2).ToList(), PresentationDir = Paths.Fixtures });
        Assert.True(third.Removed >= 1);
        Assert.False(File.Exists(Path.Combine(dir, "data", "s", keys[3] + ".js")));
    }

    [Fact]
    public void Deux_publications_identiques_octet_pour_octet()
    {
        using var t = new TmpDir();
        var a = Pub(t.P("a"), LmsTarget.Scorm2004Fourth); var b = Pub(t.P("b"), LmsTarget.Scorm2004Fourth);
        foreach (var f in Directory.EnumerateFiles(a.ModuleDir, "*", SearchOption.AllDirectories))
            Assert.Equal(File.ReadAllBytes(f), File.ReadAllBytes(Path.Combine(b.ModuleDir, Path.GetRelativePath(a.ModuleDir, f))));
        Assert.Equal(File.ReadAllBytes(a.ZipPath!), File.ReadAllBytes(b.ZipPath!));
    }

    [Fact]
    public void F141_dossier_cible_non_vide_et_chemin_trop_long()
    {
        using var t = new TmpDir();
        var dir = t.P("autre"); Directory.CreateDirectory(dir); File.WriteAllText(Path.Combine(dir, "a-moi.txt"), "x");
        var ex = Assert.Throws<PublishRefusedException>(() => Pub(dir));
        Assert.Equal("targetNotEmpty", ex.Code);
        Pub(dir, confirm: true);
        Assert.True(File.Exists(Path.Combine(dir, "a-moi.txt"))); // jamais de suppression hors du module
        var deep = t.P(new string('d', 120), new string('e', 120));
        Assert.Equal("pathTooLong", Assert.Throws<PublishRefusedException>(() => Pub(deep)).Code);
        Assert.False(Directory.Exists(deep));
    }

    [Fact]
    public void Donnees_LRT_put_et_reglages_du_projet_repris()
    {
        using var t = new TmpDir();
        var model = Paths.SampleModel();
        var p = Project(model);
        var k = (string)model["slides"]![1]!["key"]!;
        p.Slide(k)["titleOverride"] = "Titre saisi"; p.Slide(k)["locked"] = true;
        p.Slide(k)["advance"] = new JsonObject { ["onClick"] = false, ["mode"] = "auto", ["afterMs"] = 4000 };
        p.Course["navigation"] = "limited";
        var r = Pub(t.P("m"), model: model, project: p);
        var course = File.ReadAllText(Path.Combine(r.ModuleDir, "data", "course.js"));
        Assert.StartsWith("LRT.put(\"course\",\"", course);
        var json = JsonNode.Parse(Regex.Match(course, "^LRT.put\\(\"course\",(\".*\")\\);\\n$", RegexOptions.Singleline).Groups[1].Value.Let(s => System.Text.Json.JsonSerializer.Deserialize<string>(s)!))!;
        Assert.Equal("Titre saisi", (string?)json["slides"]![1]!["title"]);
        Assert.Equal("Omegia", (string?)json["product"]);
        var player = File.ReadAllText(Path.Combine(r.ModuleDir, "data", "player.js"));
        Assert.Contains("\\u0022locked\\u0022:true", player.Replace(" ", ""));
        Assert.Contains("limited", player);
    }
}

public static class Ext { public static TR Let<T, TR>(this T v, Func<T, TR> f) => f(v); }

public class CheckTests
{
    [Fact]
    public void F058_quiz_publie_avec_media_et_signale_ses_problemes()
    {
        using var t = new TmpDir(); var content = Path.Combine(Paths.Fixtures, "quiz"); var model = Paths.SampleModel(); var p = PublishTests.Project(model); var keys = model["slides"]!.AsArray().Select(s => (string)s!["key"]!).ToList();
        p.Slide(keys[1])["content"] = new JsonObject { ["quiz"] = "tous", ["gate"] = "pass", ["onFail"] = new JsonObject { ["kind"] = "slide", ["slide"] = "s999" } };
        p.Slide(keys[2])["content"] = new JsonObject { ["quiz"] = "absent" };
        var o = Path.Combine(t.Dir, "m"); var r = new ModulePublisher(Paths.Scene()).Publish(model, p, new PublishOptions { OutputDir = o, RuntimeDir = Paths.Runtime, PresentationDir = Paths.Fixtures, ContentDir = content });
        Assert.True(File.Exists(Path.Combine(o, "data", "q", "tous.js"))); Assert.True(File.Exists(Path.Combine(o, "media", "formes.png"))); Assert.Contains("quizIntrouvable:absent", r.Notes);
        var cfg = File.ReadAllText(Path.Combine(o, "data", "player.js")); Assert.Contains("\\u0022gate\\u0022: \\u0022pass\\u0022".Replace(": ", ":"), cfg.Replace(": ", ":")); Assert.DoesNotContain("s999", cfg); Assert.DoesNotContain("absent", cfg);
        var codes = PrePublishCheck.Run(model, p, new CheckContext { ContentDir = content }).Select(i => i.Code).ToList(); Assert.Contains("quizMissing", codes); Assert.Contains("quizTargetDeleted", codes);
    }

    [Fact]
    public void F060_F062_documents_et_contenus_web_publies_et_controles()
    {
        using var t = new TmpDir(); var c = Path.Combine(t.Dir, "contenu"); Directory.CreateDirectory(Path.Combine(c, "media")); Directory.CreateDirectory(Path.Combine(c, "web", "w1", "sons été")); File.WriteAllText(Path.Combine(c, "media", "doc-1.pdf"), "PDF"); File.WriteAllText(Path.Combine(c, "web", "w1", "index.html"), "x"); File.WriteAllText(Path.Combine(c, "web", "w1", "sons été", "a b.mp3"), "x");
        var model = Paths.SampleModel(); var p = PublishTests.Project(model); var keys = model["slides"]!.AsArray().Select(s => (string)s!["key"]!).ToList(); var nodes = model["slides"]![0]!["layers"]!.AsArray().OfType<JsonObject>().Where(n => n["kind"] != null).ToList();
        nodes[0]["action"] = new JsonObject { ["click"] = new JsonObject { ["kind"] = "file", ["path"] = "C:\\Users\\moi\\Guide.pdf" } };
        p.Course["docs"] = JsonNode.Parse("""[{"id":"a","title":"Guide","ref":"media/doc-1.pdf","name":"Guide.pdf"},{"id":"b","title":"Perdu","ref":"media/non.pdf","name":"non.pdf"},{"id":"c","title":"Lien","url":"ftp://x"},{"id":"d","title":"Mort","url":"https://a.fr","check":"gone"}]""");
        p.Slide(keys[1])["web"] = JsonNode.Parse("""[{"id":"a","title":"","mode":"file","dir":"w1","entry":"index.html"},{"id":"b","title":"B","mode":"file","dir":"absent","entry":"index.html"},{"id":"c","title":"C","mode":"url","url":"http://a.fr","check":"refused"},{"id":"d","title":"D","mode":"code","code":" "}]"""); p.Slide(keys[2])["content"] = new JsonObject { ["quiz"] = "x" }; p.Slide(keys[2])["web"] = JsonNode.Parse("""[{"id":"e","title":"E","url":"https://a.fr"}]"""); Protection.SetPassword(p, "x"); p.Course["skin"] = "none";
        var codes = PrePublishCheck.Run(model, p, new CheckContext { ContentDir = c, PresentationDir = t.Dir }).Select(i => i.Code).ToHashSet(); foreach (var k in new[] { "docMissing", "docAddress", "docGone", "docsNoSkin", "webTitle", "webMissing", "webRefused", "webHttp", "webOnline", "webEmpty", "webOnQuiz", "webClear" }) Assert.Contains(k, codes); Assert.DoesNotContain("brokenFileLink", codes);
        Protection.SetPassword(p, null); var o = Path.Combine(t.Dir, "m"); var r = new ModulePublisher(Paths.Scene()).Publish(model, p, new PublishOptions { OutputDir = o, RuntimeDir = Paths.Runtime, PresentationDir = t.Dir, ContentDir = c, Lms = LmsTarget.Scorm12 });
        Assert.True(File.Exists(Path.Combine(o, "files", "_documents", "Guide.pdf"))); Assert.True(File.Exists(Path.Combine(o, "web", "w1", "sons été", "a b.mp3"))); var slide = File.ReadAllText(Path.Combine(o, "data", "s", keys[0] + ".js")); Assert.Contains("_documents/Guide.pdf", slide); Assert.DoesNotContain("Users", slide); Assert.DoesNotContain(r.Notes, n => n.StartsWith("lien", StringComparison.Ordinal));
        Assert.Contains("web/w1/sons%20%C3%A9t%C3%A9/a%20b.mp3", File.ReadAllText(Path.Combine(o, "imsmanifest.xml"))); Assert.Contains("mediaIntrouvable:media/non.pdf", r.Notes); Assert.Contains("frame-src 'self' https: http:", File.ReadAllText(Path.Combine(o, "index.html")));
    }

    /// <summary>F-208_1 : présentation de test contenant un exemplaire de chaque problème.</summary>
    [Fact]
    public void F208_1_chaque_probleme_liste_une_fois_avec_sa_localisation()
    {
        var model = JsonNode.Parse("""
        {"format":"loriot.model","slideSize":{"cx":12192000,"cy":6858000},
         "fonts":[{"name":"Police Propriétaire","embeddable":false,"present":true,"embeddedInPptx":false}],
         "media":[{"id":"vid1","type":"video","source":{"online":"lien"},"mime":"video/mp4","browserPlayable":true}],
         "slides":[
          {"key":"s1","hidden":false,"title":{"auto":"Un"},"layers":[
             {"kind":"picture","id":"s1/o2","name":"Photo bijoux","image":"img","fidelity":{"status":"exact"}},
             {"kind":"shape","id":"s1/o3","name":"Bouton","fidelity":{"status":"unsupported"},"action":{"click":{"kind":"slide","slide":"s99"}},
              "text":{"paragraphs":[{"runs":[{"text":"Hygiene des mainz","link":{"kind":"file","path":"absent.pdf"}}]}]}},
             {"kind":"media","id":"s1/o4","name":"Vidéo","media":"vid1","altText":"vidéo","fidelity":{"status":"exact"}},
             {"kind":"shape","id":"s1/o5","name":"Macro","fidelity":{"status":"exact"},"action":{"click":{"kind":"unsupported","what":"macro"}}}],
           "timing":{"main":[{"index":0,"effects":[
             {"id":"s1/e1","kind":"entr.fly","fidelity":{"status":"approx"},"target":{"node":"s1/o3"},"source":{"omDisplayName":"Voler"}},
             {"id":"s1/e2","kind":"entr.x","fidelity":{"status":"fallback"},"target":{"node":"s1/o3"},"source":{}}]}],"interactive":[]}},
          {"key":"s2","hidden":false,"title":{"auto":"Deux"},"layers":[],"timing":{"main":[],"interactive":[]}}
         ]}
        """)!.AsObject();
        var p = ProjectDocument.New("id", "t.pptx", "T");
        p.SyncSlideOrder(new long[] { 1, 2 });
        p.Slide("s2")["advance"] = new JsonObject { ["onClick"] = false, ["mode"] = "none" };
        p.Slide("s1")["nav"] = new JsonObject { ["next"] = new JsonObject { ["kind"] = "slide", ["slide"] = "s77" } };
        var spell = new FakeSpell();
        var issues = PrePublishCheck.Run(model, p, new CheckContext { Lms = LmsTarget.Scorm2004Fourth, DeclaredLmsSupports = new[] { LmsTarget.Scorm12 }, PresentationDir = Path.GetTempPath(), Spell = spell });
        var expected = new (string Code, string? Slide, string? Obj)[]
        {
            ("effectApprox", "s1", "s1/o3"), ("effectFallback", "s1", "s1/o3"), ("objectUnsupported", "s1", "s1/o3"),
            ("missingAlt", "s1", "s1/o2"), ("onlineMedia", "s1", "s1/o4"), ("brokenSlideLink", "s1", "s1/o3"),
            ("brokenFileLink", "s1", "s1/o3"), ("actionNotKept", "s1", "s1/o5"), ("navTargetDeleted", "s1", null),
            ("deadEnd", "s2", null), ("spelling", "s1", null), ("fontSubstitution", null, null), ("lmsStandardUnsupported", null, null),
        };
        foreach (var e in expected)
            Assert.Single(issues, i => i.Code == e.Code && i.Slide == e.Slide && i.Object == e.Obj);
        Assert.True(PrePublishCheck.CanPublish(issues));
        Assert.Equal("« Photo bijoux » n'a pas de texte alternatif. Ajoutez-le avec la commande « Descriptions ».", issues.First(i => i.Code == "missingAlt").Message("fr"));
        Assert.All(issues, i => Assert.DoesNotContain("{", i.Message("fr")));
        // Faux positif : ajout au dictionnaire personnel.
        var again = PrePublishCheck.Run(model, p, new CheckContext { Spell = spell, PersonalDictionary = w => w == "mainz" });
        Assert.DoesNotContain(again, i => i.Code == "spelling");
    }

    [Fact]
    public void Erreur_bloquante_aucune_diapositive_visible()
    {
        var model = JsonNode.Parse("""{"slides":[{"key":"s1","hidden":true,"title":{"auto":"A"},"layers":[],"timing":{"main":[],"interactive":[]}}]}""")!.AsObject();
        var issues = PrePublishCheck.Run(model, ProjectDocument.New("i", "a.pptx", "A"), new CheckContext());
        Assert.False(PrePublishCheck.CanPublish(issues));
    }

    [Fact]
    public void Tous_les_codes_ont_un_texte_francais_et_anglais()
    {
        foreach (var c in CheckMessages.Codes)
        {
            Assert.NotEqual(c, CheckMessages.Format("fr", c, new Dictionary<string, string>()));
            Assert.NotEqual(c, CheckMessages.Format("en", c, new Dictionary<string, string>()));
        }
    }

    private sealed class FakeSpell : ISpellChecker
    {
        public IReadOnlyList<string>? Misspelled(string text, string lang) => text.Split(' ').Where(w => w == "mainz").ToList();
    }

    /// <summary>La recherche du module porte sur le texte des formes, des tableaux et des diagrammes, et sur les noms des graphiques.</summary>
    [Fact]
    public void F060_la_recherche_voit_le_texte_de_chaque_objet()
    {
        const string T = "{\"paragraphs\":[{\"runs\":[{\"text\":\"MOT\"}]}]}"; string W(string w) => T.Replace("MOT", w);
        var l = System.Text.Json.Nodes.JsonNode.Parse($"[{{\"kind\":\"shape\",\"text\":{W("forme")}}},{{\"kind\":\"table\",\"rows\":[{{\"cells\":[{{\"text\":{W("cellule")}}}]}}]}},{{\"kind\":\"diagram\",\"children\":[{{\"kind\":\"shape\",\"text\":{W("noeud")}}}]}},{{\"kind\":\"chart\",\"groups\":[{{\"series\":[{{\"name\":\"ventes\",\"cats\":[\"nord\",\"\\u0001m/d/yyyy\\u000137261\"],\"values\":[1,2]}}]}}]}}]");
        var t = Loriot.Publish.Module.SearchIndexBuilder.TextOf(l); foreach (var w in new[] { "forme", "cellule", "noeud", "ventes", "nord" }) Assert.Contains(w, t); Assert.DoesNotContain("yyyy", t);
    }
}
