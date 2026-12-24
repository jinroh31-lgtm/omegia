// Générateur de .pptx minimaux pour les tests (contenu original, XML écrit à la main d'après ECMA-376).
// Il remplace, dans le nuage, les fichiers du corpus produits par l'hôte (C01…C17, sur le poste).
using System.IO.Compression;
using System.Text;

namespace Loriot.Ooxml.Tests;

public sealed class PptxBuilder
{
    /// <summary>Styles du thème (a:fmtScheme), absents par défaut.</summary>
    public string? FmtScheme { get; init; }
    const string NsDecl = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\" xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\"";
    readonly List<(string body, string timing, string transition, string extra, List<(string id, string type, string target, bool ext)> rels)> _slides = new();
    readonly Dictionary<string, byte[]> _media = new();

    public PptxBuilder Slide(string spTree, string timing = "", string transition = "", string extra = "", params (string id, string type, string target, bool ext)[] rels)
    { _slides.Add((spTree, timing, transition, extra, rels.ToList())); return this; }
    public PptxBuilder Media(string path, byte[] data) { _media[path] = data; return this; }

    public static string Rect(int id, string name, long x, long y, long cx, long cy, string fill = "<a:solidFill><a:srgbClr val=\"2E6FD8\"/></a:solidFill>", string text = "", string nvExtra = "")
        => $"<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"{name}\">{nvExtra}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"{x}\" y=\"{y}\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>{fill}</p:spPr>"
         + (text.Length > 0 ? $"<p:txBody><a:bodyPr/><a:lstStyle/>{text}</p:txBody>" : "") + "</p:sp>";

    /// <summary>Effet complet (groupe + effet) ; behaviors = XML des comportements.</summary>
    public static string EffectPar(int ctnId, string presetClass, int presetId, int subtype, string nodeType, int delay, string behaviors, string extraAttrs = "", int grpId = 0)
        => $"<p:par><p:cTn id=\"{ctnId}\" presetID=\"{presetId}\" presetClass=\"{presetClass}\" presetSubtype=\"{subtype}\" fill=\"hold\" grpId=\"{grpId}\" nodeType=\"{nodeType}\" {extraAttrs}><p:stCondLst><p:cond delay=\"{delay}\"/></p:stCondLst><p:childTnLst>{behaviors}</p:childTnLst></p:cTn></p:par>";
    public static string Group(int id, int delay, params string[] effects) => $"<p:par><p:cTn id=\"{id}\" fill=\"hold\"><p:stCondLst><p:cond delay=\"{delay}\"/></p:stCondLst><p:childTnLst>{string.Concat(effects)}</p:childTnLst></p:cTn></p:par>";
    public static string ClickPar(int id, params string[] groups) => $"<p:par><p:cTn id=\"{id}\" fill=\"hold\"><p:stCondLst><p:cond delay=\"indefinite\"/></p:stCondLst><p:childTnLst>{string.Concat(groups)}</p:childTnLst></p:cTn></p:par>";
    public static string Timing(string mainClickPars, string interactive = "")
        => $"<p:timing><p:tnLst><p:par><p:cTn id=\"1\" dur=\"indefinite\" restart=\"never\" nodeType=\"tmRoot\"><p:childTnLst><p:seq concurrent=\"1\" nextAc=\"seek\"><p:cTn id=\"2\" dur=\"indefinite\" nodeType=\"mainSeq\"><p:childTnLst>{mainClickPars}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt=\"onPrev\" delay=\"0\"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt=\"onNext\" delay=\"0\"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>{interactive}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>";
    public static string SetVisible(int id, int spid) => $"<p:set><p:cBhvr><p:cTn id=\"{id}\" dur=\"1\" fill=\"hold\"><p:stCondLst><p:cond delay=\"0\"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val=\"visible\"/></p:to></p:set>";
    public static string Fade(int id, int spid, int dur, bool inn = true) => $"<p:animEffect transition=\"{(inn ? "in" : "out")}\" filter=\"fade\"><p:cBhvr><p:cTn id=\"{id}\" dur=\"{dur}\"/><p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl></p:cBhvr></p:animEffect>";
    public static string AnimProp(int id, int spid, int dur, string attr, string from, string to) => $"<p:anim calcmode=\"lin\" valueType=\"num\"><p:cBhvr additive=\"base\"><p:cTn id=\"{id}\" dur=\"{dur}\" fill=\"hold\"/><p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl><p:attrNameLst><p:attrName>{attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm=\"0\"><p:val><p:strVal val=\"{from}\"/></p:val></p:tav><p:tav tm=\"100000\"><p:val><p:strVal val=\"{to}\"/></p:val></p:tav></p:tavLst></p:anim>";
    public static string Rot(int id, int spid, int dur, long by) => $"<p:animRot by=\"{by}\"><p:cBhvr><p:cTn id=\"{id}\" dur=\"{dur}\" fill=\"hold\"/><p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl><p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>";
    public static string Motion(int id, int spid, int dur, string path) => $"<p:animMotion origin=\"layout\" path=\"{path}\" pathEditMode=\"relative\" ptsTypes=\"\"><p:cBhvr><p:cTn id=\"{id}\" dur=\"{dur}\" fill=\"hold\"/><p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>";

    public byte[] Build()
    {
        using var ms = new MemoryStream();
        using (var z = new ZipArchive(ms, ZipArchiveMode.Create, true))
        {
            void W(string p, string s) { var e = z.CreateEntry(p, CompressionLevel.Fastest); e.LastWriteTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero); using var w = new StreamWriter(e.Open(), new UTF8Encoding(false)); w.Write(s); }
            var ct = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Override PartName=\"/ppt/presentation.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml\"/>");
            for (int i = 1; i <= _slides.Count; i++) ct.Append($"<Override PartName=\"/ppt/slides/slide{i}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slide+xml\"/>");
            ct.Append("</Types>"); W("[Content_Types].xml", ct.ToString());
            W("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"ppt/presentation.xml\"/></Relationships>");
            var ids = string.Concat(Enumerable.Range(1, _slides.Count).Select(i => $"<p:sldId id=\"{255 + i}\" r:id=\"rId{i + 10}\"/>"));
            W("ppt/presentation.xml", $"<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:presentation {NsDecl}><p:sldMasterIdLst><p:sldMasterId id=\"2147483648\" r:id=\"rId1\"/></p:sldMasterIdLst><p:sldIdLst>{ids}</p:sldIdLst><p:sldSz cx=\"12192000\" cy=\"6858000\"/><p:notesSz cx=\"6858000\" cy=\"9144000\"/></p:presentation>");
            var prels = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster\" Target=\"slideMasters/slideMaster1.xml\"/>");
            for (int i = 1; i <= _slides.Count; i++) prels.Append($"<Relationship Id=\"rId{i + 10}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide\" Target=\"slides/slide{i}.xml\"/>");
            W("ppt/_rels/presentation.xml.rels", prels + "</Relationships>");
            W("ppt/slideMasters/slideMaster1.xml", $"<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sldMaster {NsDecl}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"F7F5F0\"/></a:solidFill></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldMaster>");
            W("ppt/slideMasters/_rels/slideMaster1.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme\" Target=\"../theme/theme1.xml\"/></Relationships>");
            W("ppt/slideLayouts/slideLayout1.xml", $"<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sldLayout {NsDecl}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>");
            W("ppt/slideLayouts/_rels/slideLayout1.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster\" Target=\"../slideMasters/slideMaster1.xml\"/></Relationships>");
            W("ppt/theme/theme1.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><a:theme xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" name=\"T\"><a:themeElements><a:clrScheme name=\"T\"><a:dk1><a:srgbClr val=\"1F2A44\"/></a:dk1><a:lt1><a:srgbClr val=\"FFFFFF\"/></a:lt1><a:dk2><a:srgbClr val=\"222222\"/></a:dk2><a:lt2><a:srgbClr val=\"EEEEEE\"/></a:lt2><a:accent1><a:srgbClr val=\"2E6FD8\"/></a:accent1></a:clrScheme><a:fontScheme name=\"T\"><a:majorFont><a:latin typeface=\"DejaVu Sans\"/></a:majorFont><a:minorFont><a:latin typeface=\"DejaVu Sans\"/></a:minorFont></a:fontScheme>" + (FmtScheme ?? "") + "</a:themeElements></a:theme>");
            for (int i = 0; i < _slides.Count; i++)
            {
                var s = _slides[i];
                W($"ppt/slides/slide{i + 1}.xml", $"<?xml version=\"1.0\" encoding=\"UTF-8\"?><p:sld {NsDecl}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>{s.body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>{s.transition}{s.timing}{s.extra}</p:sld>");
                var r = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rIdL\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout\" Target=\"../slideLayouts/slideLayout1.xml\"/>");
                foreach (var (id, type, target, ext) in s.rels) r.Append($"<Relationship Id=\"{id}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/{type}\" Target=\"{target}\"{(ext ? " TargetMode=\"External\"" : "")}/>");
                W($"ppt/slides/_rels/slide{i + 1}.xml.rels", r + "</Relationships>");
            }
            foreach (var (p, d) in _media) { var e = z.CreateEntry(p); using var st = e.Open(); st.Write(d); }
        }
        return ms.ToArray();
    }
}
