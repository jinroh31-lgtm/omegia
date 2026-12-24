// Lignes de texte de l'hôte (I-10), ramenées dans le repère de la forme.
using Loriot.Model;

namespace Loriot.Convert;

public static class HostLines
{
    /// <summary>Objet de la diapositive qui porte cet élément : « …/o4#s0 » (série d'un graphique) et « …/o4d2 » (nœud d'un diagramme) → « …/o4 ».</summary>
    public static string Frame(string id) => System.Text.RegularExpressions.Regex.Replace(id, @"(/o\d+)(d\d+|#.*)$", "$1");
    public static SceneNode? Find(IEnumerable<SceneNode> l, string id) { foreach (var n in l) { if (n.Id == id) return n; if (n.Kids is { } k && Find(k, id) is { } x) return x; } return null; }

    /// <summary>
    /// L'hôte donne la boîte de chaque ligne telle qu'à l'écran : pour une forme pivotée, c'est le rectangle droit qui entoure la ligne penchée.
    /// On retrouve la ligne d'origine en tournant autour du centre de la forme ; un retournement vertical met le texte tête en bas.
    /// </summary>
    public static bool Apply(ShapeNode sn, OmTextFrame tf)
    {
        if (sn.Text == null || tf.Lines.Count == 0) return false; var turn = ((tf.Rotation + (tf.FlipV ? 180 : 0) + (sn.Text.BodyPr.Rot ?? 0) / 60000.0) % 360 + 360) % 360;
        if (turn > 0.01 && sn.Text.BodyPr.Upright == true) return false;   // texte resté droit : mis en page par le navigateur
        double a = -turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), ac = Math.Abs(c), si = Math.Abs(s), k = c * c - s * s, cx = tf.ShapeLeft + tf.ShapeWidth / 2, cy = tf.ShapeTop + tf.ShapeHeight / 2, size = sn.Text.Paragraphs.SelectMany(p => p.Runs).Select(r => r.Size).DefaultIfEmpty(1800).Max() / 100.0;
        static long E(double pt) => (long)Math.Round(pt * 12700);
        sn.Text.Layout = new TextLayout { Source = "host", Lines = tf.Lines.Select(l =>
        {
            double x = l.Left - tf.ShapeLeft, y = l.Top - tf.ShapeTop, w = l.Width, h = l.Height;
            if (turn > 0.01)
            {
                double dx = l.Left + w / 2 - cx, dy = l.Top + h / 2 - cy, W = w, H = h; if (Math.Abs(k) > 0.15) { w = (W * ac - H * si) / k; h = (H * ac - W * si) / k; } else { h = 1.2 * size; w = Math.Max(1, (W - h * si) / ac); }
                x = dx * c - dy * s - w / 2 + tf.ShapeWidth / 2; y = dx * s + dy * c - h / 2 + tf.ShapeHeight / 2;
            }
            return new TextLine { Paragraph = l.Paragraph, Start = l.Start, Length = l.Length, Box = new Box { X = E(x), Y = E(y), Cx = E(w), Cy = E(h) }, Baseline = (long)Math.Round(h * 0.8 * 12700) };
        }).ToList() };
        return true;
    }
}
