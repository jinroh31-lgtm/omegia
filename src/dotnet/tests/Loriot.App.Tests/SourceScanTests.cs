using System.Text.RegularExpressions;
using System.Xml.Linq;
using Loriot.App;
using Xunit;

namespace Loriot.App.Tests;

/// <summary>Contrôles statiques de l'application Windows (non exécutable dans le nuage).</summary>
public class SourceScanTests
{
    private static string Dir()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(d!.FullName, "global.json"))) d = d.Parent;
        return Path.Combine(d.FullName, "dotnet", "Loriot.App");
    }
    private static IEnumerable<string> Sources() => Directory.EnumerateFiles(Dir(), "*.cs", SearchOption.AllDirectories).Where(f => !f.Contains(Path.DirectorySeparatorChar + "obj" + Path.DirectorySeparatorChar)).Select(File.ReadAllText);

    [Fact]
    public void F186_chaque_cle_citee_existe_en_francais_et_en_anglais()
    {
        var keys = Strings.Load("fr").Keys.ToHashSet(); var used = 0;
        foreach (var src in Sources())
            foreach (Match m in Regex.Matches(src, "_?[sS]\\[\"([a-zA-Z]+\\.[a-zA-Z.]+)\"")) { used++; if (!m.Groups[1].Value.EndsWith('.')) Assert.Contains(m.Groups[1].Value, keys); }
        Assert.True(used > 60);
        foreach (var g in new[] { "module.navigation.free", "module.navigation.limited", "module.navigation.forward", "module.resume.prompt", "module.resume.auto", "module.resume.off", "module.state.final", "module.state.initial", "action.course", "action.stateOnReturn" }) Assert.Contains(g, keys);
    }

    [Fact]
    public void F205_aucune_boite_modale_ni_fenetre_possedee_par_l_hote()
    {
        foreach (var src in Sources())
        {
            Assert.DoesNotContain("MessageBox", src); Assert.DoesNotContain("GWLP_HWNDPARENT", src); Assert.DoesNotContain(".Owner =", src);
            Assert.DoesNotContain("ShowDialog()", src); // sélecteurs de fichiers : toujours avec une fenêtre de l'outil pour propriétaire
        }
    }

    [Fact]
    public void Styles_XAML_bien_formes_et_jetons_connus()
    {
        var src = File.ReadAllText(Path.Combine(Dir(), "Ui", "Windows.cs"));
        var xaml = Regex.Match(src, "Styles = \"\"\"(.*?)\"\"\";", RegexOptions.Singleline).Groups[1].Value;
        XDocument.Parse(xaml.Trim());
        var tokens = File.ReadAllText(Path.Combine(Dir(), "..", "..", "..", "design", "out", "xaml", "Tokens.Clair.xaml"));
        foreach (Match m in Regex.Matches(src, "(?:DynamicResource |\")(C\\.[A-Za-z0-9]+)")) Assert.Contains("x:Key=\"" + m.Groups[1].Value + "\"", tokens);
    }
}
