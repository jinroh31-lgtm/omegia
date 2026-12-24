// Groupes, diagrammes et graphiques lus dans le modèle objet (I-10, F-007).
using Loriot.HostBridge;
using Xunit;

namespace Loriot.HostBridge.Tests;

public class ObjectGeometryTests
{
    [Fact]
    public void I10_lignes_des_formes_groupees_et_geometrie_d_un_graphique()
    {
        F Text(int id) => Om.TextShape(id, "N" + id, "x"); foreach (var smart in new[] { false, true })
        {
            var one = Text(21); ((F)one.P["TextFrame2"]!).Set("HasText", -1); var empty = Text(22); ((F)empty.P["TextFrame2"]!).Set("HasText", 0); var bare = Om.Shape(23, "Trait");
            var box = Om.Shape(7, "Cadre").Set("Type", smart ? 24 : 6).Set("HasSmartArt", smart ? -1 : 0).Set("GroupItems", F.Coll(new List<F> { bare, one, empty }));
            var p = Assert.Single(Read(box).Parts!); Assert.Equal(smart ? "7d2" : "21", p.Key); Assert.Equal(3, p.Lines.Count); Assert.Equal(smart ? 210.0 - 70 : 210.0, p.Box.Left);
        }
        F B(double l, double w, string pre = "") => new F().Set(pre + "Left", l).Set(pre + "Top", 1.0).Set(pre + "Width", w).Set(pre + "Height", 50.0); var axis = new F().Set("MinimumScale", 0.0).Set("MaximumScale", 6.0).Set("MajorUnit", 1.0).Set("HasTitle", 0);
        var chart = new F().Set("PlotArea", B(20, 200, "Inside")).Set("HasTitle", 0).Set("HasLegend", -1).Set("Legend", B(5, 60)).On("HasAxis", a => (int)a[0] == 2 && (int)a[1] == 1 ? -1 : 0).On("Axes", _ => axis);
        var c = Read(Om.Shape(8, "Graphique").Set("Type", 3).Set("HasChart", -1).Set("Chart", chart)).Chart!; Assert.Equal((24.0, 5.0, 200.0, 9.0), (c.Plot.Left, c.Plot.Top, c.Plot.Width, c.Legend!.Left)); Assert.Null(c.Title); Assert.Equal((2, 6.0, 1.0), (Assert.Single(c.Axes).Type, c.Axes[0].Max, c.Axes[0].Major)); Assert.Null(Read(Om.Shape(9, "Rien")).Chart);

        static OmShape Read(F shape) { var s = Om.Slide(256, 1, false, new List<F> { Om.TextShape(2, "Titre", "T"), shape }, new List<F>(), new List<List<F>>()); var pres = new F().Set("FullName", "a").Set("Slides", F.Coll(new List<F> { s })).Set("PageSetup", new F().Set("SlideWidth", 960.0).Set("SlideHeight", 540.0)); return new OmReader(new FakeInvoker()).Read(new F().Set("Build", "1"), pres, null, CancellationToken.None).Slides[0].Shapes[1]; }
    }
}
