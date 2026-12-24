// Tests de la conversion : statuts (F-032), voie générique (F-014), repli (F-033), rapprochement I-01, incrémental (F-140).
using System.Text.Json.Nodes;
using Json.Schema;
using Loriot.Convert;
using Loriot.Convert.Fallback;
using Loriot.Model;
using Loriot.Ooxml;
using Loriot.Ooxml.Tests;
using Xunit;
using static Loriot.Ooxml.Tests.PptxBuilder;

namespace Loriot.Convert.Tests;

public class ConvertTests
{
    static PresetTable Table() => PresetTable.Load(Path.Combine(AppContext.BaseDirectory, "tables", "provisional", "presets.csv"));
    static byte[] Deck() =>
        new PptxBuilder().Slide(
            Rect(2, "Carré", 914400, 914400, 1828800, 1371600) + Rect(3, "Disque", 4572000, 914400, 1828800, 1371600)
            + "<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id=\"4\" name=\"Contrôle\"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"100\" cy=\"100\"/></p:xfrm><a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/presentationml/2006/ole\"><p:control xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\" name=\"x\" r:id=\"rIdX\"/></a:graphicData></a:graphic></p:graphicFrame>",
            Timing(ClickPar(3, Group(4, 0,
                EffectPar(5, "entr", 10, 0, "clickEffect", 0, SetVisible(6, 2) + Fade(7, 2, 500)),
                EffectPar(8, "entr", 777, 0, "withEffect", 0, SetVisible(9, 3) + AnimProp(10, 3, 500, "ppt_x", "#ppt_x-0.1", "#ppt_x")),
                EffectPar(11, "emph", 999, 0, "afterEffect", 0, AnimProp(12, 3, 500, "zzz", "0", "1"))))),
            "<p:transition><p15:prstTrans xmlns:p15=\"http://schemas.microsoft.com/office/powerpoint/2012/main\" prst=\"aVenir\"/></p:transition>")
        .Slide(Rect(2, "Autre", 0, 0, 914400, 914400)).Build();

    static ConversionResult Run(OmSnapshot? om = null, PresentationModel? prev = null, IReadOnlyDictionary<string, FallbackSegmentRef>? cache = null)
        => new Converter(Table()).Convert(OoxmlReader.Read(new MemoryStream(Deck())), om, prev, cache);

    [Fact]
    public void F032_1_objet_non_pris_en_charge_liste_avec_statut_motif_et_commande_de_selection()
    {
        var r = Run();
        var item = r.Report.Slides[0].Items.Single(i => i.Name == "Contrôle");
        Assert.Equal("unsupported", item.Status); Assert.Contains("aucun code", item.Reason);
        Assert.Equal(256, item.SelectRef.SlideId); Assert.Equal(4, item.SelectRef.ShapeId);
        Assert.Contains("non pris en charge", r.Report.ToHtml());
        Assert.Contains("Eapsilon", r.Report.ToHtml());
    }

    [Fact]
    public void F014_1_prereglage_inconnu_joue_par_la_voie_generique_sans_repli_avec_mention_approche()
    {
        var e = Run().Model.Slides[0].Timing.Main[0].Effects;
        Assert.Equal("entr.fade", e[0].Kind);
        Assert.Equal("generic", e[1].Kind); Assert.Equal("approx", e[1].Fidelity.Status); Assert.Contains("voie générique", e[1].Fidelity.Reason);
        Assert.Null(e[1].Fallback);
    }

    [Fact]
    public void F033_effet_non_reproduit_marque_pour_repli_puis_remplace_quand_le_segment_existe()
    {
        var r = Run();
        var bad = r.Model.Slides[0].Timing.Main[0].Effects[2];
        Assert.Equal("unsupported", bad.Fidelity.Status); Assert.Contains("zzz", bad.Fidelity.Reason);
        var plan = FallbackPlanner.Plan(r.Model, new HashSet<string>());
        Assert.Contains(plan, p => p.EffectId == bad.Id);
        Assert.Contains(plan, p => p.EffectId == "s256/transition"); // transition d'une version future de PowerPoint
        var seg = new FallbackSegmentRef { CacheKey = plan[0].CacheKey, Asset = "sprite", Columns = 4, Frames = 15, DurMs = 500, Region = new Box { Cx = 100, Cy = 100 } };
        var r2 = Run(cache: new Dictionary<string, FallbackSegmentRef> { [bad.Id] = seg });
        var e2 = r2.Model.Slides[0].Timing.Main[0].Effects[2];
        Assert.Equal("fallback", e2.Fidelity.Status); Assert.Contains("Remplacé", e2.Fidelity.Reason); Assert.NotNull(e2.Fallback);
        Assert.Equal(1, r2.Report.Summary.Fallback);
    }

    [Fact]
    public void I01_ordre_du_modele_objet_retenu_divergence_signalee_et_lignes_de_l_hote_appliquees()
    {
        var om = new OmSnapshot { HostBuild = "16.0.17925", Slides = { new OmSlide { SlideId = 256,
            MainSequence = { new OmEffect { ShapeId = 3, DurationSec = 0.5 }, new OmEffect { ShapeId = 2, DurationSec = 0.5 }, new OmEffect { ShapeId = 3, DurationSec = 0.5 } } } } };
        var r = Run(om);
        var e = r.Model.Slides[0].Timing.Main[0].Effects;
        Assert.Equal(new[] { "s256/o3", "s256/o2", "s256/o3" }, e.Select(x => x.Target.Node));
        Assert.Contains(r.Model.Diagnostics, d => d.Code == "divergence-order" && d.Slide == "s256");
        Assert.Equal("16.0.17925", r.Report.HostBuild);
    }

    [Fact]
    public void F140_incremental_seule_la_diapositive_modifiee_est_reconvertie()
    {
        var first = Run();
        Assert.Equal(new[] { "s256", "s257" }, first.ReconvertedSlides);
        var second = Run(prev: first.Model);
        Assert.Empty(second.ReconvertedSlides);
        var prev = first.Model; prev.Slides[1].Fingerprint = "modifiée";
        Assert.Equal(new[] { "s257" }, Run(prev: prev).ReconvertedSlides);
    }

    [Fact]
    public void IF6_le_rapport_valide_son_schema_publie()
    {
        var schema = JsonSchema.FromText(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fidelity-report.schema.json")));
        var r = schema.Evaluate(JsonNode.Parse(ModelJson.Serialize(Run().Report)), new EvaluationOptions { OutputFormat = OutputFormat.List });
        Assert.True(r.IsValid, string.Join("\n", r.Details.Where(d => d.Errors != null).SelectMany(d => d.Errors!.Select(x => $"{d.InstanceLocation}: {x.Value}")).Take(10)));
    }

    [Fact]
    public void I13_transparence_par_double_fond_et_planche_de_sprites()
    {
        var black = new Rgba(2, 1, new byte[] { 0, 0, 0, 255, 100, 50, 0, 255 });
        var white = new Rgba(2, 1, new byte[] { 255, 255, 255, 255, 100, 50, 0, 255 });
        var m = Matting.FromBlackWhite(black, white);
        Assert.Equal(0, m.Px[3]); Assert.Equal(255, m.Px[7]); Assert.Equal(100, m.Px[4]);
        // pixel semi-transparent : rouge 50 % sur noir = 128, sur blanc = 255,128,128 → α ≈ 0,5, couleur ≈ 255,0,0
        var b2 = new Rgba(1, 1, new byte[] { 128, 0, 0, 255 }); var w2 = new Rgba(1, 1, new byte[] { 255, 128, 128, 255 });
        var m2 = Matting.FromBlackWhite(b2, w2); Assert.InRange(m2.Px[3], 126, 129); Assert.InRange(m2.Px[0], 252, 255); Assert.Equal(0, m2.Px[1]);
        var frames = Enumerable.Range(0, 5).Select(i => { var f = new Rgba(10, 10); f.Px[f.I(i + 2, 3) + 3] = 255; return f; }).ToList();
        var crop = Matting.Bounds(frames); Assert.Equal((2, 3, 5, 1), crop);
        var (sheet, cols) = SpriteSheet.Pack(frames, crop); Assert.Equal(3, cols); Assert.Equal((15, 2), (sheet.W, sheet.H));
        Assert.Equal("spriteAlpha", SpriteSheet.ChooseMode(90, 1_000_000)); Assert.Equal("videoOpaque", SpriteSheet.ChooseMode(200, 1_000_000));
        var png = Png.Encode(sheet); Assert.Equal(new byte[] { 137, 80, 78, 71 }, png[..4]);
    }
}
