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
}
