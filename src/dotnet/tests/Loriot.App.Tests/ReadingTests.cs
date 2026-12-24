using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public class ReadingTests
{
    [Theory]
    [InlineData("a b c d", "", "a b c d")]
    [InlineData("a b c d", "d c b a", "d c b a")]
    [InlineData("a b c d", "d x b", "a d b c")]       // x a disparu ; a et c sont nouveaux : a en tête, c après b
    [InlineData("a b n c", "c b a", "c b n a")]
    [InlineData("a b", "x y", "a b")]
    [InlineData("a b c", "b b a", "b c a")]
    public void F189_objets_ajoutes_ou_retires_apres_le_reglage(string host, string saved, string want)
    {
        var got = ReadingOrder.Merge(host.Split(' '), saved.Split(' ', System.StringSplitOptions.RemoveEmptyEntries)); Assert.Equal(host.Split(' ').Order(), got.Order());
        Assert.Equal(want, string.Join(' ', got));
    }
    [Fact]
    public void F189_reglage_range_dans_le_projet_et_retire_sans_trace()
    {
        var set = (JsonObject)JsonNode.Parse("{\"a11y\":{\"lang\":\"fr\"}}")!; ReadingOrder.Save(set, new[] { "s1/o3", "s1/o2" }); Assert.Equal(new[] { "s1/o3", "s1/o2" }, ReadingOrder.Saved(set)); ReadingOrder.Save(set, null); Assert.Equal("{\"a11y\":{\"lang\":\"fr\"}}", set.ToJsonString());
        var empty = new JsonObject(); ReadingOrder.Save(empty, new[] { "s1/o3" }); ReadingOrder.Save(empty, null); Assert.Equal("{}", empty.ToJsonString()); Assert.Null(ReadingOrder.Saved((JsonObject)JsonNode.Parse("{\"a11y\":{\"readingOrder\":[1,null,{}]}}")!));
    }
    [Fact]
    public void F189_ce_que_dit_un_lecteur_d_ecran()
    {
        const string T = "{\"paragraphs\":[{\"runs\":[{\"text\":\"Un \"},{\"text\":\"mot\"}]},{\"runs\":[{\"text\":\"deux\"}]}]}";
        var s = (JsonObject)JsonNode.Parse("{\"key\":\"s1\",\"readingOrder\":[\"1\",\"2\",\"3\",\"4\",\"5\",\"6\",\"7\",\"8\",\"9\",\"10\"],\"layers\":[" +
            "{\"id\":\"1\",\"kind\":\"shape\",\"name\":\"Titre 1\",\"placeholder\":{\"type\":\"title\"},\"xfrm\":{\"x\":10,\"y\":5,\"cx\":50,\"cy\":25},\"text\":" + T + "}," +
            "{\"id\":\"2\",\"kind\":\"shape\",\"name\":\"Rectangle 2\"},{\"id\":\"3\",\"kind\":\"shape\",\"name\":\"Flèche\",\"altText\":\"Vers la suite\"}," +
            "{\"id\":\"4\",\"kind\":\"picture\",\"name\":\"Image 4\"},{\"id\":\"5\",\"kind\":\"picture\",\"name\":\"Image 5\",\"altText\":\"Un pont\",\"decorative\":true}," +
            "{\"id\":\"6\",\"kind\":\"group\",\"name\":\"Groupe\",\"altText\":\"Étapes\",\"children\":[{\"id\":\"a\",\"kind\":\"shape\",\"text\":" + T + "},{\"id\":\"b\",\"kind\":\"shape\"}]}," +
            "{\"id\":\"7\",\"kind\":\"table\",\"name\":\"Tableau\",\"rows\":[{\"cells\":[{\"text\":" + T + "},{}]}]},{\"id\":\"8\",\"kind\":\"shape\",\"name\":\"Bouton Suite\",\"action\":{\"click\":{\"kind\":\"next\"}}}," +
            "{\"id\":\"9\",\"kind\":\"shape\",\"name\":\"Pied\",\"origin\":\"layout\",\"text\":" + T + "},{\"id\":\"10\",\"kind\":\"shape\",\"hidden\":true,\"text\":" + T + "}]}")!;
        var l = ReadingItems.Of(s, 100, 50); Assert.Equal(new[] { "Un mot · deux", "", "Vers la suite", "Image 4", "", "Étapes : Un mot · deux", "Un mot · deux", "Bouton Suite", "Un mot · deux" }, l.Select(i => i.Text));
        Assert.Equal(new[] { null, "empty", null, null, "decorative", null, null, null, null }, l.Select(i => i.Quiet)); Assert.Equal(("title", 10.0, 10.0, 50.0, 50.0), (l[0].Role, l[0].X, l[0].Y, l[0].W, l[0].H)); Assert.Equal("button", l[7].Role); Assert.True(l[3].NoAlt); Assert.False(l[2].NoAlt); Assert.True(l[8].Theme);
    }
}
