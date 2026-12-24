using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public class LookTests
{
    [Fact]
    public void F136_habillage_importe_nettoye()
    {
        var k = LookContent.Clean((JsonObject)JsonNode.Parse("""{"version":9,"base":"futur","colors":{"panel":"#112233","text":"red;}","neuf":"#000000"},"radius":999,"font":"x","layout":"plan","layouts":[{"id":"plan","title":false,"outline":"dessous","hide":["play","next","play"],"cam":{"size":900}},{"id":"a b"},5],"inconnu":1}""")!);
        Assert.Equal("""{"version":1,"base":"atelier","colors":{"panel":"#112233"},"radius":24,"layout":"plan","layouts":[{"id":"plan","title":false,"counter":true,"outline":"drawer","progress":"both","cam":{"layout":"side","size":50},"hide":["play"]}]}""", k.ToJsonString()); Assert.Equal("""{"version":1,"base":"atelier"}""", LookContent.Clean(null).ToJsonString());
    }
    [Fact]
    public void F201_theme_de_la_presentation()
    {
        var d = LookContent.Deck((JsonObject)JsonNode.Parse("""{"theme":{"colors":{"lt1":"FFFFFFFF","dk1":"000000FF","lt2":"E7E6E6FF","accent1":"4472C4FF"},"fonts":{"minor":{"latin":"Calibri"}}}}""")!)!; Assert.Equal("""{"frame":"#E7E6E6","panel":"#FFFFFF","text":"#000000","accent":"#4472C4","font":"Calibri"}""", d.ToJsonString()); Assert.Null(LookContent.Deck(null));
    }
    [Fact]
    public void F136_annuler_un_reglage_garde_l_habillage()
    {
        var root = (JsonObject)JsonNode.Parse("""{"course":{"title":"A"},"slides":{"s1":{}}}""")!; var u = new UndoStack(root); u.Do("action.course", r => r["course"]!["title"] = "B"); root["course"]!["look"] = new JsonObject { ["base"] = "garance" }; root["slides"]!["s1"]!["look"] = "bare"; u.Undo(); Assert.Equal(("A", "garance", "bare"), ((string)root["course"]!["title"]!, (string)root["course"]!["look"]!["base"]!, (string)root["slides"]!["s1"]!["look"]!));
    }
}
