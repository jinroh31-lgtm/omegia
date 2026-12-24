// Tests de la lecture OOXML (F-001, F-002, F-006, F-022, F-024, F-029) et du modèle (F-211).
using System.Text.Json.Nodes;
using Json.Schema;
using Loriot.Model;
using Xunit;
using static Loriot.Ooxml.Tests.PptxBuilder;

namespace Loriot.Ooxml.Tests;

public class OoxmlTests
{
    internal static byte[] Sample()
    {
        var link = "<a:hlinkClick r:id=\"rIdS2\" action=\"ppaction://hlinksldjump\"/>";
        var text = "<a:p><a:pPr marL=\"285750\" indent=\"-285750\"><a:buChar char=\"•\"/></a:pPr><a:r><a:rPr lang=\"fr-FR\" sz=\"2400\" b=\"1\"><a:solidFill><a:schemeClr val=\"accent1\"/></a:solidFill></a:rPr><a:t>Élément accentué</a:t></a:r></a:p><a:p><a:r><a:rPr sz=\"1800\"/><a:t>Deuxième</a:t></a:r></a:p>";
        var main =
            ClickPar(3, Group(4, 0,
                EffectPar(5, "entr", 10, 0, "clickEffect", 0, SetVisible(6, 2) + Fade(7, 2, 500)),
                EffectPar(8, "entr", 2, 4, "withEffect", 250, SetVisible(9, 3) + AnimProp(10, 3, 750, "ppt_x", "#ppt_x", "#ppt_x") + AnimProp(11, 3, 750, "ppt_y", "1+#ppt_h/2", "#ppt_y"), "decel=\"100000\""))) +
            ClickPar(12, Group(13, 0,
                EffectPar(14, "emph", 8, 0, "clickEffect", 0, Rot(15, 3, 1000, 21600000), "repeatCount=\"2000\" autoRev=\"1\""),
                EffectPar(16, "path", 0, 0, "afterEffect", 100, Motion(17, 2, 2000, "M 0 0 L 0.25 0.1 E"))));
        var interactive = "<p:seq concurrent=\"1\" nextAc=\"seek\"><p:cTn id=\"30\" restart=\"whenNotActive\" fill=\"hold\" evtFilter=\"cancelBubble\" nodeType=\"interactiveSeq\"><p:stCondLst><p:cond evt=\"onClick\" delay=\"0\"><p:tgtEl><p:spTgt spid=\"4\"/></p:tgtEl></p:cond></p:stCondLst><p:childTnLst>"
            + ClickPar(31, Group(32, 0, EffectPar(33, "exit", 10, 0, "clickEffect", 0, Fade(34, 3, 500, false), "", 1))) + "</p:childTnLst></p:cTn></p:seq>";
        var unknown = "<p:inconnu xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\" val=\"1\"/>";
        return new PptxBuilder()
            .Slide(Rect(2, "Texte", 914400, 914400, 4572000, 1371600, text: text) + Rect(3, "Carré", 6096000, 914400, 1828800, 1371600) + Rect(4, "Bouton", 914400, 4572000, 1828800, 685800, nvExtra: link)
                   + "<p:sp><p:nvSpPr><p:cNvPr id=\"5\" name=\"Rare\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"100\" cy=\"100\"/></a:xfrm><a:prstGeom prst=\"formeAVenir\"><a:avLst/></a:prstGeom></p:spPr></p:sp>",
                   Timing(main, interactive),
                   "<mc:AlternateContent><mc:Choice Requires=\"p14\"><p:transition spd=\"slow\" p14:dur=\"1250\" advTm=\"3000\"><p:push dir=\"u\"/></p:transition></mc:Choice><mc:Fallback><p:transition spd=\"slow\"><p:push dir=\"u\"/></p:transition></mc:Fallback></mc:AlternateContent>",
                   unknown, ("rIdS2", "slide", "slide2.xml", false))
            .Slide("<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"2\" name=\"Tableau\"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"3000000\" cy=\"1000000\"/></p:xfrm><a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/table\"><a:tbl><a:tblPr firstRow=\"1\"/><a:tblGrid><a:gridCol w=\"1000000\"/><a:gridCol w=\"1000000\"/><a:gridCol w=\"1000000\"/></a:tblGrid>"
                   + "<a:tr h=\"500000\"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>A</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc><a:tc gridSpan=\"2\"><a:txBody><a:bodyPr/><a:p><a:r><a:t>B</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val=\"DCE6F7\"/></a:solidFill></a:tcPr></a:tc><a:tc hMerge=\"1\"><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>",
                   transition: "<p:transition spd=\"fast\"><p:fade thruBlk=\"1\"/></p:transition>")
            .Build();
    }

    [Fact]
    public void F027_morphose_lue_avec_son_mode_et_sa_duree()
    {
        var r = OoxmlReader.Read(new MemoryStream(new PptxBuilder().Slide(Rect(2, "R", 0, 0, 9, 9), "", "<mc:AlternateContent><mc:Choice xmlns:p159=\"http://schemas.microsoft.com/office/powerpoint/2015/09/main\" Requires=\"p159\"><p:transition spd=\"slow\" p14:dur=\"2000\"><p159:morph option=\"byWord\"/></p:transition></mc:Choice><mc:Fallback><p:transition spd=\"slow\"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>").Build()));
        var t = r.Model.Slides[0].Transition!; Assert.Equal(("morph", 2000L, "byWord", "p159:morph"), (t.Kind, t.DurMs, (string?)t.Options["option"], t.Source.Element));
    }

    [Fact]
    public void F003_styles_du_theme_effets_et_retouches()
    {
        const string Fmt = "<a:fmtScheme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:fillStyleLst><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill><a:gradFill rotWithShape=\"0\"><a:gsLst><a:gs pos=\"0\"><a:schemeClr val=\"phClr\"><a:tint val=\"50000\"/><a:satMod val=\"300000\"/></a:schemeClr></a:gs><a:gs pos=\"100000\"><a:schemeClr val=\"phClr\"/></a:gs></a:gsLst><a:lin ang=\"5400000\" scaled=\"1\"/></a:gradFill></a:fillStyleLst><a:lnStyleLst><a:ln w=\"6350\"/><a:ln w=\"25400\" cap=\"rnd\"><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill><a:prstDash val=\"dash\"/></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst><a:outerShdw blurRad=\"40000\" dist=\"20000\" dir=\"5400000\" rotWithShape=\"0\" sx=\"90000\"><a:schemeClr val=\"phClr\"><a:alpha val=\"50000\"/></a:schemeClr></a:outerShdw></a:effectLst><a:sp3d prstMaterial=\"metal\"><a:bevelT w=\"63500\" h=\"25400\"/></a:sp3d></a:effectStyle></a:effectStyleLst></a:fmtScheme>";
        var t = ThemeInfo.Read(System.Xml.Linq.XDocument.Parse(Fmt)); Assert.Equal((2, 2, 1), (t.Fills.Count, t.Lines.Count, t.Effects.Count));
        string Sp(string own, string style) => "<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"L\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"90000\" cy=\"90000\"/></a:xfrm><a:prstGeom prst=\"rect\"/>" + own + "</p:spPr><p:style>" + style + "</p:style></p:sp>";
        string Rf(int l, int f, int e) => string.Concat(new[] { ("lnRef", l), ("fillRef", f), ("effectRef", e) }.Select(x => $"<a:{x.Item1} idx=\"{x.Item2}\"><a:srgbClr val=\"4F81BD\"/></a:{x.Item1}>"));
        ShapeNode N(string own, int l, int f, int e) => (ShapeNode)OoxmlReader.Read(new MemoryStream(new PptxBuilder { FmtScheme = Fmt }.Slide(Sp(own, Rf(l, f, e))).Build())).Model.Slides[0].Layers[0];
        var n = N("", 2, 2, 1); var g = Assert.IsType<GradFill>(n.Fill); Assert.Equal((true, true, "4F81BDFF"), (g.Scaled, g.Fixed, g.Stops[1].Color)); var c = g.Stops[0].Color; Assert.InRange(System.Convert.ToInt32(c[..2], 16), 158, 170); Assert.Equal("FF", c[4..6]);   // A3C4FF dans l'hôte
        Assert.Equal((25400L, "dash", "rnd", "4F81BDFF"), (n.Line.W, n.Line.Dash, n.Line.Cap, ((SolidFill)n.Line.Fill).Color)); Assert.Equal(("4F81BD80", 90000L, true), (n.Effects!.OuterShadow!.Color, n.Effects.OuterShadow.Sx, n.Effects.OuterShadow.Fixed)); Assert.Equal(("circle", 25400L, "metal"), (n.Effects.Bevel!.Prst, n.Effects.Bevel.H, n.Effects.Bevel.Material));
        n = N("<a:noFill/><a:ln w=\"9525\"/><a:effectLst/>", 2, 2, 1); Assert.IsType<NoFill>(n.Fill); Assert.Equal((9525L, "dash"), (n.Line.W, n.Line.Dash)); Assert.Null(n.Effects?.OuterShadow);
        n = N("", 0, 0, 0); Assert.IsType<NoFill>(n.Fill); Assert.IsType<NoFill>(n.Line.Fill); Assert.Null(n.Effects);
    }

    [Fact]
    public void F002_forme_libre_formules_arcs_parties_et_zone_de_texte()
    {
        string Sp(string geom) => "<p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"L\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"2000000\" cy=\"1000000\"/></a:xfrm><a:custGeom>" + geom + "</a:custGeom></p:spPr></p:sp>";
        CustomGeometry G(string geom) => ((ShapeNode)OoxmlReader.Read(new MemoryStream(new PptxBuilder().Slide(Sp(geom)).Build())).Model.Slides[0].Layers[0]).Geometry.Custom!;
        string M(string x, string y) => $"<a:moveTo><a:pt x=\"{x}\" y=\"{y}\"/></a:moveTo>"; string L(string x, string y) => M(x, y).Replace("moveTo", "lnTo");
        var g = G("<a:avLst><a:gd name=\"adj\" fmla=\"val 30000\"/></a:avLst><a:gdLst><a:gd name=\"y1\" fmla=\"*/ h adj 100000\"/></a:gdLst><a:rect l=\"hc\" t=\"t\" r=\"r\" b=\"b\"/><a:pathLst><a:path>" + M("l", "y1") + L("wd4", "b") + "<a:close/></a:path></a:pathLst>");
        Assert.Equal((2000000L, 1000000L), (g.W, g.H)); Assert.Equal(new long[] { 0, 300000 }, g.Paths[0][0].Args); Assert.Equal(new long[] { 500000, 1000000 }, g.Paths[0][1].Args); Assert.Equal(new[] { .5, 0, 1, 1 }, g.Rect); Assert.Null(g.Parts);
        g = G("<a:pathLst><a:path w=\"100\" h=\"100\" stroke=\"0\" fill=\"darken\">" + M("0", "0") + L("50", "50") + "</a:path><a:path w=\"10\" h=\"1000\" fill=\"none\">" + M("5", "500") + "</a:path></a:pathLst>");
        Assert.Equal((100000L, 100000L), (g.W, g.H)); Assert.Equal(g.Paths[0][1].Args, g.Paths[1][0].Args); Assert.Equal(("darken", false, "none", null), (g.Parts![0].Fill, g.Parts[0].Stroke, g.Parts[1].Fill, g.Parts[1].Stroke)); Assert.Null(g.Rect);
        // Arc d'ellipse : à 45° vus du centre, le point est à égale distance des deux axes.
        g = G("<a:pathLst><a:path w=\"400\" h=\"400\">" + M("300", "200") + "<a:arcTo wR=\"100\" hR=\"50\" stAng=\"0\" swAng=\"2700000\"/></a:path></a:pathLst>"); var e = g.Paths[0][^1].Args; Assert.InRange(Math.Abs(e[^2] - 200000 - (e[^1] - 200000)), 0, 2); Assert.InRange(e[^2], 244700, 244750);
    }

    [Fact]
    public void F018_F026_sons_d_effet_de_transition_et_de_bouton_repris()
    {
        const string Rn = "xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\""; string wav = "RIFF....WAVE";
        var fx = EffectPar(5, "entr", 10, 0, "clickEffect", 0, SetVisible(6, 2) + Fade(7, 2, 500)); var at = fx.LastIndexOf("</p:cTn></p:par>", StringComparison.Ordinal); Assert.True(at > 0);
        fx = fx.Insert(at, $"<p:subTnLst><p:audio><p:cMediaNode><p:cTn display=\"0\" masterRel=\"sameClick\"/><p:tgtEl><p:sndTgt {Rn} r:embed=\"rIdA\" name=\"clic.wav\"/></p:tgtEl></p:cMediaNode></p:audio></p:subTnLst>");
        var btn = Rect(3, "Bouton", 0, 0, 9, 9, nvExtra: $"<a:hlinkClick {Rn} r:id=\"\" action=\"ppaction://noaction\" highlightClick=\"1\"><a:snd r:embed=\"rIdB\" name=\"b.wav\"/></a:hlinkClick>");
        var r = OoxmlReader.Read(new MemoryStream(new PptxBuilder().Slide(Rect(2, "R", 0, 0, 9, 9) + btn, Timing(ClickPar(3, Group(4, 0, fx))), $"<p:transition><p:fade/><p:sndAc><p:stSnd loop=\"1\"><p:snd {Rn} r:embed=\"rIdT\" name=\"t.wav\"/></p:stSnd></p:sndAc></p:transition>", "",
            ("rIdA", "audio", "../media/audio1.wav", false), ("rIdB", "audio", "../media/audio2.wav", false), ("rIdT", "audio", "../media/audio3.wav", false))
            .Media("ppt/media/audio1.wav", System.Text.Encoding.ASCII.GetBytes(wav + "1")).Media("ppt/media/audio2.wav", System.Text.Encoding.ASCII.GetBytes(wav + "2")).Media("ppt/media/audio3.wav", System.Text.Encoding.ASCII.GetBytes(wav + "3")).Build()));
        var s = r.Model.Slides[0]; var e = s.Timing.Main[0].Effects[0]; Assert.Equal("clic.wav", e.Sound!.Builtin); Assert.NotNull(e.Sound.Media); Assert.True(s.Transition!.Sound!.LoopUntilNext); Assert.NotNull(s.Transition.Sound.Media);
        var b = s.Layers.First(n => n.Name == "Bouton"); Assert.NotNull(b.Action!.Sound); Assert.Null(b.Action.Click); Assert.True(b.Action.Highlight); Assert.Equal(3, new[] { e.Sound.Media!.Media, s.Transition.Sound.Media!.Media, b.Action.Sound!.Media }.Distinct().Count()); Assert.Equal(3, r.Model.Media.Count(m => m.Type == "audio" && m.BrowserPlayable));
    }

    static OoxmlResult Read() => OoxmlReader.Read(new MemoryStream(Sample()));

    [Fact]
    public void F048_sous_titres_attaches_a_une_video()
    {
        var pic = "<p:pic><p:nvPicPr><p:cNvPr id=\"2\" name=\"Film\"/><p:cNvPicPr/><p:nvPr><a:videoFile r:link=\"rIdV\"/><p:extLst><p:ext uri=\"{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}\"><p14:media xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\" r:embed=\"rIdM\"><p14:extLst><p:ext uri=\"{E3D7F1A8-0000-0000-0000-000000000000}\"><p173:tracksInfo xmlns:p173=\"http://schemas.microsoft.com/office/powerpoint/2017/3/main\" displayLoc=\"media\"><p173:trackLst><p173:track id=\"{1}\" label=\"Français\" lang=\"fr-FR\" r:embed=\"rIdA\"/><p173:track id=\"{2}\" r:embed=\"rIdB\"/></p173:trackLst></p173:tracksInfo></p:ext></p14:extLst></p14:media></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill/><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"100\" cy=\"100\"/></a:xfrm></p:spPr></p:pic>";
        var b = new PptxBuilder().Slide(pic, rels: new[] { ("rIdV", "video", "../media/v.mp4", false), ("rIdM", "video", "../media/v.mp4", false), ("rIdA", "tracks", "../media/a.vtt", false), ("rIdB", "tracks", "../media/b.vtt", false) })
            .Media("ppt/media/v.mp4", new byte[] { 1, 2, 3 }).Media("ppt/media/a.vtt", System.Text.Encoding.UTF8.GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes("WEBVTT\n\n00:01.000 --> 00:02.000\nÉté")).ToArray()).Media("ppt/media/b.vtt", System.Text.Encoding.UTF8.GetBytes("WEBVTT\n")).Build();
        var m = Assert.IsType<MediaNode>(Assert.Single(OoxmlReader.Read(new MemoryStream(b)).Model.Slides[0].Layers)); Assert.Equal(2, m.Captions.Count); Assert.Equal(("fr-FR", "Français"), (m.Captions[0].Lang, m.Captions[0].Label)); Assert.StartsWith("WEBVTT", m.Captions[0].Vtt); Assert.EndsWith("Été", m.Captions[0].Vtt); Assert.Null(m.Captions[1].Lang);
    }

    [Fact]
    public void F001_1_effets_portent_classe_prereglage_variante_demarrage_delai_duree_repetition_du_fichier()
    {
        var m = Read().Model; var s = m.Slides[0];
        Assert.Equal("s256", s.Key);
        Assert.Equal(2, s.Timing.Main.Count);
        var e = s.Timing.Main[0].Effects;
        Assert.Equal(("entr", 10L, 0L, "onClick", 0L, 500L), (e[0].Source.PresetClass!, e[0].Source.PresetId!.Value, e[0].Source.PresetSubtype!.Value, e[0].Start, e[0].DelayMs, e[0].DurMs));
        Assert.Equal(("entr", 2L, 4L, "withPrevious", 250L, 750L), (e[1].Source.PresetClass!, e[1].Source.PresetId!.Value, e[1].Source.PresetSubtype!.Value, e[1].Start, e[1].DelayMs, e[1].DurMs));
        Assert.Equal(100000, e[1].Decel);
        var spin = s.Timing.Main[1].Effects[0];
        Assert.Equal(2000, spin.Repeat!.Count); Assert.True(spin.AutoReverse); Assert.Equal(21600000, ((RotateBehavior)spin.Behaviors[0]).By);
        var path = s.Timing.Main[1].Effects[1];
        Assert.Equal(("path", "afterPrevious", 100L, 2000L), (path.Cls, path.Start, path.DelayMs, path.DurMs));
        Assert.Equal(new long[] { 25000, 10000 }, ((MotionBehavior)path.Behaviors[0]).Path[1].Args);
        Assert.Equal("s256/o3", e[1].Target.Node);
        Assert.False(s.Timing.FirstStepAutomatic);
    }

    [Fact]
    public void F037_commentaires_lus_et_pris_en_compte_dans_l_empreinte()
    {
        OoxmlResult With(string notes) => OoxmlReader.Read(new MemoryStream(new PptxBuilder().Slide(Rect(2, "R", 0, 0, 9, 9), rels: new[] { ("rIdN", "notesSlide", "../notesSlides/notesSlide1.xml", false) })
            .Media("ppt/notesSlides/notesSlide1.xml", System.Text.Encoding.UTF8.GetBytes("<p:notes xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id=\"2\" name=\"n\"/><p:cNvSpPr/><p:nvPr><p:ph type=\"sldNum\"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>7</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id=\"3\" name=\"n\"/><p:cNvSpPr/><p:nvPr><p:ph type=\"body\" idx=\"1\"/></p:nvPr></p:nvSpPr><p:txBody>" + notes + "<a:p/></p:txBody></p:sp></p:spTree></p:cSld></p:notes>")).Build()));
        var a = With("<a:p><a:r><a:t>Bonjour </a:t></a:r><a:r><a:t>à tous.</a:t></a:r></a:p><a:p><a:r><a:t>Suite</a:t></a:r></a:p>").Model.Slides[0]; Assert.Equal(new[] { "Bonjour à tous.", "Suite" }, a.Notes!.Paragraphs.Select(p => p.Runs[0].Text)); var b = With("<a:p><a:r><a:t>Autre</a:t></a:r></a:p>").Model.Slides[0]; Assert.NotEqual(a.Fingerprint, b.Fingerprint);
    }

    [Fact]
    public void F041_narration_et_avances_enregistrees_par_powerpoint()
    {
        var pic = "<p:pic><p:nvPicPr><p:cNvPr id=\"9\" name=\"Audio 1\"/><p:cNvPicPr/><p:nvPr><a:audioFile r:link=\"rIdA\"/><p:extLst><p:ext uri=\"{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}\"><p14:media xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\" r:embed=\"rIdA\"><p14:trim st=\"250\" end=\"100\"/></p14:media></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill/><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"100\" cy=\"100\"/></a:xfrm></p:spPr></p:pic>";
        string Tim(string nar) => Timing(ClickPar(3, Group(4, 0, EffectPar(5, "entr", 10, 0, "clickEffect", 0, SetVisible(6, 2) + Fade(7, 2, 500))))).Replace("</p:seq>", "</p:seq><p:audio" + nar + "><p:cMediaNode vol=\"80000\"><p:cTn id=\"20\" fill=\"hold\" display=\"0\"/><p:tgtEl><p:spTgt spid=\"9\"/></p:tgtEl></p:cMediaNode></p:audio>");
        var ev = "<p:extLst><p:ext uri=\"{E180D4A7-C9FB-4DFB-919C-405C955672EB}\"><p14:showEvtLst xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\"><p14:playEvt time=\"0\" objId=\"9\"/><p14:triggerEvt type=\"onClick\" time=\"3100\" objId=\"2\"/><p14:triggerEvt type=\"onClick\" time=\"1500\" objId=\"2\"/><p14:stopEvt time=\"5000\" objId=\"9\"/></p14:showEvtLst></p:ext></p:extLst>";
        Loriot.Model.SlideModel S(string nar, string x) => OoxmlReader.Read(new MemoryStream(new PptxBuilder().Slide(Rect(2, "R", 0, 0, 9, 9) + pic, Tim(nar), "<p:transition advTm=\"5400\"/>", x, ("rIdA", "audio", "../media/a.m4a", false)).Media("ppt/media/a.m4a", new byte[] { 1, 2, 3 }).Build())).Model.Slides[0];
        var s = S(" isNarration=\"1\"", ev); var m = s.Layers.OfType<MediaNode>().Single(); Assert.True(m.Narration); Assert.Equal((250L, 100L), (m.Trim.StartMs, m.Trim.EndMs)); Assert.Equal(new long[] { 1500, 3100 }, s.Timing.Recorded); Assert.Equal(5400, s.Transition!.Advance.AfterMs);
        var o = S("", ""); Assert.Null(o.Layers.OfType<MediaNode>().Single().Narration); Assert.Null(o.Timing.Recorded);
    }

    [Fact]
    public void F001_2_element_xml_inconnu_lecture_aboutie_et_signalee_avec_la_diapositive()
    {
        var m = Read().Model;
        var d = Assert.Single(m.Diagnostics, x => x.Code == "unknown-element");
        Assert.Equal("s256", d.Slide); Assert.Contains("inconnu", d.Message);
        Assert.Equal(2, m.Slides.Count);
    }

    [Fact]
    public void F022_sequence_declenchee_au_clic_sur_une_forme()
    {
        var s = Read().Model.Slides[0];
        var seq = Assert.Single(s.Timing.Interactive);
        Assert.Equal("shapeClick", seq.Trigger.Kind); Assert.Equal("s256/o4", seq.Trigger.Shape);
        Assert.Equal("exit", seq.Effects[0].Cls); Assert.False(((FilterBehavior)seq.Effects[0].Behaviors[0]).Reveal);
    }

    [Fact]
    public void F024_F026_transition_choix_p14_duree_avance_et_heritage()
    {
        var m = Read().Model; var t = m.Slides[0].Transition!;
        Assert.Equal("push", t.Kind); Assert.Equal(1250, t.DurMs); Assert.Equal(3000, t.Advance.AfterMs); Assert.Equal("u", t.Options["dir"]!.GetValue<string>());
        var t2 = m.Slides[1].Transition!; Assert.Equal("fade", t2.Kind); Assert.Equal(500, t2.DurMs); Assert.Equal("1", t2.Options["thruBlk"]!.GetValue<string>());
    }

    [Fact]
    public void F002_formes_remplissages_texte_theme_et_forme_inconnue_signalee()
    {
        var s = Read().Model.Slides[0];
        var txt = (ShapeNode)s.Layers.First(n => n.Name == "Texte");
        Assert.Equal("2E6FD8FF", ((SolidFill)txt.Fill).Color);
        var r = txt.Text!.Paragraphs[0].Runs[0];
        Assert.Equal(("Élément accentué", 2400L, true, "2E6FD8FF", "DejaVu Sans"), (r.Text, r.Size, r.B == true, ((SolidFill)r.Fill).Color, r.Font.Latin));
        Assert.Equal("char", txt.Text.Paragraphs[0].Bullet!.Kind);
        Assert.Equal("approx", txt.Fidelity.Status); // pas de lignes de l'hôte en lecture fichier seule
        Assert.Equal("approx", s.Layers.First(n => n.Name == "Rare").Fidelity.Status);
        Assert.Equal("Texte", s.Title.Source == "firstText" ? "Texte" : "?");
        Assert.Equal("F7F5F0FF", ((SolidFill)s.Background).Color); // fond hérité du masque
    }

    [Fact]
    public void F029_lien_vers_une_diapositive()
    {
        var s = Read().Model.Slides[0];
        var a = Assert.IsType<SlideAction>(s.Layers.First(n => n.Name == "Bouton").Action!.Click);
        Assert.Equal("s257", a.Slide);
    }

    [Fact]
    public void F006_tableau_cellules_fusionnees()
    {
        var t = Assert.IsType<TableNode>(Read().Model.Slides[1].Layers[0]);
        Assert.True(t.FirstRowHeader); Assert.Equal(3, t.Cols.Count);
        Assert.Equal(2, t.Rows[0].Cells[1].GridSpan); Assert.True(t.Rows[0].Cells[2].HMerge);
    }

    [Fact]
    public void Empreinte_par_diapositive_stable_et_sensible_au_contenu()
    {
        var a = Read().SlideFingerprints; var b = Read().SlideFingerprints;
        Assert.Equal(a, b); Assert.NotEqual(a["s256"], a["s257"]);
    }

    [Fact]
    public void F211_1_deux_enregistrements_sans_modification_identiques_octet_pour_octet_et_aller_retour()
    {
        var m = Read().Model;
        var a = ModelJson.SerializeUtf8(m); var b = ModelJson.SerializeUtf8(m);
        Assert.Equal(a, b);
        Assert.DoesNotContain((byte)'\r', a);
        Assert.False(a.Length >= 3 && a[0] == 0xEF && a[1] == 0xBB && a[2] == 0xBF);
        var back = ModelJson.Deserialize<PresentationModel>(System.Text.Encoding.UTF8.GetString(a));
        Assert.Equal(a, ModelJson.SerializeUtf8(back));
    }

    [Fact]
    public void F211_2_le_modele_produit_valide_le_schema_publie()
    {
        var schemaPath = Path.Combine(AppContext.BaseDirectory, "loriot-model.schema.json");
        var schema = JsonSchema.FromText(File.ReadAllText(schemaPath));
        var doc = JsonNode.Parse(ModelJson.Serialize(Read().Model));
        var r = schema.Evaluate(doc, new EvaluationOptions { OutputFormat = OutputFormat.List });
        var errors = r.Details.Where(d => d.Errors != null).SelectMany(d => d.Errors!.Select(e => $"{d.InstanceLocation}: {e.Value}")).Take(15).ToList();
        Assert.True(r.IsValid, string.Join("\n", errors));
    }

    [Fact]
    public void Fichier_non_pptx_erreur_explicite()
    {
        using var ms = new MemoryStream();
        using (var z = new System.IO.Compression.ZipArchive(ms, System.IO.Compression.ZipArchiveMode.Create, true)) z.CreateEntry("x.txt");
        ms.Position = 0;
        var ex = Assert.Throws<InvalidDataException>(() => OoxmlReader.Read(ms));
        Assert.Contains("mot de passe", ex.Message);
    }
}

public class InheritanceTests
{
    static Loriot.Model.Run First(Loriot.Ooxml.OoxmlResult r, int slide, string text) =>
        r.Model.Slides[slide].Layers.OfType<Loriot.Model.ShapeNode>().Where(s => s.Text != null).SelectMany(s => s.Text!.Paragraphs).SelectMany(p => p.Runs).First(x => x.Text.Contains(text));
    [Xunit.Fact]
    public void F004_couleur_du_style_de_forme_et_titre_herite()
    {
        var f = System.IO.Path.Combine(System.AppContext.BaseDirectory, "essai.pptx"); var r = Loriot.Ooxml.OoxmlReader.Read(f);
        Xunit.Assert.Equal("FFFFFFFF", ((Loriot.Model.SolidFill)First(r, 0, "Rebond").Fill!).Color); // fontRef lt1
        Xunit.Assert.Equal(4400, First(r, 0, "Entrees").Size); Xunit.Assert.Equal("Aptos Display", First(r, 0, "Entrees").Font.Latin);
        Xunit.Assert.Equal("000000FF", ((Loriot.Model.SolidFill)First(r, 0, "Entrees").Fill!).Color);
    }
    [Xunit.Fact]
    public void F009_courbe_de_temps_lue()
    {
        var r = Loriot.Ooxml.OoxmlReader.Read(System.IO.Path.Combine(System.AppContext.BaseDirectory, "essai.pptx"));
        var b = r.Model.Slides[0].Timing.Main.SelectMany(x => x.Effects).SelectMany(e => e.Behaviors ?? new()).Where(x => x.TimeFilter != null).ToList();
        Xunit.Assert.Equal(5, b.Count); Xunit.Assert.Equal(new long[] { 25000, 7000 }, b[1].TimeFilter![1]);
    }
}
