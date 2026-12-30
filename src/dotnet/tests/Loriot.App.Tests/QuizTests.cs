using System.Text.Json;
using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Project;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public class QuizTests
{
    private static string Dir() { var d = Path.Combine(Path.GetTempPath(), "eaps-quiz-" + Guid.NewGuid().ToString("N")[..8]); Directory.CreateDirectory(d); return d; }
    private static JsonObject Quiz(string id = "q1") => JsonNode.Parse($$"""{"format":"omegia.quiz","version":1,"id":"{{id}}","title":"Titre","lang":"fr","kind":"graded","settings":{},"groups":[{"id":"g","title":"G","mode":"all","questions":[{"id":"a","type":"single","prompt":"P","choices":[]}]}]}""")!.AsObject();

    [Fact]
    public void Quiz_enregistre_liste_copie_avec_ses_medias()
    {
        var d = Dir(); var e = Dir(); var png = Path.Combine(d, "image.PNG"); File.WriteAllBytes(png, new byte[] { 1, 2, 3 });
        var s = new QuizStore(d); var r = s.ImportMedia(png); Assert.StartsWith("media/q", r); Assert.Equal(r, s.ImportMedia(png));
        var q = Quiz(); q["groups"]![0]!["questions"]![0]!["media"] = new JsonObject { ["kind"] = "image", ["ref"] = r }; s.Save(q);
        Assert.Equal(("q1", "Titre", 1), s.List().Single());
        var t = new QuizStore(e); var c = t.CopyFrom(s, "q1"); t.Save(c); Assert.NotEqual("q1", (string)c["id"]!); Assert.NotNull(QuizContent.MediaFile(e, r));
        Assert.Throws<InvalidDataException>(() => s.ImportMedia(Path.Combine(d, "x.exe")));
        var n = Quiz(); n["version"] = 2; Assert.True(QuizStore.ReadOnly(n)); Assert.Throws<InvalidOperationException>(() => s.Save(n));
        Assert.Null(QuizContent.MediaFile(d, "media/../image.PNG")); Assert.Null(s.Load("../../q1"));
        Directory.Delete(d, true); Directory.Delete(e, true);
    }

    [Fact]
    public void F097_activite_rangee_copiee_et_publiee_seule()
    {
        var d = Dir(); var d2 = Dir(); var st = new QuizStore(d, ContentKind.Activity); var png = new byte[20]; new byte[] { 0x89, 0x50, 0x4E, 0x47 }.CopyTo(png, 0); var r = st.SaveImage(png); Assert.EndsWith(".png", r); Assert.Throws<InvalidDataException>(() => st.SaveImage(new byte[20]));
        var a = JsonNode.Parse("{\"format\":\"omegia.activity\",\"version\":1,\"id\":\"a1\",\"title\":\"Essai\",\"lang\":\"fr\",\"def\":{\"drive\":true},\"items\":[{\"id\":\"e\",\"media\":{\"kind\":\"image\",\"ref\":\"" + r + "\"}}]}")!.AsObject(); st.Save(a);
        Assert.Equal(("a1", "Essai", 1), Assert.Single(st.List())); Assert.Empty(new QuizStore(d).List()); Assert.Null(new QuizStore(d).Load("a1")); Assert.Throws<InvalidDataException>(() => new QuizStore(d).Save(a));
        var copy = new QuizStore(d2, ContentKind.Activity).CopyFrom(st, "a1"); Assert.NotNull(QuizContent.MediaFile(d2, r)); Assert.NotEqual("a1", (string?)copy["id"]);
        var (model, project) = QuizContent.Standalone(a, ContentKind.Activity); Assert.Equal("a1", (string?)project.Slides["s1"]!["content"]!["activity"]); Assert.Equal(ContentKind.Activity, ContentKind.Of(project.Slides["s1"]!["content"] as JsonObject)); Assert.Equal(ContentKind.Quiz, ContentKind.Of(null));
        var cfg = PlayerConfigBuilder.Build(project, (model["slides"] as JsonArray)!.OfType<JsonObject>().ToList(), null, "fr", d); Assert.Equal("activity", (string?)cfg["slides"]!["s1"]!["content"]!["kind"]); Assert.True((bool)cfg["slides"]!["s1"]!["content"]!["drive"]!); Directory.Delete(d, true); Directory.Delete(d2, true);
    }

    [Fact]
    public void F122_livre_range_compte_copie_publie_et_reglages()
    {
        var d = Dir(); var d2 = Dir(); var st = new QuizStore(d, ContentKind.Book); var r = st.SaveFile(new byte[] { 1, 2, 3 }, ".webp"); var t = st.SaveFile(new byte[] { 4 }, ".webp");
        var b = JsonNode.Parse("{\"format\":\"omegia.book\",\"version\":1,\"id\":\"b1\",\"title\":\"Guide\",\"lang\":\"fr\",\"pages\":[{\"img\":{\"ref\":\"" + r + "\"},\"thumb\":{\"ref\":\"" + t + "\"}}]}")!.AsObject(); st.Save(b); Assert.Equal(("b1", "Guide", 1), Assert.Single(st.List()));
        new QuizStore(d2, ContentKind.Book).CopyFrom(st, "b1"); Assert.NotNull(QuizContent.MediaFile(d2, r)); Assert.NotNull(QuizContent.MediaFile(d2, t)); var (model, project) = QuizContent.Standalone(b, ContentKind.Book); project.Slides["s1"]!["content"]!["gate"] = "attempt"; Assert.Equal(ContentKind.Book, ContentKind.Of(project.Slides["s1"]!["content"] as JsonObject)); Assert.False(QuizContent.GradedContent(d, project.Slides["s1"]!["content"] as JsonObject));
        var cfg = PlayerConfigBuilder.Build(project, (model["slides"] as JsonArray)!.OfType<JsonObject>().ToList(), null, "fr", d)["slides"]!["s1"]!["content"]!; Assert.Equal(("book", "b1", "attempt"), ((string)cfg["kind"]!, (string)cfg["book"]!, (string)cfg["gate"]!)); Assert.Equal("text/javascript; charset=utf-8", Mime(d, "a.mjs")); Assert.Equal("application/wasm", Mime(d, "a.wasm")); Directory.Delete(d, true); Directory.Delete(d2, true);
    }
    private static string Mime(string d, string n) { File.WriteAllText(Path.Combine(d, n), "x"); var l = new LocalRouter(); l.Map("ui", d); return l.Handle(LocalRouter.Origin + "/ui/" + n).Headers.Split("\r\n")[0]["Content-Type: ".Length..]; }

    [Fact]
    public void F089_F091_dialogue_range_publie_seul_personnage_echange()
    {
        var d = Dir(); var d2 = Dir(); var st = new QuizStore(d, ContentKind.Dialogue); var photo = Path.Combine(d, "p.webp"); File.WriteAllBytes(photo, new byte[] { 1, 2, 3, 4 }); var r = st.ImportMedia(photo);
        var cast = JsonNode.Parse("{\"id\":\"c\",\"name\":\"Paul\",\"photos\":{\"neutral\":{\"kind\":\"image\",\"ref\":\"" + r + "\"},\"positive\":{\"kind\":\"image\",\"ref\":\"media/absente.png\"}}}")!.AsObject();
        var f = Path.Combine(d, "paul.json"); st.ExportCast(f, cast); var other = new QuizStore(d2, ContentKind.Dialogue); var got = other.ImportCast(f)!; Assert.Equal("Paul", (string?)got["name"]); Assert.NotNull(QuizContent.MediaFile(d2, (string)got["photos"]!["neutral"]!["ref"]!)); Assert.Null(got["photos"]!["positive"]);
        foreach (var bad in new[] { "{", "[]", "{\"format\":\"autre\"}", File.ReadAllText(f).Replace(r, "media/x.exe") }) { File.WriteAllText(f, bad); Assert.Null(other.ImportCast(f)); }
        Assert.Throws<InvalidDataException>(() => st.SaveSound(new byte[10], ".m4a")); Assert.EndsWith(".m4a", st.SaveSound(new byte[60], ".m4a"));
        var root = AppContext.BaseDirectory; while (!File.Exists(Path.Combine(root, "Loriot.sln"))) root = Path.GetDirectoryName(root)!;
        var g = JsonNode.Parse(File.ReadAllText(Path.Combine(root, "web", "fixtures", "quiz", "contents", "client.dialogue.json")))!.AsObject(); st.Save(g); Assert.Equal(("client", "Un client mécontent"), (Assert.Single(st.List()).Id, st.List()[0].Title)); Assert.Empty(new QuizStore(d, ContentKind.Activity).List());
        var (model, project) = QuizContent.Standalone(g, ContentKind.Dialogue); Assert.Equal("client", (string?)project.Slides["s1"]!["content"]!["dialogue"]);
        var cfg = PlayerConfigBuilder.Build(project, (model["slides"] as JsonArray)!.OfType<JsonObject>().ToList(), null, "fr", d); Assert.Equal("dialogue", (string?)cfg["slides"]!["s1"]!["content"]!["kind"]); Directory.Delete(d, true); Directory.Delete(d2, true);
    }

    [Fact]
    public void F036_F041_camera_par_morceaux_publiee_et_enregistrement_powerpoint_signale()
    {
        var d = Dir(); var st = new NarrationStore(d); st.CameraPart(new byte[80], true, ".mp4"); st.CameraPart(new byte[80], false, ".mp4"); var r = st.CameraDone(".mp4"); Assert.Equal(160, new FileInfo(QuizContent.MediaFile(d, r)!).Length); Assert.Throws<InvalidDataException>(() => st.CameraPart(new byte[9], true, ".exe")); st.CameraPart(new byte[9], true, ".webm"); Assert.Throws<InvalidDataException>(() => st.CameraDone(".webm")); Assert.EndsWith(".m4a", st.Media.SaveFile(new byte[9], ".m4a")); Assert.Throws<InvalidDataException>(() => st.Media.SaveFile(new byte[9], ".exe"));
        var slide = JsonNode.Parse("{\"key\":\"s1\",\"layers\":[{\"kind\":\"group\",\"children\":[{\"kind\":\"media\",\"id\":\"s1/o9\",\"media\":\"x\",\"narration\":true,\"trim\":{\"startMs\":5,\"endMs\":6}}]}],\"transition\":{\"advance\":{\"onClick\":true,\"afterMs\":1000}},\"timing\":{\"firstStepAutomatic\":true,\"recorded\":[700],\"main\":[{\"index\":0,\"effects\":[{\"start\":\"afterPrevious\",\"delayMs\":0,\"durMs\":900},{\"start\":\"afterPrevious\",\"delayMs\":100,\"durMs\":500}]}],\"interactive\":[]}}")!.AsObject();
        var h = HostRecording.Of(slide)!; Assert.Equal("{\"node\":\"s1/o9\",\"from\":5,\"cut\":6,\"adv\":1000,\"clicks\":[700]}", h.ToJsonString()); Assert.Null(HostRecording.Of(JsonNode.Parse("{\"layers\":[]}")!.AsObject()));
        var model = new JsonObject { ["slides"] = new JsonArray(slide) }; var p = QuizContent.Standalone(new JsonObject { ["id"] = "x", ["title"] = "x" }, ContentKind.Quiz).Item2; p.Slides.Remove("s1");
        void Nar(string s) => st.Save(JsonNode.Parse("{\"slides\":{\"s1\":" + s + "}}")!.AsObject()); List<string> Codes() => Loriot.Publish.Checks.PrePublishCheck.Run(model, p, new Loriot.Publish.Checks.CheckContext { ContentDir = d }).Select(i => i.Code).ToList();
        Assert.Contains("advanceShort", Codes()); var clip = "\"clips\":[{\"ref\":\"media/a.wav\"}],\"cams\":[{\"src\":\"" + r + "\",\"segs\":[[0,0,10]]},{\"src\":\"media/perdue.mp4\",\"segs\":[[0,0,10]]}]"; Nar("{" + clip + "}"); Assert.Contains("hostNarrationTwice", Codes()); Assert.Contains("cameraMissing", Codes());
        Nar("{" + clip + ",\"tail\":50,\"drop\":[\"s1/o9\"]}"); Assert.DoesNotContain("hostNarrationTwice", Codes()); var cfg = PlayerConfigBuilder.Build(p, new List<JsonObject> { slide }, null, "fr", d)["slides"]!["s1"]!["narration"]!; Assert.Single((JsonArray)cfg["cams"]!); Assert.Equal("s1/o9", (string?)cfg["drop"]![0]); Directory.Delete(d, true);
    }

    [Fact]
    public void F111_F195_capture_par_morceaux_refermee_reprise_apres_panne_ou_abandonnee()
    {
        var root = Dir(); var now = new DateTime(2026, 12, 22, 17, 5, 0); var st = VideoStore.New(root, now); Assert.Equal("Capture 2026-12-22 17h05", Path.GetFileName(st.Dir)); Assert.EndsWith("(2)", VideoStore.New(root, now).Dir); Assert.Null(VideoStore.FindInterrupted(root));
        st.Append("screen", new byte[] { 1, 2, 3 }, "v 1\n"); st.Append("screen", new byte[] { 4, 5 }, "f 2\n"); st.Append("mic", new byte[] { 9 }, "a\n"); var back = VideoStore.FindInterrupted(root)!; Assert.Equal(st.Dir, back.Dir); var l = back.Interrupted(); Assert.Equal(2, l.Count); Assert.Equal((5L, "v 1\nf 2\n"), ((long)l[0]!["size"]!, (string)l[0]!["log"]!));
        var head = new byte[40]; var f = st.Finish("screen", head, 4); Assert.Equal(44, new FileInfo(f).Length); Assert.EndsWith(".mp4", f); Assert.Equal(f, QuizContent.MediaFile(st.Dir, VideoStore.Ref(f))); Assert.Throws<InvalidDataException>(() => st.Finish("mic", head, 99)); Assert.EndsWith(".m4a", st.Finish("mic", head)); Assert.Empty(st.Interrupted()); Assert.Throws<InvalidDataException>(() => st.Append("../x", new byte[1], ""));
        st.Append("export", new byte[] { 7 }, "jamais écrit"); Assert.Empty(Directory.GetFiles(st.Media, "*.log")); var to = Path.Combine(root, "sortie.mp4"); Assert.Equal(to, st.Finish("export", head, null, to)); Assert.Equal(41, new FileInfo(to).Length);
        Assert.Null(st.Load()); st.Save(JsonNode.Parse("{\"format\":\"omegia.video\",\"version\":1,\"id\":\"a\"}")!.AsObject()); Assert.Equal("a", (string?)st.Load()!["id"]); Assert.Throws<InvalidDataException>(() => st.Save(new JsonObject())); File.WriteAllText(st.ProjectFile, "{\"format\":\"omegia.video\",\"version\":2}"); Assert.NotNull(st.Load()); File.WriteAllText(st.ProjectFile, "{\"format\":\"omegia.video\",\"version\":3}"); Assert.Null(st.Load());
        var pic = Path.Combine(root, "Mon Image.PNG"); File.WriteAllBytes(pic, new byte[] { 1, 2, 3 }); var r1 = st.Import(pic, "film"); Assert.StartsWith("media/ajout-", r1); Assert.EndsWith(".png", r1); Assert.Equal(r1, st.Import(pic, "image")); Assert.True(File.Exists(Path.Combine(st.Dir, r1))); Assert.Throws<InvalidDataException>(() => st.Import(pic, "audio")); Assert.Throws<InvalidDataException>(() => st.Import(pic, "autre"));
        var gone = VideoStore.New(root, now); gone.Append("cam", new byte[1], "x"); gone.Drop(VideoStore.Tracks); gone.RemoveIfEmpty(); Assert.False(Directory.Exists(gone.Dir)); st.RemoveIfEmpty(); Assert.True(File.Exists(f)); Directory.Delete(root, true);
    }

    [Theory]
    [InlineData(0x53, true, false, false, false, false, "Ctrl + S")]
    [InlineData(0x53, false, false, false, false, false, null)]          // lettre tapée : jamais relevée
    [InlineData(0x53, false, false, true, false, false, null)]           // majuscule : idem
    [InlineData(0x30, true, true, false, false, true, null)]             // AltGr + à : le caractère @
    [InlineData(0x70, false, false, false, false, false, "F1")]
    [InlineData(0x2E, true, false, true, false, false, "Ctrl + Maj + Suppr")]
    [InlineData(0x44, false, false, false, true, false, "Windows + D")]
    [InlineData(0x11, true, false, false, false, false, null)]
    [InlineData(0x0D, false, false, false, false, false, null)]
    [InlineData(0x09, false, true, false, false, false, "Alt + Tab")]
    public void F110_seules_les_combinaisons_sont_relevees(int vk, bool ctrl, bool alt, bool shift, bool win, bool gr, string? want) => Assert.Equal(want, KeyNames.Of(vk, ctrl, alt, shift, win, gr, true));

    [Fact]
    public void F110_position_du_clic_dans_la_source()
    { Assert.Equal((0.5, 0.25), KeyNames.Within(-960, 270, (-1920, 0, 1920, 1080))); Assert.Null(KeyNames.Within(0, 0, (-1920, 0, 1920, 1080))); Assert.Null(KeyNames.Within(1, 1, (0, 0, 0, 0))); }

    [Fact]
    public void F084_theme_exporte_puis_relu_valeurs_douteuses_ecartees()
    {
        var d = Dir(); var f = Path.Combine(d, "a.theme.json"); QuizTheme.Save(f, new JsonObject { ["accent"] = "#123456", ["background"] = "url(x)", ["autre"] = 1 }); Assert.Equal("{\"accent\":\"#123456\"}", QuizTheme.Load(f)!.ToJsonString());
        File.WriteAllText(f, "{"); Assert.Null(QuizTheme.Load(f)); Assert.Equal("#2E6FD8", (string?)QuizTheme.FromPresentation(JsonNode.Parse("{\"theme\":{\"colors\":{\"accent1\":\"2E6FD8FF\"}}}")!.AsObject())!["accent"]); Directory.Delete(d, true);
    }

    [Fact]
    public void F087_voix_enregistree_rangee_en_media()
    {
        var d = Dir(); var s = new QuizStore(d); var wav = new byte[60]; Encoding.ASCII.GetBytes("RIFF").CopyTo(wav, 0); Encoding.ASCII.GetBytes("WAVE").CopyTo(wav, 8); var r = s.SaveVoice(wav); Assert.EndsWith(".wav", r); Assert.NotNull(QuizContent.MediaFile(d, r)); Assert.Throws<InvalidDataException>(() => s.SaveVoice(new byte[60])); Directory.Delete(d, true);
    }

    [Fact]
    public void F148_identifiant_stable_et_cible_cmi5()
    {
        Assert.Equal("urn:omegia:ab", Loriot.Publish.Scorm.ActivityPackage.ActivityId("AB")); Assert.Equal(Loriot.Publish.Scorm.LmsTarget.Cmi5, PublishPageController.Target("cmi5")); Assert.True(Loriot.Publish.Scorm.ActivityPackage.Is(PublishPageController.Target("xapi")));
    }

    [Fact]
    public void F078_classeur_produit_par_un_autre_logiciel()
    {
        var d = AppContext.BaseDirectory; while (!File.Exists(Path.Combine(d, "Loriot.sln"))) d = Path.GetDirectoryName(d)!;
        var r = TableReader.ReadWorkbook(Path.Combine(d, "web", "fixtures", "quiz", "questions.xlsx")); Assert.Equal(6, r.Count()); Assert.Equal("Combien vaut $\\frac{1}{2}+\\frac{1}{4}$ ?", r[1][1]); Assert.Equal("10", r[1][4]); Assert.Equal("L’eau bout à 100 °C au niveau de la mer.", r[2][1]);
        Assert.Equal(JsonSerializer.Serialize(r), JsonSerializer.Serialize(JsonNode.Parse(File.ReadAllText(Path.Combine(d, "web", "fixtures", "quiz", "questions.json")))));
    }

    [Fact]
    public void F037_narration_pistes_inutiles_retirees_sources_gardees()
    {
        var d = Dir(); var st = new NarrationStore(d); var a = st.SaveTrack("s256", ".m4a", Enumerable.Range(0, 60).Select(i => (byte)i).ToArray()); var b = st.SaveTrack("s256", ".m4a", Enumerable.Range(0, 61).Select(i => (byte)i).ToArray()); Assert.NotEqual(a, b);
        var wav = new byte[60]; Encoding.ASCII.GetBytes("RIFF").CopyTo(wav, 0); Encoding.ASCII.GetBytes("WAVE").CopyTo(wav, 8); var src = st.Media.SaveVoice(wav);
        st.Save(JsonNode.Parse("{\"slides\":{\"s256\":{\"clips\":[{\"ref\":\"" + src + "\"}],\"track\":{\"ref\":\"" + b + "\",\"ms\":10}}}}")!.AsObject());
        Assert.Null(QuizContent.MediaFile(d, a)); Assert.NotNull(QuizContent.MediaFile(d, b)); Assert.NotNull(QuizContent.MediaFile(d, src)); Assert.Equal(b, NarrationContent.TrackRef(NarrationContent.Slide(st.Load(), "s256")));
        Assert.Throws<InvalidDataException>(() => st.SaveTrack("s1", ".exe", new byte[60]));
        var t = Path.Combine(d, "p.json"); NarrationStore.SaveTerms(t, new JsonArray(new JsonObject { ["term"] = "RSE", ["say"] = "dossier" }, new JsonObject { ["term"] = "" })); Assert.Single(NarrationStore.LoadTerms(t)); Directory.Delete(d, true);
    }

    [Fact]
    public void F078_csv_utf8_utf16_et_windows_1252()
    {
        Assert.Equal("é;b", TableReader.ReadText(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes("é;b")).ToArray()));
        Assert.Equal("é;b", TableReader.ReadText(new byte[] { 0xE9, (byte)';', (byte)'b' }));
        Assert.Equal("é", TableReader.ReadText(Encoding.Unicode.GetPreamble().Concat(Encoding.Unicode.GetBytes("é")).ToArray()));
    }

    [Fact]
    public void F078_classeur_chaines_partagees_en_ligne_cellules_vides()
    {
        var d = Dir(); var f = Path.Combine(d, "a.xlsx");
        using (var z = ZipFile.Open(f, ZipArchiveMode.Create))
        {
            void Add(string n, string x) { using var w = new StreamWriter(z.CreateEntry(n).Open()); w.Write(x); }
            const string m = "xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"";
            Add("xl/workbook.xml", $"<workbook {m} xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"F\" sheetId=\"1\" r:id=\"rId7\"/></sheets></workbook>");
            Add("xl/_rels/workbook.xml.rels", "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId7\" Type=\"x\" Target=\"worksheets/feuille.xml\"/></Relationships>");
            Add("xl/sharedStrings.xml", $"<sst {m}><si><t>Type</t></si><si><r><t>Ques</t></r><r><t>tion</t></r></si></sst>");
            Add("xl/worksheets/feuille.xml", $"<worksheet {m}><sheetData><row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"C1\" t=\"s\"><v>1</v></c></row><row r=\"3\"><c r=\"B3\" t=\"inlineStr\"><is><t>x</t></is></c><c r=\"C3\"><v>12.5</v></c></row></sheetData></worksheet>");
        }
        var r = TableReader.ReadWorkbook(f); Assert.Equal(new[] { "Type", "", "Question" }, r[0]); Assert.Empty(r[1]); Assert.Equal(new[] { "", "x", "12.5" }, r[2]);
        Directory.Delete(d, true);
    }

    [Fact]
    public void Diapositive_supprimee_puis_retablie_garde_son_quiz()
    {
        var p = ProjectDocument.New("p", "a.pptx", "t"); p.SyncSlideOrder(new long[] { 1, 2 }); p.Slide("s2")["content"] = new JsonObject { ["quiz"] = "q1" };
        p.SyncSlideOrder(new long[] { 1 }); p.SyncSlideOrder(new long[] { 1, 2 }); Assert.Equal("q1", (string?)p.Slides["s2"]!["content"]!["quiz"]);
    }

    [Fact]
    public void F185_quiz_autonome_projet_d_une_diapositive()
    {
        var (m, p) = QuizContent.Standalone(Quiz()); Assert.Single((JsonArray)m["slides"]!); Assert.Equal("q1", (string?)p.Slides["s1"]!["content"]!["quiz"]); Assert.True(QuizContent.Graded(Quiz()));
    }

    [Fact]
    public void Commandes_du_quiz_livrees_celles_des_autres_lots_absentes()
    {
        Assert.True(Loriot.AddIn.RibbonModel.GroupVisibleByDefault("grpActivities")); Assert.True(Loriot.AddIn.RibbonModel.GroupVisibleByDefault("grpVoice"));
        Assert.True(Loriot.AddIn.RibbonModel.Delivered(Loriot.AddIn.RibbonModel.Find("cmdQuiz")!.Lot)); Assert.True(Loriot.AddIn.RibbonModel.Delivered(Loriot.AddIn.RibbonModel.Find("cmdDialogue")!.Lot));
    }
}
