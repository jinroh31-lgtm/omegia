// Lecture d'une diapositive : scène (formes, images, groupes, tableaux, médias, objets), texte, fond, transition.
using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using System.Xml.Linq;
using Loriot.Model;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal sealed partial class SlideReader
{
    readonly OoxmlReader _r; readonly string _part; readonly string _key; readonly int _index; readonly ThemeInfo _theme;
    readonly long _cx, _cy; readonly Dictionary<string, OoxmlReader.Rel> _presRels; readonly Dictionary<string, string> _keyByRid;
    string _curPart = ""; string _origin = "slide"; string _prefix = "";
    readonly List<byte[]> _fpParts = new();
    List<XElement> _layoutPh = new(), _masterPh = new(); XElement? _txStyles;

    public SlideReader(OoxmlReader r, string part, string key, int index, ThemeInfo theme, long cx, long cy, Dictionary<string, OoxmlReader.Rel> presRels, Dictionary<string, string> keyByRid)
    { _r = r; _part = part; _key = key; _index = index; _theme = theme; _cx = cx; _cy = cy; _presRels = presRels; _keyByRid = keyByRid; }

    public SlideModel Read()
    {
        var doc = _r.Xml(_part)!; var sld = doc.Root!;
        _fpParts.Add(_r.Bytes(_part)!);
        var s = new SlideModel { Key = _key, Index = _index, Hidden = (string?)sld.Attribute("show") == "0" };
        var rels = _r.Rels(_part);
        var layoutPart = rels.Values.FirstOrDefault(x => x.Type.EndsWith("/slideLayout"))?.Target;
        string? masterPart = layoutPart != null ? _r.Rels(layoutPart).Values.FirstOrDefault(x => x.Type.EndsWith("/slideMaster"))?.Target : null;
        XElement? layout = layoutPart != null ? _r.Xml(layoutPart)?.Root : null, master = masterPart != null ? _r.Xml(masterPart)?.Root : null;
        if (layoutPart != null) _fpParts.Add(_r.Bytes(layoutPart)!);
        if (masterPart != null) _fpParts.Add(_r.Bytes(masterPart)!);
        _layoutPh = layout?.Descendants(P + "sp").Where(x => x.Descendants(P + "ph").Any()).ToList() ?? new();
        _masterPh = master?.Descendants(P + "sp").Where(x => x.Descendants(P + "ph").Any()).ToList() ?? new();

        _txStyles = master?.Element(P + "txStyles");

        // fond : diapositive → disposition → masque
        s.Background = ReadBg(sld, _part) ?? (layout != null ? ReadBg(layout, layoutPart!) : null) ?? (master != null ? ReadBg(master, masterPart!) : null) ?? new SolidFill { Color = "FFFFFFFF" };
        // calques hérités (formes non réservées) du masque puis de la disposition, si affichés
        bool showMaster = (string?)sld.Element(P + "cSld")?.Parent?.Attribute("showMasterSp") != "0" && (string?)layout?.Attribute("showMasterSp") != "0";
        if (master != null && showMaster) { _curPart = masterPart!; _origin = "master"; _prefix = "m0"; s.Layers.AddRange(ReadTree(master.Element(P + "cSld")?.Element(P + "spTree"), inheritedOnly: true)); }
        if (layout != null && (string?)sld.Attribute("showMasterSp") != "0") { _curPart = layoutPart!; _origin = "layout"; _prefix = "l0"; s.Layers.AddRange(ReadTree(layout.Element(P + "cSld")?.Element(P + "spTree"), inheritedOnly: true)); }
        _curPart = _part; _origin = "slide"; _prefix = _key;
        s.Layers.AddRange(ReadTree(sld.Element(P + "cSld")?.Element(P + "spTree"), inheritedOnly: false));
        s.ReadingOrder = s.Layers.Where(n => n.Origin == "slide").Select(n => n.Id).Concat(s.Layers.Where(n => n.Origin != "slide").Select(n => n.Id)).ToList();
        s.Title = TitleOf(s);
        // transition (sur la diapositive d'arrivée ; héritage disposition/masque)
        s.Transition = TransitionReader.Read(this, sld, _key, _part) ?? (layout != null ? TransitionReader.Read(this, layout, _key, layoutPart!, "layout") : null) ?? (master != null ? TransitionReader.Read(this, master, _key, masterPart!, "master") : null);
        // chronologie
        var timing = sld.Element(P + "timing");
        if (timing != null)
        {
            s.Timing = new TimingReader(this, _key).Read(timing);
            // un effet posé sur un nœud de diagramme vise la forme de ce nœud
            foreach (var fx in s.Timing.Main.SelectMany(x => x.Effects).Concat(s.Timing.Interactive.SelectMany(x => x.Effects)))
                if (fx.Target.Node.IndexOf('#') is > 0 and var h && s.Layers.OfType<DiagramNode>().FirstOrDefault(d => d.Id == fx.Target.Node[..h]) is { } dg) fx.Target.Node = dg.Children.OfType<ShapeNode>().FirstOrDefault(c => string.Equals(c.Part, fx.Target.Node[(h + 1)..], StringComparison.OrdinalIgnoreCase))?.Id ?? dg.Id;
            var narr = timing.Descendants(P + "audio").Where(a => (string?)a.Attribute("isNarration") is "1" or "true").SelectMany(a => a.Descendants(P + "spTgt")).Select(x => Id((string?)x.Attribute("spid") ?? "0")).ToHashSet(StringComparer.Ordinal);
            if (narr.Count > 0) MarkNarration(s.Layers, narr);
            if (sld.Descendants(P14 + "showEvtLst").FirstOrDefault() is { } ev)
            {
                var trig = s.Timing.Interactive.Select(i => i.Trigger?.Shape).ToHashSet();
                var l = ev.Elements(P14 + "triggerEvt").Where(x => (string?)x.Attribute("type") is "onClick" or "onNext" && !trig.Contains(Id((string?)x.Attribute("objId") ?? "0"))).Select(x => Ms(x.Attribute("time"))).Where(x => x >= 0).Order().ToList();
                if (l.Count > 0) s.Timing.Recorded = l;
            }
        }
        ReadNotes(s, rels);
        // extensions et éléments inconnus au niveau de la diapositive
        foreach (var e in sld.Elements())
            if (!new[] { "cSld", "clrMapOvr", "transition", "timing", "extLst", "AlternateContent" }.Contains(e.Name.LocalName))
                Diag("warning", "unknown-element", $"Élément inconnu « {e.Name.LocalName} » ignoré (conservé)", null, $"/p:sld/{e.Name.LocalName}");
        s.Fingerprint = OoxmlReader.Sha(_fpParts.Append(Encoding.UTF8.GetBytes("converter:" + "0.1.0")).ToArray());
        return s;
    }

    internal void Diag(string level, string code, string msg, string? obj = null, string? xmlPath = null) => _r.Diag(level, code, msg, _key, obj, xmlPath);
    /// <summary>Commentaires de la diapositive (script de narration, recherche) : texte seul, dans l'ordre des paragraphes.</summary>
    void ReadNotes(SlideModel s, Dictionary<string, OoxmlReader.Rel> rels)
    {
        if (rels.Values.FirstOrDefault(x => x.Type.EndsWith("/notesSlide"))?.Target is not { } part || _r.Xml(part)?.Root is not { } root) return;
        var body = root.Descendants(P + "sp").FirstOrDefault(x => (string?)x.Element(P + "nvSpPr")?.Element(P + "nvPr")?.Element(P + "ph")?.Attribute("type") == "body")?.Element(P + "txBody"); if (body == null) return;
        XNamespace a = "http://schemas.openxmlformats.org/drawingml/2006/main"; var t = new TextBody();
        foreach (var p in body.Elements(a + "p")) t.Paragraphs.Add(new Paragraph { Level = (long?)p.Element(a + "pPr")?.Attribute("lvl") ?? 0, Bullet = NoteBullet(p.Element(a + "pPr")), Runs = NoteRuns(p) });
        static string All(Paragraph p) => string.Concat(p.Runs.Select(r => r.Text)); while (t.Paragraphs.Count > 0 && All(t.Paragraphs[^1]).Length == 0) t.Paragraphs.RemoveAt(t.Paragraphs.Count - 1);
        if (t.Paragraphs.Count == 0) return; s.Notes = t; _fpParts.Add(Encoding.UTF8.GetBytes(string.Join("\n", t.Paragraphs.Select(All))));
    }
    /// <summary>Gras, italique et souligné sont gardés ; deux morceaux de même allure n'en font qu'un.</summary>
    static List<Run> NoteRuns(XElement p)
    {
        var l = new List<Run>(); foreach (var e in p.Elements()) { if (e.Name != A + "br" && e.Name != A + "r" && e.Name != A + "fld") continue; var pr = e.Element(A + "rPr"); bool? On(string k) => (string?)pr?.Attribute(k) is "1" or "true" ? true : null; var text = e.Name == A + "br" ? "\n" : (string?)e.Element(A + "t") ?? ""; var u = (string?)pr?.Attribute("u") is { } k0 and not "none" ? k0 : null; if (l.Count > 0 && (e.Name == A + "br" || (l[^1].B == On("b") && l[^1].I == On("i") && l[^1].U == u))) l[^1].Text += text; else l.Add(new Run { Text = text, B = On("b"), I = On("i"), U = u }); }
        if (l.Count == 0) l.Add(new Run()); return l;
    }
    static Bullet? NoteBullet(XElement? pr) => pr?.Element(A + "buAutoNum") is { } n ? new Bullet { Kind = "autoNum", Scheme = (string?)n.Attribute("type"), StartAt = (long?)n.Attribute("startAt") } : pr?.Element(A + "buChar") is { } c ? new Bullet { Kind = "char", Char = (string?)c.Attribute("char") } : null;

    internal string KeyForSlideRid(string rid) => _r.Rels(_part).TryGetValue(rid, out var rel) ? SlideKeyFromPart(rel.Target) : "";
    string SlideKeyFromPart(string part)
    {
        foreach (var kv in _presRels) if (kv.Value.Target == part && _keyByRid.TryGetValue(kv.Key, out var k)) return k;
        return "";
    }
    internal string Id(string cnvId) => $"{_prefix}/o{cnvId}";
    internal string SlideKey => _key;

    static SlideTitle TitleOf(SlideModel s)
    {
        foreach (var n in s.Layers) if (n.Origin == "slide" && n is ShapeNode sn && sn.Placeholder is { Type: "title" or "ctrTitle" } && sn.Text != null)
            { var t = PlainText(sn.Text); if (t.Length > 0) return new SlideTitle { Auto = t, Source = "title" }; }
        foreach (var n in s.Layers) if (n.Origin == "slide" && n is ShapeNode sn && sn.Text != null)
            { var t = PlainText(sn.Text); if (t.Length > 0) return new SlideTitle { Auto = t.Length > 80 ? t[..80] : t, Source = "firstText" }; }
        return new SlideTitle { Auto = $"Diapositive {s.Index + 1}", Source = "default" };
    }
    internal static string PlainText(TextBody b) => string.Join(" ", b.Paragraphs.Select(p => string.Concat(p.Runs.Select(r => r.Text)))).Trim();

    Fill? ReadBg(XElement root, string part)
    {
        var bg = root.Element(P + "cSld")?.Element(P + "bg"); if (bg == null) return null;
        var pr = bg.Element(P + "bgPr");
        var prev = _curPart; _curPart = part;
        try
        {
            if (pr != null) return ReadFill(pr) ?? new SolidFill { Color = "FFFFFFFF" };
            var rf = bg.Element(P + "bgRef"); if (rf != null) return StyleFill(rf) ?? new SolidFill { Color = ColorOf(rf) ?? "FFFFFFFF" };
            return null;
        }
        finally { _curPart = prev; }
    }

    // ---------- Arbre de formes ----------
    List<SceneNode> ReadTree(XElement? tree, bool inheritedOnly)
    {
        var list = new List<SceneNode>(); if (tree == null) return list;
        foreach (var e in tree.Elements())
        {
            var n = ReadElement(e, inheritedOnly);
            if (n != null) list.Add(n);
        }
        return list;
    }
    SceneNode? ReadElement(XElement e, bool inheritedOnly)
    {
        switch (e.Name.LocalName)
        {
            case "nvGrpSpPr": case "grpSpPr": case "extLst": return null;
            case "AlternateContent": { if (e.Elements(Mc + "Choice").Select(c => c.Element(P + "graphicFrame")).FirstOrDefault(f => f?.Descendants(Cx + "chart").Any() == true) is { } gf && ReadRecentChart(gf) is { } rc) return rc; var ch = ChooseAlternate(e); return ch == null ? null : ch.Elements().Select(x => ReadElement(x, inheritedOnly)).FirstOrDefault(x => x != null); }
        }
        if (inheritedOnly && e.Descendants(P + "ph").Any()) return null; // espaces réservés du masque/disposition : non rendus tels quels
        try
        {
            return e.Name.LocalName switch
            {
                "sp" => ReadShape(e),
                "cxnSp" => ReadConnector(e),
                "pic" => ReadPicture(e),
                "grpSp" => ReadGroup(e, inheritedOnly),
                "graphicFrame" => ReadGraphicFrame(e),
                "contentPart" => Unsupported(e, "Encre ou contenu manuscrit (lot L5) : repli", "other"),
                _ => UnknownShape(e),
            };
        }
        catch (Exception ex) when (ex is FormatException or InvalidOperationException or OverflowException)
        {
            Diag("error", "read-error", $"Lecture impossible de l'élément « {e.Name.LocalName} » : {ex.Message}", null, PathOf(e));
            return null;
        }
    }
    internal XElement? ChooseAlternate(XElement ac)
    {
        foreach (var c in ac.Elements(Mc + "Choice"))
        {
            var req = ((string?)c.Attribute("Requires") ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (req.All(Ns.Understood.Contains)) return c;
        }
        return ac.Element(Mc + "Fallback");
    }
    SceneNode? UnknownShape(XElement e)
    {
        Diag("warning", "unknown-element", $"Élément de scène inconnu « {e.Name.LocalName} » ignoré (conservé)", null, PathOf(e));
        return null;
    }
    static string PathOf(XElement e) => "/" + string.Join("/", e.AncestorsAndSelf().Reverse().Select(x => x.Name.LocalName));

    void Base(SceneNode n, XElement e, XElement? nv, XElement? spPr)
    {
        var c = nv?.Element(P + "cNvPr") ?? nv?.Elements().FirstOrDefault()?.Element(P + "cNvPr") ?? e.Descendants(P + "cNvPr").FirstOrDefault();
        var id = (string?)c?.Attribute("id") ?? "0";
        n.Id = Id(id); n.Name = (string?)c?.Attribute("name") ?? ""; n.Origin = _origin;
        n.Hidden = (string?)c?.Attribute("hidden") is "1" or "true";
        var descr = (string?)c?.Attribute("descr"); if (!string.IsNullOrEmpty(descr)) n.AltText = descr;
        if (c?.Descendants().Any(x => x.Name.LocalName == "decorative" && ((string?)x.Attribute("val") is "1" or "true")) == true) n.Decorative = true;
        var ph = e.Descendants(P + "ph").FirstOrDefault();
        if (ph != null) n.Placeholder = new Placeholder { Type = (string?)ph.Attribute("type") ?? "body", Idx = (long?)ph.Attribute("idx") };
        var xfrm = spPr?.Element(A + "xfrm") ?? e.Element(P + "xfrm") ?? (ph != null ? InheritedXfrm(ph) : null);
        if (xfrm != null) n.Xfrm = ReadXfrm(xfrm);
        n.Source = new SourceRef { XmlPath = $"{_curPart}#{n.Id}" };
        var acts = new NodeActions();
        var click = c?.Element(A + "hlinkClick"); var hover = c?.Element(A + "hlinkHover");
        if (click != null) acts.Click = ReadAction(click);
        if (hover != null) acts.Hover = ReadAction(hover);
        acts.Sound = SoundOf(click?.Element(A + "snd") ?? hover?.Element(A + "snd"), _curPart); if ((string?)click?.Attribute("highlightClick") is "1" or "true") acts.Highlight = true;
        if (acts.Click != null || acts.Hover != null || acts.Sound != null) n.Action = acts;
        n.Effects = EffectsOf(spPr, e.Element(P + "style"));
        var ext = spPr?.Element(A + "extLst");
        if (ext != null) foreach (var x in ext.Elements(A + "ext")) { n.Source.RawExt ??= new(); n.Source.RawExt.Add(OoxmlReader.RawOf(x)); }
    }
    XElement? InheritedXfrm(XElement ph)
    {
        var type = (string?)ph.Attribute("type") ?? "body"; var idx = (string?)ph.Attribute("idx");
        foreach (var list in new[] { _layoutPh, _masterPh })
        {
            var m = list.FirstOrDefault(x => { var p = x.Descendants(P + "ph").First(); return (idx != null && (string?)p.Attribute("idx") == idx) || ((string?)p.Attribute("type") ?? "body") == type; });
            var xf = m?.Element(P + "spPr")?.Element(A + "xfrm"); if (xf != null) return xf;
        }
        return null;
    }
    /// <summary>Espaces réservés correspondants, du plus proche au plus lointain : disposition puis masque.</summary>
    IEnumerable<XElement> InheritedShapes(XElement ph)
    {
        static string Norm(string? t) => t switch { null or "obj" => "body", "ctrTitle" => "title", "subTitle" => "body", _ => t };
        var type = (string?)ph.Attribute("type"); var idx = (string?)ph.Attribute("idx");
        foreach (var list in new[] { _layoutPh, _masterPh })
        {
            XElement Ph(XElement x) => x.Descendants(P + "ph").First();
            var m = (list == _layoutPh && idx != null ? list.FirstOrDefault(x => (string?)Ph(x).Attribute("idx") == idx) : null)
                 ?? list.FirstOrDefault(x => (string?)Ph(x).Attribute("type") == type && type != null)
                 ?? list.FirstOrDefault(x => Norm((string?)Ph(x).Attribute("type")) == Norm(type));
            if (m != null) { yield return m; type ??= (string?)Ph(m).Attribute("type"); }
        }
    }
    static Xfrm ReadXfrm(XElement x)
    {
        var off = x.Element(A + "off"); var ext = x.Element(A + "ext");
        return new Xfrm { X = (long?)off?.Attribute("x") ?? 0, Y = (long?)off?.Attribute("y") ?? 0, Cx = (long?)ext?.Attribute("cx") ?? 0, Cy = (long?)ext?.Attribute("cy") ?? 0,
            Rot = (long?)x.Attribute("rot") ?? 0, FlipH = (string?)x.Attribute("flipH") is "1" or "true", FlipV = (string?)x.Attribute("flipV") is "1" or "true" };
    }
    ActionBase? ReadAction(XElement h)
    {
        var action = (string?)h.Attribute("action") ?? ""; var rid = (string?)h.Attribute(R + "id");
        if (action.StartsWith("ppaction://noaction")) return null; // « Aucune action » : seulement un son ou une mise en évidence
        if (action.StartsWith("ppaction://hlinkshowjump"))
        {
            var jump = action.Contains("jump=") ? action[(action.IndexOf("jump=") + 5)..] : "";
            return jump switch { "firstslide" => new FirstAction(), "lastslide" => new LastAction(), "nextslide" => new NextAction(), "previousslide" => new PrevAction(), "lastslideviewed" => new LastViewedAction(), "endshow" => new EndShowAction(), _ => new NextAction() };
        }
        if (action.StartsWith("ppaction://hlinksldjump") && rid != null) return new SlideAction { Slide = KeyForSlideRid(rid) };
        if (action.StartsWith("ppaction://customshow")) return new CustomShowAction { Show = action.Contains("id=") ? action[(action.IndexOf("id=") + 3)..].Split('&')[0] : "" };
        if (action.StartsWith("ppaction://program")) return new UnsupportedAction { What = "program" };
        if (action.StartsWith("ppaction://macro")) return new UnsupportedAction { What = "macro" };
        if (action.StartsWith("ppaction://ole")) return new UnsupportedAction { What = "ole" };
        if (rid != null && _r.Rels(_curPart).TryGetValue(rid, out var rel))
        {
            var tip = (string?)h.Attribute("tooltip");
            if (rel.Target.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)) return new MailAction { Url = rel.Target };
            if (rel.External && Uri.TryCreate(rel.Target, UriKind.Absolute, out var u) && (u.Scheme == "http" || u.Scheme == "https")) return new UrlAction { Url = rel.Target, Tooltip = tip };
            if (rel.External) return new FileAction { Path = rel.Target.Replace('\\', '/') };
            if (rel.Type.EndsWith("/slide")) return new SlideAction { Slide = SlideKeyFromPart(rel.Target) };
        }
        return action.Length > 0 ? new UnsupportedAction { What = "program" } : null;
    }

    // ---------- Formes ----------
    SceneNode ReadShape(XElement e)
    {
        var spPr = e.Element(P + "spPr");
        var n = new ShapeNode(); Base(n, e, e.Element(P + "nvSpPr"), spPr);
        n.Geometry = ReadGeometry(spPr) ?? new Geometry { Preset = "rect" };
        var style = e.Element(P + "style");
        n.Fill = ReadFill(spPr) ?? StyleFill(style?.Element(A + "fillRef")) ?? new NoFill();
        n.Line = ReadLine(spPr?.Element(A + "ln"), style?.Element(A + "lnRef"));
        var tx = e.Element(P + "txBody"); if (tx != null) n.Text = ReadText(tx, e);
        if (n.Geometry.Preset != null && !KnownPresets.Contains(n.Geometry.Preset)) n.Fidelity = FidelityStatus.Of("approx", $"Forme prédéfinie « {n.Geometry.Preset} » pas encore dessinée : rectangle de remplacement");
        if (n.Effects?.Bevel != null || n.Effects?.Scene3d != null) n.Fidelity = FidelityStatus.Of("approx", "Relief ou rotation 3D : éclairage approché, épaisseur non dessinée");
        if (n.Text != null && n.Text.Layout == null && n.Fidelity.Status == "exact") n.Fidelity = FidelityStatus.Of("approx", "Coupures de lignes calculées par le navigateur (lignes de l'hôte non lues)");
        return n;
    }
    /// <summary>Formes prédéfinies dessinées par @loriot/render (tenir aligné avec render/src/geometry.ts).</summary>
    public static HashSet<string> KnownPresets => PresetNames.All;

    SceneNode ReadConnector(XElement e)
    {
        var spPr = e.Element(P + "spPr");
        var n = new ConnectorNode(); Base(n, e, e.Element(P + "nvCxnSpPr"), spPr);
        n.Geometry = ReadGeometry(spPr) ?? new Geometry { Preset = "line" };
        n.Line = ReadLine(spPr?.Element(A + "ln"), e.Element(P + "style")?.Element(A + "lnRef"));
        return n;
    }
    SceneNode ReadGroup(XElement e, bool inheritedOnly)
    {
        var gp = e.Element(P + "grpSpPr"); var n = new GroupNode(); Base(n, e, e.Element(P + "nvGrpSpPr"), gp);
        var x = gp?.Element(A + "xfrm");
        n.ChOff = new Model.Point { X = (long?)x?.Element(A + "chOff")?.Attribute("x") ?? n.Xfrm.X, Y = (long?)x?.Element(A + "chOff")?.Attribute("y") ?? n.Xfrm.Y };
        n.ChExt = new Size { Cx = (long?)x?.Element(A + "chExt")?.Attribute("cx") ?? n.Xfrm.Cx, Cy = (long?)x?.Element(A + "chExt")?.Attribute("cy") ?? n.Xfrm.Cy };
        n.Children = ReadTree(e, inheritedOnly);
        return n;
    }
    SceneNode ReadPicture(XElement e)
    {
        var spPr = e.Element(P + "spPr"); var nv = e.Element(P + "nvPicPr");
        var media = nv?.Element(P + "nvPr");
        var video = media?.Element(A + "videoFile"); var audio = media?.Element(A + "audioFile");
        if (video != null || audio != null) return ReadMedia(e, nv!, spPr, video != null);
        var n = new PictureNode(); Base(n, e, nv, spPr);
        var blipFill = e.Element(P + "blipFill"); var blip = blipFill?.Element(A + "blip");
        var svg = blip?.Descendants(Asvg + "svgBlip").FirstOrDefault();
        string? rid = (string?)svg?.Attribute(R + "embed") ?? (string?)blip?.Attribute(R + "embed");
        var link = (string?)blip?.Attribute(R + "link");
        if (svg != null) n.Vector = true;
        if (rid != null && _r.Rels(_curPart).TryGetValue(rid, out var rel) && !rel.External)
        {
            var bytes = _r.Bytes(rel.Target);
            if (bytes != null) n.Image = _r.AddAsset(bytes, Path.GetExtension(rel.Target));
            else { n.Missing = true; n.Fidelity = FidelityStatus.Of("unsupported", "Image incorporée introuvable dans le fichier"); }
            if (Path.GetExtension(rel.Target).ToLowerInvariant() is ".emf" or ".wmf") n.Fidelity = FidelityStatus.Of("fallback", "Image EMF/WMF : export de l'hôte nécessaire (repli)");
        }
        else if (link != null) { n.Missing = true; n.Fidelity = FidelityStatus.Of("unsupported", "Image liée : fichier introuvable ou non incorporé"); }
        var src = blipFill?.Element(A + "srcRect");
        if (src != null) n.SrcRect = new RectPct { L = (long?)src.Attribute("l") ?? 0, T = (long?)src.Attribute("t") ?? 0, R = (long?)src.Attribute("r") ?? 0, B = (long?)src.Attribute("b") ?? 0 };
        n.Geometry = ReadGeometry(spPr);
        var adj = new PictureAdjust(); bool any = false;
        if (blip?.Element(A + "grayscl") != null) { adj.Grayscale = true; any = true; }
        var lum = blip?.Element(A + "lum"); if (lum != null) { adj.Brightness = (long?)lum.Attribute("bright"); adj.Contrast = (long?)lum.Attribute("contrast"); any = true; }
        var am = blip?.Element(A + "alphaModFix"); if (am != null) { adj.Alpha = (long?)am.Attribute("amt") ?? 100000; any = true; }
        var duo = blip?.Element(A + "duotone"); if (duo != null) { adj.Recolor = ColorOf(duo, last: true); any = true; }
        if (any) n.Adjust = adj;
        n.Line = spPr?.Element(A + "ln") is { } ln ? ReadLine(ln, null) : null;
        if (n.Image.Length > 0 && _r is not null && Path.GetExtension(n.Image) == "") { }
        return n;
    }
    static void MarkNarration(IEnumerable<SceneNode> l, HashSet<string> ids) { foreach (var n in l) { if (n is MediaNode m && ids.Contains(m.Id)) m.Narration = true; else if (n.Kids is { } g) MarkNarration(g, ids); } }
    /// <summary>Son incorporé d'un effet, d'une transition ou d'une action (F-018, F-026) : `r:embed` vers une partie audio du paquet.</summary>
    internal MediaRef? SoundOf(XElement? snd, string? part = null)
    {
        var rid = (string?)snd?.Attribute(R + "embed"); if (rid == null || !_r.Rels(part ?? _part).TryGetValue(rid, out var rel) || rel.External || _r.Bytes(rel.Target) is not { Length: > 0 } bytes) return null;
        var ext = Path.GetExtension(rel.Target).ToLowerInvariant(); if (ext is not (".wav" or ".mp3" or ".m4a")) return null; var id = _r.AddAsset(bytes, ext);
        _r.AddMedia(new MediaAsset { Id = id, Type = "audio", Source = new MediaSource { EmbeddedHash = id }, Mime = ext == ".wav" ? "audio/wav" : ext == ".mp3" ? "audio/mpeg" : "audio/mp4", BrowserPlayable = true }); return new MediaRef { Media = id };
    }
    SceneNode ReadMedia(XElement e, XElement nv, XElement? spPr, bool isVideo)
    {
        var n = new MediaNode(); Base(n, e, nv, spPr);
        var nvPr = nv.Element(P + "nvPr")!;
        var p14m = nvPr.Descendants(P14 + "media").FirstOrDefault();
        var rid = (string?)p14m?.Attribute(R + "embed") ?? (string?)p14m?.Attribute(R + "link") ?? (string?)(isVideo ? nvPr.Element(A + "videoFile") : nvPr.Element(A + "audioFile"))?.Attribute(R + "link");
        if (rid != null && _r.Rels(_curPart).TryGetValue(rid, out var rel))
        {
            if (rel.External && isVideo && rel.Target.StartsWith("http", StringComparison.OrdinalIgnoreCase)) { n.Media = "link:" + rel.Target; n.Fidelity = FidelityStatus.Of("approx", "Vidéo en ligne : lue par le lecteur du service, avec une connexion"); _r.AddMedia(new MediaAsset { Id = n.Media, Type = "video", Source = new MediaSource { Online = rel.Target }, Mime = "", BrowserPlayable = true }); }
            else if (rel.External) { n.Media = "link:" + rel.Target; n.Fidelity = FidelityStatus.Of("approx", "Média lié : copié à la publication s'il est trouvé"); _r.AddMedia(new MediaAsset { Id = n.Media, Type = isVideo ? "video" : "audio", Source = new MediaSource { LinkPath = rel.Target }, Mime = "", BrowserPlayable = false }); }
            else
            {
                var bytes = _r.Bytes(rel.Target);
                if (bytes != null)
                {
                    var ext = Path.GetExtension(rel.Target).ToLowerInvariant();
                    n.Media = _r.AddAsset(bytes, ext);
                    var playable = ext is ".mp4" or ".m4a" or ".mp3" or ".wav" or ".m4v";
                    _r.AddMedia(new MediaAsset { Id = n.Media, Type = isVideo ? "video" : "audio", Source = new MediaSource { EmbeddedHash = n.Media }, Mime = isVideo ? "video/mp4" : "audio/mp4", BrowserPlayable = playable });
                    if (!playable) n.Fidelity = FidelityStatus.Of("approx", $"Format {ext} transcodé à la publication (I-16)");
                }
            }
        }
        var poster = e.Element(P + "blipFill")?.Element(A + "blip")?.Attribute(R + "embed")?.Value;
        if (poster != null && _r.Rels(_curPart).TryGetValue(poster, out var pr) && !pr.External && _r.Bytes(pr.Target) is { } pb) n.Poster = _r.AddAsset(pb, Path.GetExtension(pr.Target));
        // Sous-titres attachés à la vidéo (F-048) : une partie WebVTT par langue.
        foreach (var t in nvPr.Descendants(P173 + "track"))
            if ((string?)t.Attribute(R + "embed") is { } tr && _r.Rels(_curPart).TryGetValue(tr, out var vr) && !vr.External && _r.Bytes(vr.Target) is { Length: > 0 and < 5_000_000 } vtt)
                n.Captions.Add(new Caption { Lang = (string?)t.Attribute("lang") is { Length: > 0 } l ? l : null, Label = (string?)t.Attribute("label") ?? "", Vtt = System.Text.Encoding.UTF8.GetString(vtt).TrimStart('\uFEFF') });
        var trim = p14m?.Element(P14 + "trim"); if (trim != null) n.Trim = new Trim { StartMs = Ms(trim.Attribute("st")), EndMs = Ms(trim.Attribute("end")) };
        var fade = p14m?.Element(P14 + "fade"); if (fade != null) n.Fade = new FadeMs { InMs = Ms(fade.Attribute("in")), OutMs = Ms(fade.Attribute("out")) };
        foreach (var b in p14m?.Element(P14 + "bmkLst")?.Elements(P14 + "bmk") ?? Enumerable.Empty<XElement>())
            n.Bookmarks.Add(new Bookmark { Name = (string?)b.Attribute("name") ?? "", TimeMs = Ms(b.Attribute("time")) });
        return n;
    }
    private static readonly XNamespace P173 = "http://schemas.microsoft.com/office/powerpoint/2017/3/main";
    static long Ms(XAttribute? a) => a == null ? 0 : (long)Math.Round(double.Parse(a.Value, CultureInfo.InvariantCulture));

    SceneNode? ReadGraphicFrame(XElement e)
    {
        var gd = e.Element(A + "graphic")?.Element(A + "graphicData"); var uri = (string?)gd?.Attribute("uri") ?? "";
        var nv = e.Element(P + "nvGraphicFramePr");
        var tbl = gd?.Element(A + "tbl");
        if (tbl != null) return ReadTable(e, nv, tbl);
        if (uri.EndsWith("/chart") && ReadChart(e, nv, gd!) is { } ch) return ch;
        if (uri.EndsWith("/chartex") && ReadRecentChart(e) is { } cx) return cx;
        if (uri.EndsWith("/chart")) return Unsupported(e, "Graphique : rendu par élément à partir de la géométrie lue dans l'hôte (avec HostGateway) ; repli en attendant", "other", "fallback");
        if (uri.EndsWith("/diagram") && ReadDiagram(e, nv, gd!) is { } dg) return dg;
        if (uri.EndsWith("/diagram")) return Unsupported(e, "SmartArt : dessin mis en cache rendu en formes (L1 partiel) ; repli en attendant", "other", "fallback");
        if (gd?.Descendants(P + "oleObj").Any() == true)
        {
            var fb = gd.Descendants(P + "pic").FirstOrDefault();
            var n = (StaticObjectNode)Unsupported(e, "Objet incorporé (OLE) : image statique, aucun code exécuté", "ole");
            var rid = (string?)fb?.Descendants(A + "blip").FirstOrDefault()?.Attribute(R + "embed");
            if (rid != null && _r.Rels(_curPart).TryGetValue(rid, out var rel) && _r.Bytes(rel.Target) is { } b) n.Image = _r.AddAsset(b, Path.GetExtension(rel.Target));
            return n;
        }
        if (gd?.Descendants().Any(x => x.Name.LocalName == "control") == true) return Unsupported(e, "Contrôle actif : image statique, aucun code exécuté", "activeX");
        return Unsupported(e, $"Objet graphique non reconnu ({uri})", "other");
    }
    SceneNode Unsupported(XElement e, string reason, string kind, string status = "unsupported")
    {
        var n = new StaticObjectNode { ObjectKind = kind };
        Base(n, e, e.Elements().FirstOrDefault(x => x.Name.LocalName.StartsWith("nv")), e.Element(P + "spPr"));
        n.Fidelity = FidelityStatus.Of(status, reason);
        Diag("info", "static-object", reason, n.Id, PathOf(e));
        return n;
    }
}
