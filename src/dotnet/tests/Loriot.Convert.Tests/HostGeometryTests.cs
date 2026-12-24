// Géométrie lue dans l'hôte : lignes de texte de formes pivotées (I-10), place et échelles des graphiques (F-007).
using Loriot.Convert;
using Loriot.Model;
using Xunit;

public class HostGeometryTests
{
    // Forme de 112,5 × 60 points en (337,5 ; 37,5) ; première ligne à (7,2 ; 3,6), 69,475 × 19,2 — valeurs relevées dans PowerPoint pour chaque rotation.
    [Theory]
    [InlineData(183.75, 30, false, 201.121, 20.112, 69.767, 51.365)]
    [InlineData(337.5, 90, false, 400.95, 18.45, 19.2, 69.475)]
    [InlineData(491.25, 180, false, 527.075, 74.7, 69.475, 19.2)]
    [InlineData(645, 270, false, 674.85, 47.075, 19.2, 69.475)]
    [InlineData(798.75, 300, false, 807.612, 36.611, 51.365, 69.767)]
    public void I10_ligne_d_une_forme_pivotee_ramenee_dans_son_repere(double left, double rot, bool flip, double l, double t, double w, double h)
    {
        var n = new ShapeNode { Text = new TextBody() }; Assert.True(HostLines.Apply(n, new OmTextFrame { ShapeLeft = left, ShapeTop = 37.5, ShapeWidth = 112.5, ShapeHeight = 60, Rotation = rot, FlipV = flip, Lines = { new OmLine { Length = 10, Left = l, Top = t, Width = w, Height = h } } }));
        var b = n.Text.Layout!.Lines[0].Box; void Near(double e, long v) => Assert.InRange(v / 12700.0, e - 0.15, e + 0.15); Near(7.2, b.X); Near(3.6, b.Y); Near(69.475, b.Cx); Near(19.2, b.Cy);
    }

    [Fact]
    public void I10_texte_reste_droit_et_objets_imbriques()
    {
        var n = new ShapeNode { Id = "s1/o3d2", Text = new TextBody { BodyPr = { Upright = true } } }; Assert.False(HostLines.Apply(n, new OmTextFrame { Rotation = 30, Lines = { new OmLine() } })); Assert.Null(n.Text.Layout);
        Assert.Same(n, HostLines.Find(new SceneNode[] { new GroupNode { Id = "s1/o1", Children = { new DiagramNode { Id = "s1/o3", Children = { n } } } } }, "s1/o3d2")); Assert.Equal(("s1/o3", "s1/o4", "s1/o5"), (HostLines.Frame("s1/o3d2"), HostLines.Frame("s1/o4#s0c1"), HostLines.Frame("s1/o5")));
    }

    [Fact]
    public void F007_place_du_trace_et_echelle_effective()
    {
        var c = new ChartNode { Title = new ChartText(), Legend = new ChartLegend(), Groups = { new ChartGroup { CatAxis = "1", ValAxis = "2" }, new ChartGroup { CatAxis = "1", ValAxis = "3" } }, Axes = { new ChartAxis { Id = "1", Kind = "cat" }, new ChartAxis { Id = "2" }, new ChartAxis { Id = "3" } }, Fidelity = FidelityStatus.Of("approx", "Graphique : place du tracé calculée") };
        HostCharts.Apply(c, new OmChart { Plot = new[] { 10.0, 20, 200, 100 }, Legend = new[] { 1.0, 2, 3, 4 }, Axes = { new OmChartAxis { Type = 2, Group = 1, Min = 0, Max = 6, Major = 1 }, new OmChartAxis { Type = 2, Group = 2, Min = 0, Max = 1, Major = 0.2 }, new OmChartAxis { Type = 1, Group = 1, Min = 0, Max = 9 } } });
        Assert.Equal((127000L, 2540000L, 12700L), (c.Plot!.X, c.Plot.Cx, c.Legend!.Box!.X)); Assert.Equal((6.0, 1.0, null as double?), (c.Axes[1].Max, c.Axes[2].Max, c.Axes[0].Max)); Assert.Equal("exact", c.Fidelity.Status);
    }
}
