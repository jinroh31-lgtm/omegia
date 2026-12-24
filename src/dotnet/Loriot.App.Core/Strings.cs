using System.Text.Json;

namespace Loriot.App;

/// <summary>Chaînes d'interface externalisées (FR d'abord, EN ensuite) ; langue alignée par défaut sur l'hôte (F-186).</summary>
public sealed class Strings
{
    private readonly Dictionary<string, string> _t;
    public string Lang { get; }

    private Strings(string lang, Dictionary<string, string> t) { Lang = lang; _t = t; }

    public static Dictionary<string, string> Load(string lang)
    {
        using var s = typeof(Strings).Assembly.GetManifestResourceStream("strings." + lang + ".json") ?? throw new InvalidOperationException(lang);
        return JsonSerializer.Deserialize<Dictionary<string, string>>(s)!;
    }

    /// <summary>« host » ⇒ langue de l'interface de l'hôte (LCID) ; non prise en charge ⇒ anglais.</summary>
    public static string Resolve(string preference, int hostLcid) => preference switch
    {
        "fr" => "fr", "en" => "en",
        _ => (hostLcid & 0x3FF) == 0x0C ? "fr" : "en",
    };

    public static Strings For(string lang) => new(lang, Load(lang));

    public string this[string key, params (string, object)[] args]
    {
        get
        {
            var s = _t.TryGetValue(key, out var v) ? v : key;
            foreach (var (k, a) in args) s = s.Replace("{" + k + "}", System.Convert.ToString(a, System.Globalization.CultureInfo.GetCultureInfo(Lang)), StringComparison.Ordinal);
            return s;
        }
    }

    public IReadOnlyCollection<string> Keys => _t.Keys;
}
