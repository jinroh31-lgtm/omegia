// Diagrammes SmartArt (F-007) : l'hôte garde dans le fichier le dessin de chaque diagramme, forme par forme.
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal sealed partial class SlideReader
{
    static readonly XNamespace Dsp = "http://schemas.microsoft.com/office/drawing/2008/diagram";

    SceneNode? ReadDiagram(XElement e, XElement? nv, XElement gd)
    {
        var rels = _r.Rels(_curPart); var dm = (string?)gd.Element(Dgm + "relIds")?.Attribute(R + "dm");
        if (dm == null || !rels.TryGetValue(dm, out var dr)) return null;
        var data = _r.Xml(dr.Target)?.Root; var own = (string?)data?.Descendants().FirstOrDefault(x => x.Name.LocalName == "dataModelExt")?.Attribute("relId");
        if (own == null || !rels.TryGetValue(own, out var rel) || rel.External || _r.Xml(rel.Target)?.Root?.Element(Dsp + "spTree") is not { } tree) return null;
        var n = new DiagramNode(); Base(n, e, nv, null); if (_r.Bytes(rel.Target) is { } raw) _fpParts.Add(raw);
        var id = (string?)nv?.Element(P + "cNvPr")?.Attribute("id") ?? "0"; var prev = _curPart; _curPart = rel.Target;
        try
        {
            int i = 0;
            foreach (var x in tree.Elements(Dsp + "sp"))
            {
                // Même écriture que les formes de la diapositive, à l'espace de noms près.
                var c = new XElement(x); foreach (var y in c.DescendantsAndSelf()) if (y.Name.Namespace == Dsp) y.Name = P + y.Name.LocalName;
                c.Element(P + "nvSpPr")?.Element(P + "cNvPr")?.SetAttributeValue("id", $"{id}d{++i}");
                var s = (ShapeNode)ReadShape(c); s.Part = (string?)x.Attribute("modelId");
                if (c.Element(P + "txXfrm") is { } tx && s.Text != null)
                {
                    var t = ReadXfrm(tx); double a = -s.Xfrm.Rot / 60000.0 * Math.PI / 180, dx = t.X + t.Cx / 2.0 - s.Xfrm.X - s.Xfrm.Cx / 2.0, dy = t.Y + t.Cy / 2.0 - s.Xfrm.Y - s.Xfrm.Cy / 2.0;
                    s.TextBox = new Box { X = (long)(s.Xfrm.Cx / 2.0 + dx * Math.Cos(a) - dy * Math.Sin(a) - t.Cx / 2.0), Y = (long)(s.Xfrm.Cy / 2.0 + dx * Math.Sin(a) + dy * Math.Cos(a) - t.Cy / 2.0), Cx = t.Cx, Cy = t.Cy };
                    var turn = (t.Rot % 21600000 + 21600000) % 21600000;   // s'ajoute à la rotation de la forme
                    if (turn != 0) s.Text.BodyPr.Rot = (s.Text.BodyPr.Rot ?? 0) + turn;
                }
                s.Xfrm.X += n.Xfrm.X; s.Xfrm.Y += n.Xfrm.Y; if (s.Text != null && PlainText(s.Text).Length == 0) s.Text = null;
                s.Fidelity = FidelityStatus.Exact; n.Children.Add(s);
            }
        }
        finally { _curPart = prev; }
        if (n.Children.Count == 0) return null;
        n.Fidelity = FidelityStatus.Of("approx", "Diagramme : coupures de lignes calculées par le navigateur"); return n;
    }
}
