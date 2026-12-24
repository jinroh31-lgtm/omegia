// Tableaux (F-006) : le style de tableau est appliqué ici, cellule par cellule ; le rendu ne voit que le résultat.
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal static class TableReader
{
    static string B(string n, int w = 12700) => $"<a:{n}><a:ln w='{w}'><a:solidFill><a:schemeClr val='lt1'/></a:solidFill></a:ln></a:{n}>";
    static string F(int tint) => $"<a:fill><a:solidFill><a:schemeClr val='accent1'>{(tint > 0 ? $"<a:tint val='{tint}'/>" : "")}</a:schemeClr></a:solidFill></a:fill>";
    static string Part(string n, string borders, int tint, bool head) => $"<a:{n}>{(head ? "<a:tcTxStyle b='on'><a:fontRef idx='minor'/><a:schemeClr val='lt1'/></a:tcTxStyle>" : "")}<a:tcStyle><a:tcBdr>{borders}</a:tcBdr>{F(tint)}</a:tcStyle></a:{n}>";
    /// <summary>Style posé par défaut par l'hôte, quand le fichier ne le décrit pas.</summary>
    internal static readonly string DefaultStyle = $"<a:tblStyle xmlns:a='{A}'><a:wholeTbl><a:tcTxStyle><a:fontRef idx='minor'/><a:schemeClr val='dk1'/></a:tcTxStyle><a:tcStyle><a:tcBdr>{B("left")}{B("right")}{B("top")}{B("bottom")}{B("insideH")}{B("insideV")}</a:tcBdr>{F(20000)}</a:tcStyle></a:wholeTbl>{Part("band1H", "", 40000, false)}{Part("band1V", "", 40000, false)}{Part("lastCol", "", 0, true)}{Part("firstCol", "", 0, true)}{Part("lastRow", B("top", 38100), 0, true)}{Part("firstRow", B("bottom", 38100), 0, true)}</a:tblStyle>";
}

internal sealed partial class SlideReader
{
    static bool Yes(XElement? e, string k) => (string?)e?.Attribute(k) is "1" or "true";

    /// <summary>Texte d'une cellule : style de tableau (par ordre de priorité), puis marges et ancrage de la cellule.</summary>
    void CellText(TextInheritance h, XElement cell)
    {
        foreach (var t in cell.Elements(A + "tcTxStyle"))
        {
            h.Bold ??= (string?)t.Attribute("b") switch { "on" => true, "off" => false, _ => null }; h.Italic ??= (string?)t.Attribute("i") switch { "on" => true, "off" => false, _ => null };
            h.StyleColor ??= ColorOf(t); if (h.StyleFont == null && (string?)t.Element(A + "fontRef")?.Attribute("idx") is { } f) h.StyleFont = f == "major" ? _theme.Major : _theme.Minor;
        }
        if (cell.Element(A + "bodyPr") is { } bp) h.Bodies.Insert(0, bp);
    }

    SceneNode ReadTable(XElement e, XElement? nv, XElement tbl)
    {
        var n = new TableNode(); Base(n, e, nv, null);
        var pr = tbl.Element(A + "tblPr"); n.FirstRowHeader = Yes(pr, "firstRow"); if (Yes(pr, "firstCol")) n.FirstColHeader = true;
        n.Cols = tbl.Element(A + "tblGrid")?.Elements(A + "gridCol").Select(c => (long?)c.Attribute("w") ?? 0).ToList() ?? new();
        var id = (string?)pr?.Element(A + "tableStyleId"); var style = pr?.Element(A + "tableStyle") ?? (id == null ? null : _r.TableStyle(id.Trim()));
        if (id != null && style == null) n.Fidelity = FidelityStatus.Of("approx", "Style de tableau absent du fichier : seuls les fonds et bordures posés à la main sont repris");
        var bg = style?.Element(A + "tblBg"); n.Fill = ReadFill(pr) ?? ReadFill(bg?.Element(A + "fill")) ?? StyleFill(bg?.Element(A + "fillRef")); if (n.Fill is NoFill) n.Fill = null;
        n.Effects ??= ReadEffects(pr?.Element(A + "effectLst") ?? bg?.Element(A + "effect")?.Element(A + "effectLst")) ?? ReadEffects(StyleEffect(bg?.Element(A + "effectRef")));
        var trs = tbl.Elements(A + "tr").ToList(); int R = trs.Count, C = n.Cols.Count;
        bool fr = Yes(pr, "firstRow"), lr = Yes(pr, "lastRow"), fc = Yes(pr, "firstCol"), lc = Yes(pr, "lastCol"), bh = Yes(pr, "bandRow"), bv = Yes(pr, "bandCol");
        // Parties du style qui couvrent une cellule, de la plus forte à la plus faible, avec leur étendue (lignes et colonnes).
        List<(XElement E, int R0, int R1, int C0, int C1, int Rank)> PartsOf(int r, int c)
        {
            var l = new List<(XElement, int, int, int, int, int)>(); if (style == null) return l;
            void Add(string k, int r0, int r1, int c0, int c1) { if (style.Element(A + k) is { } x) l.Add((x, r0, r1, c0, c1, k.EndsWith("Cell") ? 0 : k.EndsWith("Row") ? 1 : k.EndsWith("Col") ? 2 : k.EndsWith('V') ? 3 : k.EndsWith('H') ? 4 : 5)); }
            bool top = fr && r == 0, end = lr && r == R - 1, left = fc && c == 0, right = lc && c == C - 1;
            if (top && left) Add("nwCell", r, r, c, c); if (top && right) Add("neCell", r, r, c, c); if (end && left) Add("swCell", r, r, c, c); if (end && right) Add("seCell", r, r, c, c);
            if (top) Add("firstRow", 0, 0, 0, C - 1); if (end) Add("lastRow", r, r, 0, C - 1); if (left) Add("firstCol", 0, R - 1, 0, 0); if (right) Add("lastCol", 0, R - 1, c, c);
            int br = r - (fr ? 1 : 0), bc = c - (fc ? 1 : 0);
            if (bv && !left && !right) Add(bc % 2 == 0 ? "band1V" : "band2V", 0, R - 1, c, c); if (bh && !top && !end) Add(br % 2 == 0 ? "band1H" : "band2H", r, r, 0, C - 1);
            Add("wholeTbl", 0, R - 1, 0, C - 1); return l;
        }
        // Bordure d'un côté : la première partie du style qui en parle ; un côté intérieur suit insideH ou insideV.
        (Line? L, int Rank) Edge(int r, int c, char side)
        {
            foreach (var (x, r0, r1, c0, c1, i) in PartsOf(r, c))
            {
                var k = side switch { 'T' => r == r0 ? "top" : "insideH", 'B' => r == r1 ? "bottom" : "insideH", 'L' => c == c0 ? "left" : "insideV", _ => c == c1 ? "right" : "insideV" };
                if (x.Element(A + "tcStyle")?.Element(A + "tcBdr")?.Element(A + k) is not { } b) continue;
                if (b.Element(A + "ln") is { } ln) return (ReadLine(ln, null), i); if (b.Element(A + "lnRef") is { } rf) return (ReadLine(null, rf), i);
            }
            return (null, 99);
        }
        int ri = -1;
        foreach (var tr in trs)
        {
            ri++; var row = new TableRow { H = (long?)tr.Attribute("h") ?? 0 }; var ci = -1; var tcs = tr.Elements(A + "tc").ToList();
            foreach (var tc in tcs)
            {
                ci++; var tcPr = tc.Element(A + "tcPr"); var parts = PartsOf(ri, ci); int cs = (int)Math.Max(1, (long?)tc.Attribute("gridSpan") ?? 1), rs = (int)Math.Max(1, (long?)tc.Attribute("rowSpan") ?? 1), rEnd = Math.Min(R - 1, ri + rs - 1), cEnd = Math.Min(C - 1, ci + cs - 1);
                var cell = new TableCell { Fill = ReadFill(tcPr) ?? parts.Select(p => p.E.Element(A + "tcStyle")).Select(t => ReadFill(t?.Element(A + "fill")) ?? StyleFill(t?.Element(A + "fillRef"))).FirstOrDefault(f => f != null) ?? new NoFill() };
                if (cs > 1) cell.GridSpan = cs; if (rs > 1) cell.RowSpan = rs; if (Yes(tc, "hMerge")) cell.HMerge = true; if (Yes(tc, "vMerge")) cell.VMerge = true;
                if (tc.Element(A + "txBody") is { } tx)
                {
                    var st = new XElement("cell", parts.Select(p => p.E.Element(A + "tcTxStyle")).Where(x => x != null)); var bp = new XElement(A + "bodyPr");
                    foreach (var (k, to) in new[] { ("marL", "lIns"), ("marR", "rIns"), ("marT", "tIns"), ("marB", "bIns"), ("anchor", "anchor"), ("vert", "vert"), ("anchorCtr", "anchorCtr") }) if ((string?)tcPr?.Attribute(k) is { } v) bp.SetAttributeValue(to, v);
                    st.Add(bp); cell.Text = ReadText(tx, null, st);
                }
                // Une bordure posée à la main, d'un côté ou de l'autre du trait, l'emporte sur le style ; sinon, la partie du style la plus forte.
                Line? Side(char side, string own, int nr, int nc, string other)
                {
                    if (tcPr?.Element(A + own) is { } mine) return ReadLine(mine, null);
                    var inside = nr >= 0 && nr < R && nc >= 0 && nc < C; if (inside && trs[nr].Elements(A + "tc").ElementAtOrDefault(nc)?.Element(A + "tcPr")?.Element(A + other) is { } its) return ReadLine(its, null);
                    var a = Edge(side == 'B' ? rEnd : ri, side == 'R' ? cEnd : ci, side); if (!inside) return a.L; var b = Edge(nr, nc, side switch { 'L' => 'R', 'R' => 'L', 'T' => 'B', _ => 'T' }); return b.Rank < a.Rank ? b.L : a.L;
                }
                static Line? Seen(Line? l) => l == null || l.Fill is NoFill || l.W <= 0 ? null : l;
                var bd = new CellBorders { L = Seen(Side('L', "lnL", ri, ci - 1, "lnR")), R = Seen(Side('R', "lnR", ri, cEnd + 1, "lnL")), T = Seen(Side('T', "lnT", ri - 1, ci, "lnB")), B = Seen(Side('B', "lnB", rEnd + 1, ci, "lnT")), Down = Seen(tcPr?.Element(A + "lnTlToBr") is { } dn ? ReadLine(dn, null) : null), Up = Seen(tcPr?.Element(A + "lnBlToTr") is { } up ? ReadLine(up, null) : null) };
                if ((bd.L ?? bd.R ?? bd.T ?? bd.B ?? bd.Down ?? bd.Up) != null) cell.Borders = bd;
                row.Cells.Add(cell);
            }
            n.Rows.Add(row);
        }
        return n;
    }
}
