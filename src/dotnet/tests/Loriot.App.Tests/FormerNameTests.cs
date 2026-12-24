using System.Text.Json.Nodes;
using Loriot.App;
using Loriot.Project;
using Loriot.Publish.Module;
using Xunit;

namespace Loriot.App.Tests;

public class FormerNameTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("ancien-nom-").FullName; public void Dispose() => Directory.Delete(_dir, true);
    [Fact]
    public void Fichiers_de_l_ancien_nom_lus_et_renommes()
    {
        Directory.CreateDirectory(Path.Combine(_dir, "contents")); var f = Path.Combine(_dir, "contents", "q1.quiz.json"); File.WriteAllText(f, "{\"format\":\"eapsilon.quiz\",\"version\":1,\"id\":\"q1\",\"title\":\"Ancien\"}");
        var o = JsonNode.Parse(File.ReadAllText(f))!.AsObject(); Assert.Equal("omegia.quiz", FormerName.Format(o)); Assert.Equal("omegia.quiz", (string?)o["format"]);
        var p = JsonNode.Parse(System.Text.Encoding.UTF8.GetString(DeterministicJson.ToBytes(new Preferences { Language = "en" }.ToJson())))!.AsObject(); p["format"] = "eapsilon.preferences"; Assert.Equal("en", Preferences.FromJson(p).Language);
        var t = Path.Combine(_dir, "a.theme.json"); File.WriteAllText(t, "{\"format\":\"eapsilon.quiz-theme\",\"theme\":{\"accent\":\"#112233\"}}"); Assert.Equal("#112233", (string?)QuizTheme.Load(t)!["accent"]);
    }
    [Theory]
    [InlineData("{\"format\":\"autre.quiz\"}", "autre.quiz")] [InlineData("{\"format\":3}", null)] [InlineData("{}", null)] [InlineData("{\"format\":\"eapsilonquiz\"}", "eapsilonquiz")]
    public void Le_reste_ne_change_pas(string json, string? want) => Assert.Equal(want, FormerName.Format(JsonNode.Parse(json)!.AsObject()));
}
