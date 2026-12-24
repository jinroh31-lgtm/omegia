// DrawingML : géométries, remplissages, couleurs, traits, effets, texte.
using System.Globalization;
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal sealed partial class SlideReader
{
    internal Geometry? ReadGeometry(XElement? spPr)
    {
        var prst = spPr?.Element(A + "prstGeom");
        if (prst != null)
        {
            var g = new Geometry { Preset = (string?)prst.Attribute("prst") ?? "rect" };
            foreach (var gd in prst.Element(A + "avLst")?.Elements(A + "gd") ?? Enumerable.Empty<XElement>())
            {
                var f = ((string?)gd.Attribute("fmla") ?? "").Trim();
                if (f.StartsWith("val ") && long.TryParse(f[4..], NumberStyles.Integer, CultureInfo.InvariantCulture, out var v)) g.Adj[(string?)gd.Attribute("name") ?? "adj"] = v;
            }
            return g;
        }
        var cust = spPr?.Element(A + "custGeom");
        if (cust == null) return null;
        var ext = spPr!.Element(A + "xfrm")?.Element(A + "ext"); double ew = (double?)ext?.Attribute("cx") ?? 0, eh = (double?)ext?.Attribute("cy") ?? 0;
        var paths = cust.Element(A + "pathLst")?.Elements(A + "path").ToList() ?? new(); var f0 = paths.FirstOrDefault();
        // Un seul repère pour tous les tracés, assez fin pour que l'arrondi ne se voie pas.
        double bw = (double?)f0?.Attribute("w") ?? 0, bh = (double?)f0?.Attribute("h") ?? 0; if (bw <= 0) bw = ew; if (bh <= 0) bh = eh;
        static double Fine(double v) => v is > 0 and < 100000 ? 1000 : 1; double fx = Fine(bw), fy = Fine(bh);
        var cg = new CustomGeometry { W = (long)Math.Round(bw * fx), H = (long)Math.Round(bh * fy) }; var parts = new List<PathPart>();
        var get = Guides.Of(cust, ew > 0 ? ew : bw, eh > 0 ? eh : bh);
        foreach (var path in paths)
        {
            double w = (double?)path.Attribute("w") ?? 0, h = (double?)path.Attribute("h") ?? 0, kx = w > 0 && bw > 0 ? cg.W / w : fx, ky = h > 0 && bh > 0 ? cg.H / h : fy;
            var cmds = new List<PathCommand>(); double cx = 0, cy = 0, mx = 0, my = 0;
            double X(XElement pt) => get((string?)pt.Attribute("x")) * kx; double Y(XElement pt) => get((string?)pt.Attribute("y")) * ky;
            void Add(char op, params double[] v) { cmds.Add(new PathCommand(op, v.Select(q => (long)Math.Round(q)).ToArray())); if (v.Length > 1) { cx = v[^2]; cy = v[^1]; } }
            foreach (var c in path.Elements())
            {
                var pts = c.Elements(A + "pt").ToList();
                switch (c.Name.LocalName)
                {
                    case "moveTo" when pts.Count > 0: Add('M', X(pts[0]), Y(pts[0])); mx = cx; my = cy; break;
                    case "lnTo" when pts.Count > 0: Add('L', X(pts[0]), Y(pts[0])); break;
                    case "cubicBezTo" when pts.Count > 2: Add('C', X(pts[0]), Y(pts[0]), X(pts[1]), Y(pts[1]), X(pts[2]), Y(pts[2])); break;
                    case "quadBezTo" when pts.Count > 1:
                        { double qx = X(pts[0]), qy = Y(pts[0]), ex = X(pts[1]), ey = Y(pts[1]); Add('C', cx + 2 * (qx - cx) / 3, cy + 2 * (qy - cy) / 3, ex + 2 * (qx - ex) / 3, ey + 2 * (qy - ey) / 3, ex, ey); break; }
                    case "arcTo":
                        { // arc elliptique (wR, hR, stAng, swAng) → cubiques par quarts ; les angles de la norme sont vus depuis le centre
                          double wr = get((string?)c.Attribute("wR")), hr = get((string?)c.Attribute("hR")), st = get((string?)c.Attribute("stAng")), sw = get((string?)c.Attribute("swAng")); if (sw == 0) break;
                          double T(double ang) { var q = ang * Guides.Rad; var t = Math.Atan2(wr * Math.Sin(q), hr * Math.Cos(q)); return t + 2 * Math.PI * Math.Round((q - t) / (2 * Math.PI)); }
                          double t0 = T(st), t1 = Math.Abs(sw) >= 21599999 ? t0 + Math.Sign(sw) * 2 * Math.PI : T(st + sw); wr *= kx; hr *= ky;
                          double ox = cx - wr * Math.Cos(t0), oy = cy - hr * Math.Sin(t0); int n = Math.Max(1, (int)Math.Ceiling(Math.Abs(t1 - t0) / (Math.PI / 2) - 1e-9)); double d = (t1 - t0) / n, k = 4.0 / 3 * Math.Tan(d / 4);
                          for (int i = 0; i < n; i++)
                          {
                              double a0 = t0 + d * i, a1 = a0 + d, x3 = ox + wr * Math.Cos(a1), y3 = oy + hr * Math.Sin(a1);
                              Add('C', ox + wr * (Math.Cos(a0) - k * Math.Sin(a0)), oy + hr * (Math.Sin(a0) + k * Math.Cos(a0)), x3 + k * wr * Math.Sin(a1), y3 - k * hr * Math.Cos(a1), x3, y3);
                          }
                          break; }
                    case "close": Add('Z'); cx = mx; cy = my; break;
                }
            }
            cg.Paths.Add(cmds);
            var stroke = (string?)path.Attribute("stroke"); parts.Add(new PathPart { Fill = (string?)path.Attribute("fill") is { } fl && fl != "norm" ? fl : null, Stroke = stroke is "0" or "false" ? false : null });
        }
        if (parts.Any(q => q.Fill != null || q.Stroke != null)) cg.Parts = parts;
        if (cust.Element(A + "rect") is { } rc && ew > 0 && eh > 0)
        {
            double S(string k) => get((string?)rc.Attribute(k)); double l = S("l") / ew, t = S("t") / eh, rr = S("r") / ew, b = S("b") / eh;
            if (rr > l && b > t && (Math.Abs(l) + Math.Abs(t) + Math.Abs(1 - rr) + Math.Abs(1 - b)) > 0.001) cg.Rect = new[] { l, t, rr, b }.Select(q => Math.Round(q, 5)).ToArray();
        }
        return new Geometry { Custom = cg };
    }

    internal Fill? ReadFill(XElement? pr)
    {
        if (pr == null) return null;
        foreach (var e in pr.Elements())
        {
            switch (e.Name.LocalName)
            {
                case "noFill": return new NoFill();
                case "solidFill": return new SolidFill { Color = ColorOf(e) ?? "000000FF" };
                case "gradFill":
                    {
                        var g = new GradFill();
                        foreach (var gs in e.Element(A + "gsLst")?.Elements(A + "gs") ?? Enumerable.Empty<XElement>()) g.Stops.Add(new GradStop { Pos = (long?)gs.Attribute("pos") ?? 0, Color = ColorOf(gs) ?? "000000FF" });
                        var lin = e.Element(A + "lin"); var path = e.Element(A + "path");
                        if (lin != null) { g.Kind = "linear"; g.Angle = (long?)lin.Attribute("ang") ?? 0; if ((string?)lin.Attribute("scaled") is "1" or "true") g.Scaled = true; }
                        else if (path != null) { g.Kind = (string?)path.Attribute("path") is "rect" or "shape" ? "rect" : "circle"; var fr = path.Element(A + "fillToRect"); long F(string k) => (long?)fr?.Attribute(k) ?? 0; if (fr != null) g.Focus = new[] { F("l"), F("t"), F("r"), F("b") }; }
                        g.Fixed = Fixed(e);
                        return g;
                    }
                case "pattFill": return new PatternFill { Prst = (string?)e.Attribute("prst") ?? "pct50", Fg = ColorOf(e.Element(A + "fgClr")) ?? "000000FF", Bg = ColorOf(e.Element(A + "bgClr")) ?? "FFFFFFFF" };
                case "blipFill":
                    {
                        var rid = (string?)e.Element(A + "blip")?.Attribute(R + "embed");
                        if (rid != null && _r.Rels(_curPart).TryGetValue(rid, out var rel) && !rel.External && _r.Bytes(rel.Target) is { } b)
                            return new ImageFill { Image = _r.AddAsset(b, Path.GetExtension(rel.Target)), Mode = e.Element(A + "tile") != null ? "tile" : "stretch" };
                        return new NoFill();
                    }
                case "grpFill": return new NoFill();
            }
        }
        return null;
    }

    private string? _ph;
    private T With<T>(string? color, Func<T> f) { var old = _ph; _ph = color; try { return f(); } finally { _ph = old; } }
    private static int Idx(XElement? r) => int.TryParse((string?)r?.Attribute("idx"), out var i) ? i : 0;
    /// <summary>Remplissage du thème désigné par un `fillRef` ou un `bgRef` : numéros 1 à 3, ou à partir de 1001 pour les fonds.</summary>
    internal Fill? StyleFill(XElement? rf)
    {
        var i = Idx(rf); if (i is 0 or 1000) return null; var c = ColorOf(rf); var l = i > 1000 ? _theme.Backgrounds : _theme.Fills; i = i > 1000 ? i - 1000 : i;
        return i <= l.Count && l[i - 1].Name.LocalName is "solidFill" or "gradFill" or "pattFill" ? With(c, () => ReadFill(new XElement("x", l[i - 1]))) : new SolidFill { Color = c ?? "4472C4FF" };
    }
    /// <summary>Style d'effet du thème (effectStyle) désigné par un `effectRef`.</summary>
    private XElement? StyleEffect(XElement? rf) => Idx(rf) is var i && i > 0 && i <= _theme.Effects.Count ? _theme.Effects[i - 1] : null;

    /// <summary>Effets d'un objet : les siens, sinon ceux de son style ; l'éclairage et le relief viennent ensemble.</summary>
    internal VisualEffects? EffectsOf(XElement? spPr, XElement? style)
    {
        var rf = style?.Element(A + "effectRef"); var st = StyleEffect(rf); var c = rf == null ? null : ColorOf(rf);
        var own = spPr?.Element(A + "effectLst"); var v = own != null ? ReadEffects(own) : st == null ? null : With(c, () => ReadEffects(st.Element(A + "effectLst")));
        var src = spPr?.Element(A + "scene3d") != null || spPr?.Element(A + "sp3d") != null ? spPr : st; if (src == null) return v;
        var bev = src.Element(A + "sp3d")?.Element(A + "bevelT"); var cam = src.Element(A + "scene3d")?.Element(A + "camera"); var rot = cam?.Element(A + "rot"); var prst = (string?)cam?.Attribute("prst") ?? "";
        if (bev != null && ((long?)bev.Attribute("w") ?? 76200) > 0) (v ??= new()).Bevel = new Bevel { Prst = (string?)bev.Attribute("prst") ?? "circle", W = (long?)bev.Attribute("w") ?? 76200, H = (long?)bev.Attribute("h") ?? 76200, Material = (string?)src.Element(A + "sp3d")!.Attribute("prstMaterial") };
        long? R(string k) => (long?)rot?.Attribute(k); var turned = R("lat") is > 0 || R("lon") is > 0 || R("rev") is > 0; if (rot == null ? prst.StartsWith("isometric", StringComparison.Ordinal) || prst.StartsWith("perspective", StringComparison.Ordinal) && prst != "perspectiveFront" : turned) (v ??= new()).Scene3d = new Scene3d { Camera = prst, RotX = R("lat"), RotY = R("lon"), RotZ = R("rev"), Fov = (long?)cam!.Attribute("fov") };
        return v;
    }

    /// <summary>Couleur d'un élément contenant srgbClr/schemeClr/sysClr/prstClr (+ lumMod, lumOff, tint, shade, alpha).</summary>
    internal string? ColorOf(XElement? holder, bool last = false)
    {
        if (holder == null) return null;
        var c = (last ? holder.Elements().Reverse() : holder.Elements()).FirstOrDefault(x => x.Name.LocalName is "srgbClr" or "schemeClr" or "sysClr" or "prstClr" or "scrgbClr" or "hslClr");
        if (c == null) return null;
        string hex = c.Name.LocalName switch
        {
            "srgbClr" => ((string?)c.Attribute("val") ?? "000000").ToUpperInvariant() + "FF",
            "schemeClr" => (string?)c.Attribute("val") == "phClr" && _ph != null ? _ph : _theme.Resolve((string?)c.Attribute("val") ?? "tx1"),
            "sysClr" => ((string?)c.Attribute("lastClr") ?? "000000").ToUpperInvariant() + "FF",
            "prstClr" => (string?)c.Attribute("val") switch { "white" => "FFFFFFFF", "black" => "000000FF", "red" => "FF0000FF", "green" => "008000FF", "blue" => "0000FFFF", "yellow" => "FFFF00FF", _ => "808080FF" },
            _ => "000000FF",
        };
        double r = Convert.ToInt32(hex[..2], 16), g = Convert.ToInt32(hex[2..4], 16), b = Convert.ToInt32(hex[4..6], 16), a = hex.Length > 6 ? Convert.ToInt32(hex[6..8], 16) / 255.0 : 1;
        foreach (var m in c.Elements())
        {
            double v = ((long?)m.Attribute("val") ?? 100000) / 100000.0;
            switch (m.Name.LocalName)
            {
                case "alpha": a = v; break; case "alphaMod": a *= v; break; case "alphaOff": a = Math.Clamp(a + v, 0, 1); break;
                case "satMod": case "satOff": case "hueMod": case "hueOff": case "sat": case "lum": case "hue":
                    {
                        RgbToHsl(r, g, b, out var h, out var s, out var l); var deg = ((long?)m.Attribute("val") ?? 0) / 21600000.0;
                        switch (m.Name.LocalName) { case "satMod": s *= v; break; case "satOff": s += v; break; case "sat": s = v; break; case "lum": l = v; break; case "hueMod": h *= v; break; case "hueOff": h += deg; break; case "hue": h = deg; break; }
                        HslToRgb(h - Math.Floor(h), Math.Clamp(s, 0, 1), Math.Clamp(l, 0, 1), out r, out g, out b); break;
                    }
                case "gray": r = g = b = .3 * r + .59 * g + .11 * b; break; case "inv": r = 255 - r; g = 255 - g; b = 255 - b; break;
                case "lumMod": case "lumOff":
                    {
                        RgbToHsl(r, g, b, out var h, out var s, out var l);
                        l = m.Name.LocalName == "lumMod" ? l * v : l + v; l = Math.Clamp(l, 0, 1);
                        HslToRgb(h, s, l, out r, out g, out b); break;
                    }
                case "tint": r = Gam(1 - (1 - Lin(r)) * v); g = Gam(1 - (1 - Lin(g)) * v); b = Gam(1 - (1 - Lin(b)) * v); break;   // calculés en lumière, comme l'hôte
                case "shade": r = Gam(Lin(r) * v); g = Gam(Lin(g) * v); b = Gam(Lin(b) * v); break;
            }
        }
        static string H(double x) => ((int)Math.Round(Math.Clamp(x, 0, 255))).ToString("X2");
        return H(r) + H(g) + H(b) + H(a * 255);
    }
    static double Lin(double x) { x /= 255; return x <= .04045 ? x / 12.92 : Math.Pow((x + .055) / 1.055, 2.4); }
    static double Gam(double x) => 255 * (x <= .0031308 ? x * 12.92 : 1.055 * Math.Pow(Math.Clamp(x, 0, 1), 1 / 2.4) - .055);
    static void RgbToHsl(double r, double g, double b, out double h, out double s, out double l)
    {
        r /= 255; g /= 255; b /= 255; double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
        l = (max + min) / 2; if (max == min) { h = s = 0; return; }
        var d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        h = max == r ? (g - b) / d + (g < b ? 6 : 0) : max == g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
    }
    static void HslToRgb(double h, double s, double l, out double r, out double g, out double b)
    {
        if (s == 0) { r = g = b = l * 255; return; }
        double q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
        double f(double t) { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1.0 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2.0 / 3 ? p + (q - p) * (2.0 / 3 - t) * 6 : p; }
        r = f(h + 1.0 / 3) * 255; g = f(h) * 255; b = f(h - 1.0 / 3) * 255;
    }

    internal Line ReadLine(XElement? ln, XElement? lnRef)
    {
        // Le contour part du style du thème ; la forme n'en écrit que ce qu'elle change.
        var i = Idx(lnRef); var l = i <= 0 ? new Line() : i <= _theme.Lines.Count ? With(ColorOf(lnRef), () => ReadLine(_theme.Lines[i - 1], null)) : new Line { Fill = new SolidFill { Color = ColorOf(lnRef) ?? "000000FF" }, W = 12700 };
        if (ln == null) return l;
        l.W = (long?)ln.Attribute("w") ?? (l.W > 0 ? l.W : 9525);
        l.Fill = ReadFill(ln) ?? (i > 0 ? l.Fill : new NoFill());
        l.Dash = (string?)ln.Element(A + "prstDash")?.Attribute("val") ?? l.Dash;
        l.Cap = (string?)ln.Attribute("cap") ?? l.Cap; l.Cmpd = (string?)ln.Attribute("cmpd") is { } cm && cm != "sng" ? cm : l.Cmpd;
        l.Join = ln.Element(A + "round") == null && ln.Element(A + "bevel") == null && ln.Element(A + "miter") == null ? l.Join : ln.Element(A + "round") != null ? "round" : ln.Element(A + "bevel") != null ? "bevel" : ln.Element(A + "miter") != null ? "miter" : null;
        var he = ln.Element(A + "headEnd"); var te = ln.Element(A + "tailEnd");
        if (he != null && (string?)he.Attribute("type") is { } ht && ht != "none") l.HeadEnd = new LineEnd { Type = ht, W = (string?)he.Attribute("w"), Len = (string?)he.Attribute("len") };
        if (te != null && (string?)te.Attribute("type") is { } tt && tt != "none") l.TailEnd = new LineEnd { Type = tt, W = (string?)te.Attribute("w"), Len = (string?)te.Attribute("len") };
        return l;
    }

    private static long? Pct(XElement e, string k) => (long?)e.Attribute(k) is { } v && v != 100000 ? v : null;
    private static long? Turn(XElement e, string k) => (long?)e.Attribute(k) is { } v && v != 0 ? v : null;
    /// <summary>`rotWithShape` faux : la direction reste celle de la diapositive quand l'objet tourne.</summary>
    private static bool? Fixed(XElement e) => (string?)e.Attribute("rotWithShape") is "0" or "false" ? true : null;
    internal VisualEffects? ReadEffects(XElement? lst)
    {
        if (lst == null) return null;
        var v = new VisualEffects(); bool any = false;
        foreach (var e in lst.Elements())
        {
            switch (e.Name.LocalName)
            {
                case "outerShdw": v.OuterShadow = new Shadow { Color = ColorOf(e) ?? "00000080", Blur = (long?)e.Attribute("blurRad") ?? 0, Dist = (long?)e.Attribute("dist") ?? 0, Dir = (long?)e.Attribute("dir") ?? 0, Sx = Pct(e, "sx"), Sy = Pct(e, "sy"), Kx = Turn(e, "kx"), Ky = Turn(e, "ky"), Algn = (string?)e.Attribute("algn"), Fixed = Fixed(e) }; any = true; break;
                case "innerShdw": v.InnerShadow = new Shadow { Color = ColorOf(e) ?? "00000080", Blur = (long?)e.Attribute("blurRad") ?? 0, Dist = (long?)e.Attribute("dist") ?? 0, Dir = (long?)e.Attribute("dir") ?? 0 }; any = true; break;
                case "glow": v.Glow = new Glow { Color = ColorOf(e) ?? "FFFF00FF", Rad = (long?)e.Attribute("rad") ?? 0 }; any = true; break;
                case "softEdge": v.SoftEdge = new SoftEdge { Rad = (long?)e.Attribute("rad") ?? 0 }; any = true; break;
                case "reflection": v.Reflection = new Reflection { StA = (long?)e.Attribute("stA") ?? 100000, EndA = (long?)e.Attribute("endA") ?? 0, Dist = (long?)e.Attribute("dist") ?? 0, EndPos = (long?)e.Attribute("endPos") ?? 100000, StPos = (long?)e.Attribute("stPos"), Blur = (long?)e.Attribute("blurRad"), Sy = (long?)e.Attribute("sy"), Fixed = Fixed(e) }; any = true; break;
            }
        }
        return any ? v : null;
    }

    // ---------- Texte ----------
    /// <summary>
    /// Propriétés héritées d'un niveau de paragraphe, de la plus proche à la plus lointaine : forme → disposition → masque →
    /// styles de texte du masque (titre, corps, autre) → valeurs par défaut de la présentation (F-004).
    /// </summary>
    sealed class TextInheritance { public List<XElement> Bodies = new(); public List<XElement> Lists = new(); public string? StyleColor; public string? StyleFont; public bool IsTitle; public bool? Bold; public bool? Italic; }

    TextInheritance InheritanceOf(XElement tx, XElement? shape)
    {
        var h = new TextInheritance();
        void AddBody(XElement? b) { if (b?.Element(A + "bodyPr") is { } bp) h.Bodies.Add(bp); if (b?.Element(A + "lstStyle") is { } l) h.Lists.Add(l); }
        AddBody(tx);
        var ph = shape?.Descendants(P + "ph").FirstOrDefault(); var type = (string?)ph?.Attribute("type");
        if (ph != null)
            foreach (var m in InheritedShapes(ph)) { AddBody(m.Element(P + "txBody")); type ??= (string?)m.Descendants(P + "ph").First().Attribute("type"); }
        h.IsTitle = type is "title" or "ctrTitle";
        var fr = shape?.Element(P + "style")?.Element(A + "fontRef");
        if (fr != null) { h.StyleColor = ColorOf(fr); h.StyleFont = (string?)fr.Attribute("idx") switch { "major" => _theme.Major, "minor" => _theme.Minor, _ => null }; }
        var group = ph == null || type is "dt" or "ftr" or "sldNum" ? "otherStyle" : h.IsTitle ? "titleStyle" : "bodyStyle";
        if (ph != null && _txStyles?.Element(P + group) is { } ts) h.Lists.Add(ts);
        if (_r.DefaultTextStyle is { } d) h.Lists.Add(d);
        return h;
    }

    internal TextBody ReadText(XElement tx, XElement? shape, XElement? cell = null)
    {
        var b = new TextBody(); var h = InheritanceOf(tx, shape); if (cell != null) CellText(h, cell);
        string? Bp(string n) => h.Bodies.Select(x => (string?)x.Attribute(n)).FirstOrDefault(v => v != null);
        long Bl(string n, long d) => long.TryParse(Bp(n), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : d;
        b.BodyPr.Insets = new[] { Bl("lIns", 91440), Bl("tIns", 45720), Bl("rIns", 91440), Bl("bIns", 45720) };
        b.BodyPr.Anchor = Bp("anchor") ?? "t"; b.BodyPr.Wrap = Bp("wrap") != "none";
        b.BodyPr.Vert = Bp("vert") is { } vt && vt != "horz" ? vt : null;
        var wp = h.Bodies.Select(x => x.Element(A + "prstTxWarp")).FirstOrDefault(x => x != null);
        if ((string?)wp?.Attribute("prst") is { } wk && wk != "textNoShape")
        {
            b.BodyPr.Warp = new Warp { Prst = wk };
            foreach (var gd in wp!.Descendants(A + "gd")) if ((string?)gd.Attribute("name") is { } gn && ((string?)gd.Attribute("fmla") ?? "").Split(' ') is ["val", var gv] && long.TryParse(gv, NumberStyles.Integer, CultureInfo.InvariantCulture, out var gl)) b.BodyPr.Warp.Adj[gn] = gl;
        }
        if (Bl("numCol", 1) is var nc && nc > 1) { b.BodyPr.Columns = nc; if (Bl("spcCol", 0) is > 0 and var sc) b.BodyPr.ColumnGap = sc; }
        if (Bp("anchorCtr") is "1" or "true") b.BodyPr.AnchorCtr = true;
        if (Bp("upright") is "1" or "true") b.BodyPr.Upright = true;
        if (Bl("rot", 0) is not 0 and var ro) b.BodyPr.Rot = ro;
        // L'ajustement calculé (fontScale) n'est jamais hérité : il dépend du texte de la forme elle-même.
        var na = tx.Element(A + "bodyPr")?.Element(A + "normAutofit"); if (na != null) b.BodyPr.Autofit = new Autofit { FontScale = (long?)na.Attribute("fontScale") ?? 100000, LnSpcReduction = (long?)na.Attribute("lnSpcReduction") ?? 0 };
        foreach (var p in tx.Elements(A + "p"))
        {
            var para = new Paragraph(); var pPr = p.Element(A + "pPr");
            para.Level = (long?)pPr?.Attribute("lvl") ?? 0;
            var lvl = A + $"lvl{Math.Clamp(para.Level, 0, 8) + 1}pPr";
            var props = new List<XElement>(); if (pPr != null) props.Add(pPr);
            props.AddRange(h.Lists.Select(l => l.Element(lvl) ?? l.Element(A + "defPPr")).Where(x => x != null)!);
            string? At(string n) => props.Select(x => (string?)x.Attribute(n)).FirstOrDefault(v => v != null);
            long Al(string n) => long.TryParse(At(n), NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : 0;
            XElement? El(string n) => props.Select(x => x.Element(A + n)).FirstOrDefault(v => v != null);
            para.Align = At("algn") ?? "l"; para.MarL = Al("marL"); para.Indent = Al("indent");
            var runs = props.Select(x => x.Element(A + "defRPr")).Where(x => x != null).Select(x => x!).ToList();
            var ls = El("lnSpc"); if (ls != null) para.LnSpc = ls.Element(A + "spcPct") is { } sp ? new Spacing { Pct = (long?)sp.Attribute("val") } : new Spacing { Pts = (long?)ls.Element(A + "spcPts")?.Attribute("val") };
            foreach (var r in p.Elements())
            {
                if (r.Name.LocalName is "r" or "fld") para.Runs.Add(ReadRun(r.Element(A + "rPr"), runs, (string?)r.Element(A + "t") ?? "", h));
                else if (r.Name.LocalName == "br") para.Runs.Add(ReadRun(r.Element(A + "rPr"), runs, "\n", h));
                else if (r.Name.LocalName is not ("pPr" or "endParaRPr")) Diag("info", "text-element", $"Élément de texte « {r.Name.LocalName} » ignoré (équations en ligne : L1 partiel)", null, null);
            }
            // Espacement en pourcentage : rapporté à la plus grande taille du paragraphe (centièmes de point).
            var size = para.Runs.Count > 0 ? para.Runs.Max(r => r.Size) : 1800;
            long Spc(string n) => El(n) is not { } e ? 0 : e.Element(A + "spcPts") is { } pt ? (long?)pt.Attribute("val") ?? 0 : (long)Math.Round(((long?)e.Element(A + "spcPct")?.Attribute("val") ?? 0) / 100000.0 * size * 1.2);
            para.SpcBef = Spc("spcBef"); para.SpcAft = Spc("spcAft");
            var bu = props.Select(x => x.Elements().FirstOrDefault(e => e.Name.LocalName is "buNone" or "buChar" or "buAutoNum" or "buBlip")).FirstOrDefault(v => v != null);
            if (para.Runs.Count > 0 && bu != null)
                para.Bullet = bu.Name.LocalName switch
                {
                    "buChar" => new Bullet { Kind = "char", Char = (string?)bu.Attribute("char") ?? "•", Color = ColorOf(El("buClr")) },
                    "buAutoNum" => new Bullet { Kind = "autoNum", Scheme = (string?)bu.Attribute("type") ?? "arabicPeriod", StartAt = (long?)bu.Attribute("startAt"), Color = ColorOf(El("buClr")) },
                    "buBlip" => new Bullet { Kind = "char", Char = "•" },
                    _ => new Bullet { Kind = "none" },
                };
            if (para.Bullet is { Kind: not "none" } bl)
            {
                if ((string?)El("buFont")?.Attribute("typeface") is { } bf) bl.Font = new FontRef { Latin = ResolveFont(bf) };
                bl.SizePct = (long?)El("buSzPct")?.Attribute("val"); bl.SizePts = (long?)El("buSzPts")?.Attribute("val");
            }
            b.Paragraphs.Add(para);
        }
        return b;
    }
    Run ReadRun(XElement? own, List<XElement> inherited, string text, TextInheritance h)
    {
        // Ordre : propriétés du passage → niveaux hérités explicites → style de la forme (fontRef) → défaut.
        var props = new List<XElement>(); if (own != null) props.Add(own); props.AddRange(inherited);
        string? At(string n) => props.Select(x => (string?)x.Attribute(n)).FirstOrDefault(v => v != null);
        bool On(string n) => At(n) is "1" or "true";
        var r = new Run { Text = text, Size = long.TryParse(At("sz"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var sz) ? sz : (h.IsTitle ? 4400 : 1800) };
        // Le style de la forme l'emporte sur les valeurs par défaut de la présentation, mais pas sur une propriété explicite du passage.
        var ownFace = (string?)own?.Element(A + "latin")?.Attribute("typeface");
        var face = ownFace ?? (h.StyleFont == null ? props.Select(x => (string?)x.Element(A + "latin")?.Attribute("typeface")).FirstOrDefault(v => v != null) : null);
        r.Font = new FontRef { Latin = face != null ? ResolveFont(face) : h.StyleFont ?? (h.IsTitle ? _theme.Major : _theme.Minor) };
        if (At("b") == null ? h.Bold == true : On("b")) r.B = true;
        if (At("i") == null ? h.Italic == true : On("i")) r.I = true;
        if (At("u") is { } u && u != "none") r.U = u;
        if (At("strike") is { } st && st != "noStrike") r.Strike = st;
        if (long.TryParse(At("baseline"), out var bl) && bl != 0) r.Baseline = bl;
        if (long.TryParse(At("spc"), out var spc) && spc != 0) r.Spc = spc;
        if (At("cap") is { } cap && cap != "none") r.Cap = cap;
        if ((string?)own?.Attribute("lang") is { } lang) r.Lang = lang;
        var link = own?.Element(A + "hlinkClick");
        r.Fill = ReadFill(own) ?? (link != null ? new SolidFill { Color = _theme.Resolve("hlink") } : null)
              ?? (h.StyleColor != null ? new SolidFill { Color = h.StyleColor } : null)
              ?? inherited.Select(x => ReadFill(x)).FirstOrDefault(f => f != null) ?? new SolidFill { Color = _theme.Resolve("tx1") };
        if (link != null && r.U == null) r.U = "sng";
        r.Highlight = ColorOf(own?.Element(A + "highlight")); r.UColor = ColorOf(own?.Element(A + "uFill")?.Element(A + "solidFill"));
        var ln = own?.Element(A + "ln"); if (ln != null && ln.Element(A + "noFill") == null) r.Outline = ReadLine(ln, null);
        r.Effects = ReadEffects(own?.Element(A + "effectLst"));
        if (link != null) r.Link = ReadAction(link);
        return r;
    }
    string ResolveFont(string tf) => tf switch { "+mj-lt" => _theme.Major, "+mn-lt" => _theme.Minor, _ => tf };
}
