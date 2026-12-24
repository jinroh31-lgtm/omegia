using System.Text.Json.Nodes;
using Json.Schema;
using Loriot.Convert;
using Loriot.Model;
using Loriot.Ooxml;
using Loriot.Ooxml.Tests;
using Loriot.Publish.Fonts;
using Loriot.Publish.Scene;
using Xunit;
using static Loriot.Ooxml.Tests.PptxBuilder;

namespace Loriot.Publish.Scene.Tests;

public class SceneTests
{
    static readonly byte[] Png1 = System.Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
    /// <summary>Police sfnt minimale : une table OS/2 dont seul fsType compte.</summary>
    static byte[] Font(int fsType)
    {
        var b = new byte[12 + 16 + 12];
        b[5] = 1; // numTables = 1
        "OS/2"u8.ToArray().CopyTo(b, 12); b[12 + 11] = 28; // offset = 28
        b[28 + 8] = (byte)(fsType >> 8); b[28 + 9] = (byte)fsType;
        return b;
    }
    static (ConversionResult conv, JsonObject model) Convert1()
    {
        var pic = "<p:pic><p:nvPicPr><p:cNvPr id=\"5\" name=\"Photo\" descr=\"Une photo\"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed=\"rIdI\"/><a:srcRect l=\"10000\"/></p:blipFill><p:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"914400\" cy=\"914400\"/></a:xfrm><a:prstGeom prst=\"ellipse\"><a:avLst/></a:prstGeom></p:spPr></p:pic>";
        var bytes = new PptxBuilder()
            .Slide(Rect(2, "Texte", 0, 0, 914400, 914400, text: "<a:p><a:r><a:rPr><a:latin typeface=\"Libre\"/></a:rPr><a:t>Libre</a:t></a:r><a:r><a:rPr><a:latin typeface=\"Fermee\"/></a:rPr><a:t>Fermée</a:t></a:r></a:p>"))
            .Slide(pic, rels: ("rIdI", "image", "../media/image1.png", false))
            .Media("ppt/media/image1.png", Png1).Build();
        var file = OoxmlReader.Read(new MemoryStream(bytes));
        var conv = new Converter(PresetTable.Load(Path.Combine(AppContext.BaseDirectory, "tables", "provisional", "presets.csv"))).Convert(file);
        return (conv, JsonNode.Parse(ModelJson.Serialize(conv.Model))!.AsObject());
    }
    static SceneCompiler Compiler(ConversionResult c) => new(id => c.Assets.TryGetValue(id, out var a) ? new SceneAsset(a.Data, a.Ext) : null,
        fam => fam switch { "Libre" => Font(0), "Fermee" => Font(2), _ => null });

    [Fact]
    public void F002_2_diapositive_sans_image_aucun_fichier_matriciel()
    {
        var (c, m) = Convert1(); var sc = Compiler(c);
        var o = sc.Compile(m, (JsonObject)m["slides"]![0]!);
        Assert.DoesNotContain(o.Assets, f => f.Path.StartsWith("m/i/"));
    }

    [Fact]
    public void F004_image_publiee_par_empreinte_rognage_et_texte_alternatif_conserves()
    {
        var (c, m) = Convert1(); var o = Compiler(c).Compile(m, (JsonObject)m["slides"]![1]!);
        var f = Assert.Single(o.Assets); Assert.Matches("^m/i/[0-9a-f]{12}\\.png$", f.Path);
        var pic = o.Payload["slide"]!["layers"]![0]!;
        Assert.Equal("Une photo", (string?)pic["altText"]); Assert.Equal(10000, (long)pic["srcRect"]!["l"]!); Assert.Equal("ellipse", (string?)pic["geometry"]!["preset"]);
        Assert.Equal(f.Path, (string?)o.Payload["assets"]![(string)pic["image"]!]);
    }

    [Fact]
    public void F005_police_autorisee_incorporee_police_restreinte_signalee()
    {
        var (c, m) = Convert1(); var sc = Compiler(c); var o = sc.Compile(m, (JsonObject)m["slides"]![0]!);
        Assert.Single(o.Payload["fonts"]!.AsArray());
        Assert.Contains(o.Assets, f => f.Path.StartsWith("data/f/f") && f.Path.EndsWith(".js"));
        Assert.Contains(sc.Notes, n => n.Contains("Fermee") && n.Contains("interdisant"));
        Assert.True(FontLicense.Embeddable(FontLicense.ReadFsType(Font(8)))); Assert.False(FontLicense.Embeddable(FontLicense.ReadFsType(Font(0x0200))));
    }

    [Fact]
    public void IF4_charge_utile_valide_le_schema_publie()
    {
        var (c, m) = Convert1(); var sc = Compiler(c);
        var schema = JsonSchema.FromText(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "loriot-slide-payload.schema.json")));
        foreach (var s in m["slides"]!.AsArray())
        {
            var r = schema.Evaluate(sc.Compile(m, (JsonObject)s!).Payload, new EvaluationOptions { OutputFormat = OutputFormat.List });
            Assert.True(r.IsValid, string.Join("\n", r.Details.Where(d => d.Errors != null).SelectMany(d => d.Errors!.Select(x => $"{d.InstanceLocation}: {x.Value}")).Take(10)));
        }
    }
}
