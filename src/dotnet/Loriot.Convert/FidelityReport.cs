// IF-6 — rapport de fidélité (F-032) : statut par objet, effet et transition, motif, commande de sélection.
// Aucune valeur chiffrée sans benchRef (architecture §2.4).
using System.Globalization;
using System.Net;
using System.Text;
using Loriot.Model;

namespace Loriot.Convert;

public sealed class SelectRef { public long SlideId { get; set; } public long? ShapeId { get; set; } public long? EffectId { get; set; } }
public sealed class BenchRef { public string Family { get; set; } = ""; public string CaseKind { get; set; } = ""; public string RunId { get; set; } = ""; public string BenchVersion { get; set; } = ""; public string HostBuild { get; set; } = ""; public string Metric { get; set; } = ""; public double Value { get; set; } public string Unit { get; set; } = ""; }
public sealed class FidelityItem { public string Kind { get; set; } = "object"; public string Id { get; set; } = ""; public string Name { get; set; } = ""; public string Status { get; set; } = "exact"; public string? Reason { get; set; } public SelectRef SelectRef { get; set; } = new(); public BenchRef? BenchRef { get; set; } }
public sealed class FidelitySummary { public long Exact { get; set; } public long Approx { get; set; } public long Fallback { get; set; } public long Unsupported { get; set; } }
public sealed class FidelitySlide { public string Slide { get; set; } = ""; public long Index { get; set; } public string Title { get; set; } = ""; public List<FidelityItem> Items { get; set; } = new(); }

public sealed class FidelityReport
{
    public string Format { get; set; } = "loriot.fidelity-report"; public int Version { get; set; } = 1; public string Product { get; set; } = "Eapsilon";
    public string ConverterVersion { get; set; } = Converter.Version; public string? HostBuild { get; set; } public string PresentationFingerprint { get; set; } = "";
    public FidelitySummary Summary { get; set; } = new(); public List<FidelitySlide> Slides { get; set; } = new();

    static long Num(string id, char tag)
    {
        var i = id.LastIndexOf("/" + tag, StringComparison.Ordinal); if (i < 0) return 0;
        return long.TryParse(id[(i + 2)..], NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : 0;
    }
    public static FidelityReport Build(PresentationModel m)
    {
        var r = new FidelityReport { HostBuild = m.HostBuild, PresentationFingerprint = Ooxml.OoxmlReader.Sha(m.Slides.Select(s => Encoding.UTF8.GetBytes(s.Fingerprint)).ToArray()) };
        foreach (var s in m.Slides)
        {
            var sid = long.Parse(s.Key[1..], CultureInfo.InvariantCulture);
            var fs = new FidelitySlide { Slide = s.Key, Index = s.Index, Title = s.Title.Auto };
            void Obj(SceneNode n) { fs.Items.Add(new FidelityItem { Kind = "object", Id = n.Id, Name = n.Name, Status = n.Fidelity.Status, Reason = n.Fidelity.Reason, SelectRef = new SelectRef { SlideId = sid, ShapeId = n.Origin == "slide" ? Num(n.Id, 'o') : null } }); if (n.Kids is { } g) foreach (var c in g) Obj(c); }
            foreach (var n in s.Layers) Obj(n);
            foreach (var e in s.Timing.Main.SelectMany(x => x.Effects).Concat(s.Timing.Interactive.SelectMany(x => x.Effects)))
                fs.Items.Add(new FidelityItem { Kind = "effect", Id = e.Id, Name = $"{e.Kind} — {NameOf(s, HostLines.Frame(e.Target.Node))}", Status = e.Fidelity.Status, Reason = e.Fidelity.Reason, SelectRef = new SelectRef { SlideId = sid, ShapeId = Num(HostLines.Frame(e.Target.Node), 'o'), EffectId = Num(e.Id, 'e') } });
            if (s.Transition != null) fs.Items.Add(new FidelityItem { Kind = "transition", Id = $"{s.Key}/transition", Name = s.Transition.Kind, Status = s.Transition.Fidelity.Status, Reason = s.Transition.Fidelity.Reason, SelectRef = new SelectRef { SlideId = sid } });
            foreach (var it in fs.Items) switch (it.Status) { case "exact": r.Summary.Exact++; break; case "approx": r.Summary.Approx++; break; case "fallback": r.Summary.Fallback++; break; default: r.Summary.Unsupported++; break; }
            r.Slides.Add(fs);
        }
        return r;
    }
    static string NameOf(SlideModel s, string id)
    {
        SceneNode? Find(IEnumerable<SceneNode> l) { foreach (var n in l) { if (n.Id == id) return n; if (n.Kids is { } g && Find(g) is { } x) return x; } return null; }
        return Find(s.Layers)?.Name ?? id;
    }

    /// <summary>Export lisible (F-032 « exportable ») : HTML autonome, sans script ni ressource externe.</summary>
    public string ToHtml()
    {
        static string E(string? s) => WebUtility.HtmlEncode(s ?? "");
        var label = new Dictionary<string, string> { ["exact"] = "exact", ["approx"] = "approché", ["fallback"] = "remplacé par repli", ["unsupported"] = "non pris en charge" };
        var sb = new StringBuilder();
        sb.Append("<!doctype html>\n<html lang=\"fr\"><head><meta charset=\"utf-8\"><title>Rapport de fidélité — Eapsilon</title></head><body>\n");
        sb.Append($"<h1>Rapport de fidélité</h1>\n<p>Eapsilon {E(ConverterVersion)}{(HostBuild != null ? $", PowerPoint {E(HostBuild)}" : "")}. Exact : {Summary.Exact} ; approché : {Summary.Approx} ; remplacé par repli : {Summary.Fallback} ; non pris en charge : {Summary.Unsupported}.</p>\n");
        sb.Append("<p>Les statuts viennent de la conversion ; aucun écart n'est chiffré pour un élément non mesuré par le banc.</p>\n");
        foreach (var s in Slides)
        {
            sb.Append($"<h2>Diapositive {s.Index + 1} : {E(s.Title)}</h2>\n<table><thead><tr><th scope=\"col\">Élément</th><th scope=\"col\">Type</th><th scope=\"col\">Statut</th><th scope=\"col\">Motif</th></tr></thead><tbody>\n");
            foreach (var i in s.Items) sb.Append($"<tr><td>{E(i.Name)}</td><td>{E(i.Kind)}</td><td>{E(label.GetValueOrDefault(i.Status, i.Status))}</td><td>{E(i.Reason)}</td></tr>\n");
            sb.Append("</tbody></table>\n");
        }
        return sb.Append("</body></html>\n").ToString();
    }
}
