using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Project;
using Loriot.Publish.Checks;
using Xunit;

namespace Loriot.App.Tests;

public class LogicTests
{
    private static JsonObject Slide(string key, params string[] ids) => new() { ["key"] = key, ["layers"] = new JsonArray(ids.Select(i => (JsonNode)new JsonObject { ["id"] = $"{key}/{i}", ["kind"] = "shape", ["name"] = i }).ToArray()) };
    [Fact]
    public void F200_regles_cassees_signalees_avant_publication()
    {
        var p = ProjectDocument.New("p", "a.pptx", "A"); var logic = JsonNode.Parse("""{"on":true,"vars":[{"id":"n"}],"rules":[{"on":"click","slide":"s1","obj":"s1/o1","do":[{"do":"add","v":"n","val":1}]},{"on":"click","slide":"s1","obj":"s1/o9","do":[{"do":"go","to":"s9"}]},{"on":"change","v":"z","do":[{"do":"say","val":"x"}]},{"on":"enter","slide":"s7","do":[{"do":"go","to":"next"}]},{"on":"enter","slide":"s1","if":[{"v":"seen:s1"}],"do":[{"do":"go","to":"end"}]}]}""")!;
        p.Course["logic"] = logic; var slides = new List<JsonObject> { Slide("s1", "o1") }; var got = new List<string>(); LogicCheck.Run(p, slides, new HashSet<string> { "s1" }, (c, s, n) => got.Add($"{n}{c}@{s}"));
        Assert.Equal(new[] { "2logicObject@s1", "2logicSlide@s1", "3logicVar@", "4logicSlide@" }, got); logic["on"] = false; got.Clear(); LogicCheck.Run(p, slides, new HashSet<string> { "s1" }, (c, _, _) => got.Add(c)); Assert.Empty(got);
    }
    [Fact]
    public void F200_annuler_un_reglage_du_module_garde_les_regles()
    {
        var root = (JsonObject)JsonNode.Parse("""{"course":{"title":"A"},"slides":{}}""")!; var u = new UndoStack(root); u.Do("action.course", r => r["course"]!["title"] = "B"); root["course"]!["logic"] = new JsonObject { ["on"] = true }; u.Undo(); Assert.Equal("A", (string?)root["course"]!["title"]); Assert.True((bool)root["course"]!["logic"]!["on"]!); u.Redo(); Assert.True((bool)root["course"]!["logic"]!["on"]!);
    }
    [Fact]
    public void Parcours_relu_avant_publication_transmis_sans_les_notes_et_traduit()
    {
        var p = ProjectDocument.New("p", "a.pptx", "A"); p.SyncSlideOrder(new long[] { 1, 2, 3 }); var way = JsonNode.Parse("""{"on":true,"nodes":[{"id":"d","kind":"start"},{"id":"a","kind":"slide","slide":"s1"},{"id":"q","kind":"ask","text":"Où ?","options":[{"id":"o1","label":"Ici"},{"id":"o2","label":"Là"}]},{"id":"b","kind":"slide","slide":"s2"},{"id":"c","kind":"slide","slide":"s3"},{"id":"g","kind":"slide","slide":"s9"},{"id":"e","kind":"end","text":"Fini"},{"id":"n","kind":"note","text":"secret"}],"links":[{"from":"d","port":"next","to":"a"},{"from":"a","port":"next","to":"q"},{"from":"q","port":"o1","to":"b"},{"from":"b","port":"pass","to":"e"}]}""")!;
        p.Course["scenario"] = way; var slides = new List<JsonObject> { Slide("s1", "o1"), Slide("s2", "o1"), Slide("s3", "o1") }; List<string> Codes() { var l = new List<string>(); ScenarioCheck.Run(p, slides, (c, s) => l.Add(c + "@" + s)); return l; }
        Assert.Equal(new[] { "pathOpen@", "pathLost@s3", "pathGone@" }, Codes()); ((JsonArray)way["links"]!).RemoveAt(3); Assert.Contains("pathEnd@", Codes()); slides[1]["layers"]![0]!["action"] = new JsonObject { ["click"] = new JsonObject { ["kind"] = "slide", ["slide"] = "s3" } }; Assert.DoesNotContain("pathLost@s3", Codes());
        var cfg = Loriot.Publish.Module.PlayerConfigBuilder.Build(p, slides, null, "fr"); Assert.DoesNotContain("secret", cfg.ToJsonString()); Assert.True((bool)cfg["logic"]!["on"]!); Assert.Equal(7, cfg["scenario"]!["nodes"]!.AsArray().Count);
        way["on"] = false; Assert.Empty(Codes()); Assert.Null(Loriot.Publish.Module.PlayerConfigBuilder.Build(p, slides, null, "fr")["scenario"]);
        var u = new UndoStack(p.Root); u.Do("action.course", r => r["course"]!["title"] = "B"); p.Course["scenario"]!["on"] = true; u.Undo(); Assert.True((bool)p.Course["scenario"]!["on"]!);
    }
}
