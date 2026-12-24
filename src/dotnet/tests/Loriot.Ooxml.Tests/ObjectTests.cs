// Tableaux (F-006), graphiques et diagrammes (F-007), animation par élément (F-020), texte (F-003) : lecture du fichier.
using System.Text;
using Loriot.Model;
using Xunit;
using static Loriot.Ooxml.Tests.PptxBuilder;

namespace Loriot.Ooxml.Tests;

public class ObjectTests
{
    static string Frame(int id, string uri, string inner) => $"<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"{id}\" name=\"Objet\"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x=\"100\" y=\"200\"/><a:ext cx=\"3000000\" cy=\"1000000\"/></p:xfrm><a:graphic><a:graphicData uri=\"{uri}\">{inner}</a:graphicData></a:graphic></p:graphicFrame>";
    static SlideModel Read(PptxBuilder b) => OoxmlReader.Read(new MemoryStream(b.Build())).Model.Slides[0];
    static byte[] U(string s) => Encoding.UTF8.GetBytes(s);
    const string Tbl = "http://schemas.openxmlformats.org/drawingml/2006/table";

    [Fact]
    public void F006_style_de_tableau_applique_cellule_par_cellule()
    {
        string Tc(string pr = "", string at = "") => $"<a:tc {at}><a:txBody><a:bodyPr/><a:p><a:r><a:t>x</a:t></a:r></a:p></a:txBody>{(pr.Length > 0 ? pr : "<a:tcPr/>")}</a:tc>"; string Tr(params string[] c) => $"<a:tr h=\"400000\">{string.Concat(c)}</a:tr>";
        var red = "<a:lnB w=\"38100\" cmpd=\"dbl\"><a:solidFill><a:srgbClr val=\"FF0000\"/></a:solidFill></a:lnB>";
        var t = (TableNode)Read(new PptxBuilder().Slide(Frame(2, Tbl, "<a:tbl><a:tblPr firstRow=\"1\" bandRow=\"1\"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w=\"1000\"/><a:gridCol w=\"1000\"/></a:tblGrid>" + Tr(Tc(), Tc()) + Tr(Tc($"<a:tcPr anchor=\"ctr\" marL=\"0\">{red}</a:tcPr>"), Tc("<a:tcPr><a:noFill/></a:tcPr>")) + Tr(Tc(), Tc()) + "</a:tbl>"))).Layers[0];
        string Col(Fill f) => ((SolidFill)f).Color; var (h, a, b) = (t.Rows[0].Cells[0], t.Rows[1].Cells[0], t.Rows[2].Cells[0]);
        Assert.Equal("2E6FD8FF", Col(h.Fill)); Assert.True(h.Text!.Paragraphs[0].Runs[0].B); Assert.Equal("FFFFFFFF", Col(h.Text.Paragraphs[0].Runs[0].Fill)); Assert.Equal(38100, h.Borders!.B!.W);
        Assert.NotEqual(Col(a.Fill), Col(b.Fill)); Assert.IsType<NoFill>(t.Rows[1].Cells[1].Fill); Assert.Equal(("ctr", 0L), (a.Text!.BodyPr.Anchor, a.Text.BodyPr.Insets[0])); Assert.Null(a.Text.Paragraphs[0].Runs[0].B);
        Assert.Equal((38100L, "dbl"), (a.Borders!.B!.W, a.Borders.B.Cmpd)); Assert.Equal("FF0000FF", Col(b.Borders!.T!.Fill)); Assert.Equal("exact", t.Fidelity.Status);   // le trait posé à la main vaut des deux côtés
        t = (TableNode)Read(new PptxBuilder().Slide(Frame(2, Tbl, "<a:tbl><a:tblPr><a:tableStyleId>{00000000-0000-0000-0000-000000000001}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w=\"9\"/></a:tblGrid>" + Tr(Tc()) + "</a:tbl>"))).Layers[0]; Assert.Equal("approx", t.Fidelity.Status);
    }

    const string ChartUri = "http://schemas.openxmlformats.org/drawingml/2006/chart";
    static PptxBuilder Chart(string xml, string timing = "") => new PptxBuilder().Slide(Frame(4, ChartUri, $"<c:chart xmlns:c=\"{ChartUri}\" r:id=\"rIdC\"/>"), timing, rels: ("rIdC", "chart", "../charts/chart1.xml", false)).Media("ppt/charts/chart1.xml", U($"<c:chartSpace xmlns:c=\"{ChartUri}\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\">{xml}</c:chartSpace>"));
    static string Ser(int i, string name, string vals, string x = "") => $"<c:ser><c:idx val=\"{i}\"/><c:order val=\"{i}\"/><c:tx><c:strRef><c:strCache><c:ptCount val=\"1\"/><c:pt idx=\"0\"><c:v>{name}</c:v></c:pt></c:strCache></c:strRef></c:tx>{x}<c:cat><c:strLit><c:ptCount val=\"2\"/><c:pt idx=\"0\"><c:v>A</c:v></c:pt><c:pt idx=\"1\"><c:v>B</c:v></c:pt></c:strLit></c:cat><c:val><c:numRef><c:numCache><c:formatCode>0.0</c:formatCode><c:ptCount val=\"2\"/>{string.Concat(vals.Split('|').Select((v, j) => v == "" ? "" : $"<c:pt idx=\"{j}\"><c:v>{v}</c:v></c:pt>"))}</c:numCache></c:numRef></c:val></c:ser>";
    static string Bars(string sers, string more = "") => $"<c:chart><c:autoTitleDeleted val=\"0\"/><c:plotArea><c:barChart><c:barDir val=\"col\"/><c:grouping val=\"clustered\"/><c:varyColors val=\"0\"/>{sers}<c:gapWidth val=\"80\"/><c:axId val=\"1\"/><c:axId val=\"2\"/></c:barChart><c:catAx><c:axId val=\"1\"/><c:axPos val=\"b\"/><c:crossAx val=\"2\"/></c:catAx><c:valAx><c:axId val=\"2\"/><c:scaling><c:max val=\"10\"/></c:scaling><c:axPos val=\"l\"/><c:majorGridlines/><c:numFmt formatCode=\"0%\" sourceLinked=\"0\"/><c:crossAx val=\"1\"/></c:valAx></c:plotArea>{more}</c:chart><c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz=\"1000\"/></a:pPr></a:p></c:txPr>";

    [Fact]
    public void F007_graphique_donnees_couleurs_automatiques_axes_et_textes()
    {
        var c = (ChartNode)Read(Chart(Bars(Ser(0, "Nord", "4.5|") + Ser(1, "Sud", "-2|3", "<c:spPr><a:solidFill><a:srgbClr val=\"00FF00\"/></a:solidFill></c:spPr>"), "<c:legend><c:legendPos val=\"b\"/></c:legend>"))).Layers[0];
        var g = Assert.Single(c.Groups); Assert.Equal(("bar", 80L, "1", "2"), (g.Type, g.Gap, g.CatAxis, g.ValAxis)); Assert.Equal(new[] { "Nord", "Sud" }, g.Series.Select(s => s.Name)); Assert.Equal(new double?[] { 4.5, null }, g.Series[0].Values); Assert.Equal(new[] { "A", "B" }, g.Series[0].Cats); Assert.Equal("2E6FD8FF", ((SolidFill)g.Series[0].Fill).Color);
        var neg = Assert.Single(g.Series[1].Points!); Assert.Equal((0L, "FFFFFFFF"), (neg.Idx, ((SolidFill)neg.Fill!).Color));   // une barre négative est vidée, sauf avis contraire
        var v = c.Axes[1]; Assert.Equal((10.0, "0%", "l"), (v.Max, v.Format, v.Pos)); Assert.NotNull(v.Grid); Assert.Null(c.Axes[0].Grid); Assert.Equal(1000, v.Style.Paragraphs[0].Runs[0].Size); Assert.Equal("b", c.Legend!.Pos); Assert.Null(c.Title);
        c = (ChartNode)Read(Chart(Bars(Ser(0, "Seul", "1|2")))).Layers[0]; Assert.Equal(("Seul", 1200L, true), (c.Title!.Text.Paragraphs[0].Runs[0].Text, c.Title.Text.Paragraphs[0].Runs[0].Size, c.Title.Text.Paragraphs[0].Runs[0].B));
        Assert.IsType<StaticObjectNode>(Read(new PptxBuilder().Slide(Frame(4, ChartUri, $"<c:chart xmlns:c=\"{ChartUri}\" r:id=\"absent\"/>"))).Layers[0]);
    }

    [Fact]
    public void F020_effets_par_serie_par_categorie_et_par_noeud()
    {
        string Fx(int id, int spid, string part) => ClickPar(id, Group(id + 1, 0, EffectPar(id + 2, "entr", 10, 0, "clickEffect", 0, SetVisible(id + 3, spid).Replace($"<p:spTgt spid=\"{spid}\"/>", $"<p:spTgt spid=\"{spid}\"><p:graphicEl>{part}</p:graphicEl></p:spTgt>"))));
        string C(int s, int k, string b) => $"<a:chart seriesIdx=\"{s}\" categoryIdx=\"{k}\" bldStep=\"{b}\"/>";
        var m = Read(Chart(Bars(Ser(0, "N", "1|2")), Timing(Fx(10, 4, C(-3, -3, "gridLegend")) + Fx(20, 4, C(0, -3, "series")) + Fx(30, 4, C(-3, 1, "category")) + Fx(40, 4, C(0, 1, "ptInSeries")))));
        Assert.Equal(new[] { "#back", "#s0", "#c1", "#s0c1" }, m.Timing.Main.Select(x => x.Effects[0].Target.Node[(m.Key.Length + 3)..]));
        const string Dgm = "http://schemas.openxmlformats.org/drawingml/2006/diagram", Dsp = "http://schemas.microsoft.com/office/drawing/2008/diagram"; string Sp(string id, string rot, string tx) => $"<dsp:sp modelId=\"{id}\"><dsp:nvSpPr><dsp:cNvPr id=\"0\" name=\"\"/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr><a:xfrm {rot}><a:off x=\"1000\" y=\"0\"/><a:ext cx=\"4000\" cy=\"2000\"/></a:xfrm><a:prstGeom prst=\"rect\"/></dsp:spPr><dsp:txBody><a:bodyPr/><a:p><a:r><a:t>{id}</a:t></a:r></a:p></dsp:txBody>{tx}</dsp:sp>";
        m = Read(new PptxBuilder().Slide(Frame(7, Dgm, $"<dgm:relIds xmlns:dgm=\"{Dgm}\" r:dm=\"rIdD\"/>"), Timing(Fx(10, 7, "<a:dgm id=\"{b}\" bldStep=\"sp\"/>")), rels: new[] { ("rIdD", "diagramData", "../diagrams/data1.xml", false), ("rIdX", "diagramDrawing", "../diagrams/drawing1.xml", false) })
            .Media("ppt/diagrams/data1.xml", U($"<dgm:dataModel xmlns:dgm=\"{Dgm}\"><dgm:extLst><a:ext xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><dsp:dataModelExt xmlns:dsp=\"{Dsp}\" relId=\"rIdX\"/></a:ext></dgm:extLst></dgm:dataModel>"))
            .Media("ppt/diagrams/drawing1.xml", U($"<dsp:drawing xmlns:dsp=\"{Dsp}\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><dsp:spTree>{Sp("{A}", "", "")}{Sp("{B}", "rot=\"10800000\"", "<dsp:txXfrm rot=\"10800000\"><a:off x=\"1000\" y=\"0\"/><a:ext cx=\"4000\" cy=\"1000\"/></dsp:txXfrm>")}</dsp:spTree></dsp:drawing>")));
        var d = Assert.IsType<DiagramNode>(m.Layers[0]); Assert.Equal(2, d.Children.Count); var n = (ShapeNode)d.Children[1]; Assert.Equal((1100L, 200L), (n.Xfrm.X, n.Xfrm.Y)); Assert.Equal(10800000L, n.Text!.BodyPr.Rot); Assert.Equal((0L, 1000L, 1000L), (n.TextBox!.X, n.TextBox.Y, n.TextBox.Cy)); Assert.Equal(n.Id, m.Timing.Main[0].Effects[0].Target.Node);
    }

    [Fact]
    public void F003_texte_deforme_colonnes_puces_et_surlignage()
    {
        var t = ((ShapeNode)Read(new PptxBuilder().Slide(Rect(2, "T", 0, 0, 9, 9, text: "<a:p><a:pPr marL=\"9\" indent=\"-9\"><a:buClr><a:srgbClr val=\"FF0000\"/></a:buClr><a:buSzPct val=\"150000\"/><a:buFont typeface=\"Wingdings\"/><a:buAutoNum type=\"romanUcPeriod\" startAt=\"3\"/></a:pPr><a:r><a:rPr u=\"dash\"><a:highlight><a:srgbClr val=\"FFFF00\"/></a:highlight><a:uFill><a:solidFill><a:srgbClr val=\"00FF00\"/></a:solidFill></a:uFill></a:rPr><a:t>x</a:t></a:r></a:p>")
            .Replace("<a:bodyPr/>", "<a:bodyPr numCol=\"2\" spcCol=\"180\" anchorCtr=\"1\" upright=\"1\" rot=\"60000\"><a:prstTxWarp prst=\"textWave1\"><a:avLst><a:gd name=\"adj1\" fmla=\"val 20000\"/></a:avLst></a:prstTxWarp></a:bodyPr>"))).Layers[0]).Text!;
        Assert.Equal((2L, 180L, true, true, 60000L), (t.BodyPr.Columns, t.BodyPr.ColumnGap, t.BodyPr.AnchorCtr, t.BodyPr.Upright, t.BodyPr.Rot)); Assert.Equal(("textWave1", 20000L), (t.BodyPr.Warp!.Prst, t.BodyPr.Warp.Adj["adj1"]));
        var b = t.Paragraphs[0].Bullet!; Assert.Equal(("romanUcPeriod", 3L, 150000L, "FF0000FF", "Wingdings"), (b.Scheme, b.StartAt, b.SizePct, b.Color, b.Font!.Latin)); var r = t.Paragraphs[0].Runs[0]; Assert.Equal(("dash", "FFFF00FF", "00FF00FF"), (r.U, r.Highlight, r.UColor));
    }
}

public class RecentChartTests
{
    const string Cx = "http://schemas.microsoft.com/office/drawing/2014/chartex", Ct = "http://schemas.microsoft.com/office/2014/relationships/chartEx";
    static string Lvl(string v) { var l = v.Split('|'); return $"<cx:lvl ptCount=\"{l.Length}\">" + string.Concat(l.Select((x, i) => x == "" ? "" : $"<cx:pt idx=\"{i}\">{x}</cx:pt>")) + "</cx:lvl>"; }
    static List<SceneNode> Layers(string cats, string vals, string series, string axes = "")
    {
        var frame = $"<mc:AlternateContent><mc:Choice xmlns:cx1=\"http://schemas.microsoft.com/office/drawing/2015/9/8/chartex\" Requires=\"cx1\"><p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"2\" name=\"G\"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"5000000\" cy=\"3000000\"/></p:xfrm><a:graphic><a:graphicData uri=\"{Cx}\"><cx:chart xmlns:cx=\"{Cx}\" r:id=\"rIdX\"/></a:graphicData></a:graphic></p:graphicFrame></mc:Choice><mc:Fallback>{Rect(2, "Image", 0, 0, 9, 9)}</mc:Fallback></mc:AlternateContent>";
        var part = $"<cx:chartSpace xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:cx=\"{Cx}\"><cx:chartData><cx:data id=\"0\">{(cats == "" ? "" : "<cx:strDim type=\"cat\">" + cats + "</cx:strDim>")}<cx:numDim type=\"val\">{Lvl(vals)}</cx:numDim></cx:data></cx:chartData><cx:chart><cx:title><cx:tx><cx:txData><cx:v>Titre</cx:v></cx:txData></cx:tx><cx:txPr><a:bodyPr/><a:p><a:r><a:rPr sz=\"1100\" b=\"1\"/><a:t>Titre</a:t></a:r></a:p></cx:txPr></cx:title><cx:plotArea><cx:plotAreaRegion>{series}</cx:plotAreaRegion>{axes}</cx:plotArea></cx:chart></cx:chartSpace>";
        return OoxmlReader.Read(new MemoryStream(new PptxBuilder().Slide(frame, "", "", "", ("rIdX", Ct, "../charts/chartEx1.xml", false)).Media("ppt/charts/chartEx1.xml", Encoding.UTF8.GetBytes(part)).Build())).Model.Slides[0].Layers;
    }
    static ChartNode Read(string cats, string vals, string series, string axes = "") => Assert.IsType<ChartNode>(Layers(cats, vals, series, axes)[0]);
    static string Ser(string id, string lay) => $"<cx:series layoutId=\"{id}\"><cx:dataId val=\"0\"/><cx:layoutPr>{lay}</cx:layoutPr></cx:series>";
    [Fact]
    public void F007_cascade_totaux_et_titre_tape()
    {
        var c = Read(Lvl("A|B|C"), "10|-4|6", Ser("waterfall", "<cx:subtotals><cx:idx val=\"2\"/></cx:subtotals>")); Assert.True(c.Recent); var s = c.Groups[0].Series[0]; Assert.Equal(new long[] { 2 }, s.Extra!.Totals); Assert.Equal(3, s.Extra.Fills!.Count); Assert.Equal((1100L, true), (c.Title!.Text.Paragraphs[0].Runs[0].Size, c.Title.Text.Paragraphs[0].Runs[0].B)); Assert.Equal("exact", c.Fidelity.Status);
    }
    [Fact]
    public void F007_histogramme_classes_bornes_et_pareto()
    {
        var s = Read("", "1|2|3|11|12|29|40", Ser("clusteredColumn", "<cx:binning intervalClosed=\"r\" underflow=\"5\" overflow=\"25\"><cx:binSize val=\"10\"/></cx:binning>")).Groups[0].Series[0]; Assert.Equal(new double?[] { 3, 2, 0, 2 }, s.Values); Assert.Equal("≤ \u00025\u0002", s.Cats![0]); Assert.Equal("(\u00025\u0002, \u000215\u0002]", s.Cats[1]); Assert.Equal("> \u000225\u0002", s.Cats[3]);
        var p = Read(Lvl("a|b|a|c|b|a"), "1|1|1|1|1|1", Ser("clusteredColumn", "<cx:aggregation/>") + "<cx:series layoutId=\"paretoLine\" ownerIdx=\"0\"><cx:axisId val=\"2\"/></cx:series>"); Assert.Equal(new[] { "a", "b", "c" }, p.Groups[0].Series[0].Cats); Assert.Equal(new double?[] { 3, 2, 1 }, p.Groups[0].Series[0].Values); Assert.Equal(1, p.Groups[1].Series[0].Values[^1]!.Value, 6);
    }
    [Fact]
    public void F007_carte_garde_l_image_de_l_hote() => Assert.Equal("Image", Assert.IsType<ShapeNode>(Layers(Lvl("France"), "1", Ser("regionMap", ""))[0]).Name);
}
