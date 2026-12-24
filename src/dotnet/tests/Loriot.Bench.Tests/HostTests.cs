// Tests « poste » (catégorie Host) : exigent PowerPoint de bureau et une session Windows interactive.
// Ignorés dans le nuage ; exécutés sur le poste avec LORIOT_POSTE=1 (voir blanche/tests/a-executer-sur-le-poste.md).
using System.Diagnostics;
using Loriot.Convert;
using Loriot.Ooxml;
using Xunit;

namespace Loriot.Bench.Tests;

public sealed class PosteFactAttribute : FactAttribute
{
    public PosteFactAttribute() { if (Environment.GetEnvironmentVariable("LORIOT_POSTE") != "1" || !OperatingSystem.IsWindows()) Skip = "test poste (PowerPoint requis) : LORIOT_POSTE=1 sur Windows"; }
}

[Trait("Category", "Host")]
public class HostTests
{
    static string Run => Environment.GetEnvironmentVariable("LORIOT_BENCH_RUN") ?? Path.Combine(Path.GetTempPath(), "loriot-bench-poste");

    [PosteFact]
    public void F001_1_poste_corpus_C01_C05_lu_dans_l_ordre_du_modele_objet_avec_minutages_du_fichier()
    {
        Assert.Equal(0, Program.Main(new[] { "corpus", "--families", "C01,C05", "--out", Run }));
        var table = PresetTable.Load(Path.Combine(AppContext.BaseDirectory, "tables", "provisional", "presets.csv"));
        foreach (var f in Directory.GetFiles(Run, "*.pptx"))
        {
            var r = new Converter(table).Convert(OoxmlReader.Read(f));
            Assert.All(r.Model.Slides, s => Assert.Single(s.Timing.Main.SelectMany(x => x.Effects)));
            Assert.DoesNotContain(r.Model.Diagnostics, d => d.Code.StartsWith("divergence"));
        }
    }

    [PosteFact]
    public void I01_poste_extraction_de_la_table_des_prereglages()
    {
        var outDir = Path.Combine(Run, "tables");
        Assert.Equal(0, Program.Main(new[] { "extract", "--out", outDir }));
        Assert.NotEmpty(Directory.GetFiles(outDir, "extract-*.csv"));
    }

    [PosteFact]
    public void F034_1_poste_oracle_produit_par_CreateVideo()
    {
        Assert.Equal(0, Program.Main(new[] { "oracle", "--run", Run, "--fps", "30", "--height", "1080" }));
        Assert.All(Directory.GetFiles(Run, "*.mp4.status"), s => Assert.Equal("done", File.ReadAllText(s)));
    }

    [PosteFact]
    public void F124_poste_Edge_capture_le_module_avec_horloge_virtuelle()
    {
        var module = Environment.GetEnvironmentVariable("LORIOT_MODULE") ?? throw new InvalidOperationException("LORIOT_MODULE non défini");
        var sw = Stopwatch.StartNew();
        Assert.Equal(0, Program.Main(new[] { "candidate", "--run", Run, "--module", module }));
        Assert.True(File.Exists(Path.Combine(Run, "candidate", "versions.json")));
        _ = sw;
    }
}
