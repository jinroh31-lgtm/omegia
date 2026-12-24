using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public class SpeakerTests
{
    [Fact]
    public void F061_fiches_nettoyees()
    {
        var o = SpeakerContent.Clean((JsonObject)JsonNode.Parse("""{"list":[{"id":"a","name":" Alice ","role":"","photo":"../x.png","logo":"media/l.png","photoSrc":"data:x"},{"id":"none","name":"B"},{"id":"a b"}],"def":"zz"}""")!)!; Assert.Equal("""{"list":[{"id":"a","name":"Alice","logo":"media/l.png"}]}""", o.ToJsonString()); Assert.Null(SpeakerContent.Clean(new JsonObject()));
        Assert.True(SpeakerContent.Mail("a.b@c.fr")); Assert.False(SpeakerContent.Mail("a@b")); Assert.False(SpeakerContent.Mail("a@b.fr\" onclick"));
    }
    [Fact]
    public void F061_annuler_un_reglage_garde_les_intervenants()
    {
        var root = (JsonObject)JsonNode.Parse("""{"course":{"title":"A"},"slides":{"s1":{}}}""")!; var u = new UndoStack(root); u.Do("action.course", r => r["course"]!["title"] = "B"); root["course"]!["speakers"] = new JsonObject { ["def"] = "a" }; root["slides"]!["s1"]!["speaker"] = "a"; u.Undo(); Assert.Equal(("A", "a", "a"), ((string)root["course"]!["title"]!, (string)root["course"]!["speakers"]!["def"]!, (string)root["slides"]!["s1"]!["speaker"]!));
    }
    [Fact]
    public void F063_video_en_ligne_placee_sur_son_objet()
    {
        var m = (JsonObject)JsonNode.Parse("""{"slideSize":{"cx":1000,"cy":500},"media":[{"id":"v","source":{"online":"https://youtu.be/AbCd_123"}},{"id":"w","source":{"embeddedHash":"w"}}],"slides":[{"key":"s1","layers":[{"kind":"media","id":"s1/2","name":"Vidéo","media":"v","xfrm":{"x":100,"y":50,"cx":500,"cy":250}},{"kind":"media","id":"s1/3","media":"w","xfrm":{"x":0,"y":0,"cx":1,"cy":1}}]}]}""")!;
        var i = Assert.Single(WebContent.Hosted(m, (JsonObject)m["slides"]![0]!)); Assert.Equal(("hote-s1-2", 10.0, 10.0, 50.0, 50.0), ((string)i["id"]!, (double)i["x"]!, (double)i["y"]!, (double)i["w"]!, (double)i["h"]!));
    }
}
