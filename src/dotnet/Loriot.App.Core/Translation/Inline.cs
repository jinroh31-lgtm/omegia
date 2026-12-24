using System.Text;
using System.Text.RegularExpressions;

namespace Loriot.App.Translation;

/// <summary>Morceau d'un texte à traduire : du texte, l'ouverture ou la fermeture d'une mise en forme, ou un élément à laisser en place.</summary>
public enum TokKind { Text, Open, Close, Ph }
public readonly record struct Tok(TokKind Kind, string V, string? Shown = null);

public static class Inline
{
    /// <summary>Forme comparable : espaces réunis, repères conservés.</summary>
    public static string Key(IEnumerable<Tok> l) => Regex.Replace(string.Concat(l.Select(t => t.Kind switch { TokKind.Text => t.V, TokKind.Open => "\uE000" + t.V + "\uE001", TokKind.Close => "\uE002" + t.V + "\uE001", _ => "\uE003" + t.V + "\uE001" })), @"\s+", " ").Trim();
    public static string Plain(IEnumerable<Tok> l) => string.Concat(l.Select(t => t.Kind == TokKind.Text ? t.V : t.Kind == TokKind.Ph ? t.Shown ?? " " : ""));
    public static List<Tok> Merge(IEnumerable<Tok> l) { var o = new List<Tok>(); foreach (var t in l) { if (t.Kind == TokKind.Text && t.V.Length == 0) continue; if (t.Kind == TokKind.Text && o.Count > 0 && o[^1].Kind == TokKind.Text) o[^1] = new(TokKind.Text, o[^1].V + t.V); else o.Add(t); } return o; }
    /// <summary>Repères perdus ou ajoutés par la traduction.</summary>
    public static bool SameMarks(IReadOnlyList<Tok> a, IReadOnlyList<Tok> b) { static string M(IReadOnlyList<Tok> l) => string.Join(' ', l.Where(t => t.Kind != TokKind.Text).Select(t => (int)t.Kind + t.V).OrderBy(x => x, StringComparer.Ordinal)); return M(a) == M(b); }

    // Dans les textes des quiz, activités et dialogues : mise en forme (**gras**), formules ($…$), adresses, trous [[…|…]] et champs %…% sont protégés.
    private static readonly Regex Marks = new(@"\$[^$\n]+\$|\]\((?:https?://|mailto:)[^)\s]*\)|\[\[\*?|\]\]|\*\*|%[A-Z_]{2,}%", RegexOptions.Compiled);
    public static List<Tok> Parse(string s, bool cloze)
    {
        var o = new List<Tok>(); var at = 0; var n = 0; foreach (Match m in Marks.Matches(s)) { Text(s[at..m.Index]); o.Add(new(TokKind.Ph, (++n).ToString(), m.Value)); at = m.Index + m.Length; } Text(s[at..]); return Merge(o);
        void Text(string t) { if (!cloze) { o.Add(new(TokKind.Text, t)); return; } var p = t.Split('|'); for (var i = 0; i < p.Length; i++) { if (i > 0) o.Add(new(TokKind.Ph, (++n).ToString(), "|")); o.Add(new(TokKind.Text, p[i])); } }
    }
    /// <summary>Texte rebâti ; un repère inconnu est ignoré.</summary>
    public static string Build(IReadOnlyList<Tok> source, IReadOnlyList<Tok> target) { var ph = source.Where(t => t.Kind == TokKind.Ph).GroupBy(t => t.V).ToDictionary(g => g.Key, g => g.First().Shown ?? ""); var b = new StringBuilder(); foreach (var t in target) if (t.Kind == TokKind.Text) b.Append(t.V); else if (t.Kind == TokKind.Ph && ph.TryGetValue(t.V, out var s)) b.Append(s); return b.ToString(); }
}

/// <summary>Un texte à traduire. `Id` : stable dans son document ; `Note` : ce que c'est, pour le traducteur.</summary>
public sealed record Unit(string Id, IReadOnlyList<Tok> Source, string? Note = null);
/// <summary>Un ensemble de textes : une diapositive, ses notes, un quiz… `Key` : identifiant ; `Name` : nom lisible.</summary>
public sealed record TextDoc(string Key, string Name, IReadOnlyList<Unit> Units);
