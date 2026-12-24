// Loriot.Ooxml — lecture du fichier .pptx (voie « fichier » de la lecture double, F-001).
// Lecture seule sur une copie, sans résolution d'entités externes, avec limites de taille ; les éléments
// inconnus sont conservés (rawExt) et signalés (diagnostics). Implémentation sur System.IO.Compression +
// XmlReader sécurisé + LINQ to XML (aucune dépendance : écart assumé vis-à-vis de l'Open XML SDK du registre,
// voir avancement-dev-a.md ; le format lu est le même).
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Xml;
using System.Xml.Linq;
using Loriot.Model;

namespace Loriot.Ooxml;

public static class Ns
{
    public static readonly XNamespace P = "http://schemas.openxmlformats.org/presentationml/2006/main";
    public static readonly XNamespace A = "http://schemas.openxmlformats.org/drawingml/2006/main";
    public static readonly XNamespace R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    public static readonly XNamespace Rel = "http://schemas.openxmlformats.org/package/2006/relationships";
    public static readonly XNamespace Mc = "http://schemas.openxmlformats.org/markup-compatibility/2006";
    public static readonly XNamespace P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main";
    public static readonly XNamespace P15 = "http://schemas.microsoft.com/office/powerpoint/2012/main";
    public static readonly XNamespace Asvg = "http://schemas.microsoft.com/office/drawing/2016/SVG/main";
    public static readonly XNamespace C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
    public static readonly XNamespace Dgm = "http://schemas.openxmlformats.org/drawingml/2006/diagram";
    public static readonly XNamespace M = "http://schemas.openxmlformats.org/officeDocument/2006/math";
    /// <summary>Espaces de noms dont les éléments sont compris (Choice « Requires » acceptés).</summary>
    public static readonly HashSet<string> Understood = new() { "p14", "p15", "p159", "a14", "asvg", "a16" };
}

public sealed record AssetBytes(byte[] Data, string Ext, string Mime);
public sealed class OoxmlResult
{
    public PresentationModel Model { get; } = new();
    /// <summary>identifiant d'actif (empreinte) → octets</summary>
    public SortedDictionary<string, AssetBytes> Assets { get; } = new(StringComparer.Ordinal);
    /// <summary>empreinte complète par diapositive (§1.4) : XML diapositive + disposition + masque + parties référencées + version</summary>
    public SortedDictionary<string, string> SlideFingerprints { get; } = new(StringComparer.Ordinal);
}

public sealed class OoxmlReaderOptions
{
    public long MaxPartBytes { get; init; } = 200L * 1024 * 1024;
    public int MaxParts { get; init; } = 20000;
    public string ConverterVersion { get; init; } = "0.1.0";
}

public sealed partial class OoxmlReader
{
    readonly ZipArchive _zip; readonly OoxmlReaderOptions _o; readonly OoxmlResult _res = new();
    readonly Dictionary<string, XDocument> _xml = new(StringComparer.Ordinal);
    ThemeInfo _theme = new();
    internal XElement? DefaultTextStyle { get; private set; }
    Dictionary<string, XElement>? _tableStyles;
    /// <summary>Style de tableau par identifiant : l'hôte écrit dans le fichier ceux qui servent ; le style par défaut est connu même s'il manque.</summary>
    internal XElement? TableStyle(string id)
    {
        if (_tableStyles == null)
        {
            _tableStyles = new(StringComparer.OrdinalIgnoreCase); var part = Rels("ppt/presentation.xml").Values.FirstOrDefault(x => x.Type.EndsWith("/tableStyles"))?.Target;
            foreach (var s in (part == null ? null : Xml(part)?.Root)?.Elements(Ns.A + "tblStyle") ?? Enumerable.Empty<XElement>()) if ((string?)s.Attribute("styleId") is { } k) _tableStyles[k] = s;
            _tableStyles.TryAdd("{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}", XElement.Parse(TableReader.DefaultStyle));
        }
        return _tableStyles.GetValueOrDefault(id);
    }
    long _cx, _cy;

    OoxmlReader(ZipArchive zip, OoxmlReaderOptions o) { _zip = zip; _o = o; }

    public static OoxmlResult Read(string path, OoxmlReaderOptions? o = null)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        return Read(fs, o);
    }
    public static OoxmlResult Read(Stream s, OoxmlReaderOptions? o = null)
    {
        using var zip = new ZipArchive(s, ZipArchiveMode.Read, leaveOpen: true);
        var r = new OoxmlReader(zip, o ?? new OoxmlReaderOptions());
        if (zip.Entries.Count > r._o.MaxParts) throw new InvalidDataException("trop de parties dans l'archive");
        r.ReadPresentation();
        return r._res;
    }

    // ---------- Accès aux parties ----------
    internal XDocument? Xml(string part)
    {
        part = part.TrimStart('/');
        if (_xml.TryGetValue(part, out var d)) return d;
        var e = _zip.GetEntry(part); if (e == null) return null;
        if (e.Length > _o.MaxPartBytes) throw new InvalidDataException($"partie trop volumineuse : {part}");
        using var st = e.Open();
        var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = _o.MaxPartBytes };
        using var xr = XmlReader.Create(st, settings);
        d = XDocument.Load(xr, LoadOptions.None); _xml[part] = d; return d;
    }
    internal byte[]? Bytes(string part)
    {
        var e = _zip.GetEntry(part.TrimStart('/')); if (e == null) return null;
        if (e.Length > _o.MaxPartBytes) throw new InvalidDataException($"partie trop volumineuse : {part}");
        using var st = e.Open(); using var ms = new MemoryStream(); st.CopyTo(ms); return ms.ToArray();
    }
    internal sealed record Rel(string Id, string Type, string Target, bool External);
    readonly Dictionary<string, Dictionary<string, Rel>> _rels = new();
    internal Dictionary<string, Rel> Rels(string part)
    {
        if (_rels.TryGetValue(part, out var m)) return m;
        m = new Dictionary<string, Rel>(StringComparer.Ordinal);
        var dir = Path.GetDirectoryName(part)!.Replace('\\', '/'); var name = Path.GetFileName(part);
        var doc = Xml($"{dir}/_rels/{name}.rels");
        if (doc != null)
            foreach (var r in doc.Root!.Elements(Ns.Rel + "Relationship"))
            {
                var ext = (string?)r.Attribute("TargetMode") == "External"; var tgt = (string)r.Attribute("Target")!;
                m[(string)r.Attribute("Id")!] = new Rel((string)r.Attribute("Id")!, (string)r.Attribute("Type")!, ext ? tgt : Resolve(dir, tgt), ext);
            }
        _rels[part] = m; return m;
    }
    static string Resolve(string dir, string target)
    {
        if (target.StartsWith('/')) return target.TrimStart('/');
        var parts = new List<string>(dir.Split('/', StringSplitOptions.RemoveEmptyEntries));
        foreach (var s in target.Split('/')) { if (s == "..") { if (parts.Count > 0) parts.RemoveAt(parts.Count - 1); } else if (s != ".") parts.Add(s); }
        return string.Join('/', parts);
    }
    internal void Diag(string level, string code, string msg, string? slide = null, string? obj = null, string? xmlPath = null)
        => _res.Model.Diagnostics.Add(new Diagnostic { Level = level, Code = code, Message = msg, Slide = slide, Object = obj, XmlPath = xmlPath });

    // ---------- Présentation ----------
    void ReadPresentation()
    {
        var ct = Xml("[Content_Types].xml");
        var presPart = "ppt/presentation.xml";
        var pres = Xml(presPart) ?? throw new InvalidDataException("ppt/presentation.xml absent : fichier non PresentationML ou protégé par mot de passe");
        var root = pres.Root!;
        DefaultTextStyle = root.Element(Ns.P + "defaultTextStyle");
        var sz = root.Element(Ns.P + "sldSz");
        _cx = (long?)sz?.Attribute("cx") ?? 12192000; _cy = (long?)sz?.Attribute("cy") ?? 6858000;
        var m = _res.Model; m.ConverterVersion = _o.ConverterVersion; m.SlideSize = new Size { Cx = _cx, Cy = _cy };
        var rels = Rels(presPart);
        var slides = root.Element(Ns.P + "sldIdLst")?.Elements(Ns.P + "sldId").ToList() ?? new();
        // thème via le premier masque
        var masterRid = root.Element(Ns.P + "sldMasterIdLst")?.Element(Ns.P + "sldMasterId")?.Attribute(Ns.R + "id")?.Value;
        if (masterRid != null && rels.TryGetValue(masterRid, out var mr))
        {
            var themeRel = Rels(mr.Target).Values.FirstOrDefault(r => r.Type.EndsWith("/theme"));
            if (themeRel != null) _theme = ThemeInfo.Read(Xml(themeRel.Target)!);
        }
        foreach (var kv in _theme.Colors) m.Theme.Colors[kv.Key] = kv.Value;
        m.Theme.Fonts.Major.Latin = _theme.Major; m.Theme.Fonts.Minor.Latin = _theme.Minor;
        int index = 0; var keyById = new Dictionary<string, string>();
        foreach (var s in slides) keyById[(string)s.Attribute(Ns.R + "id")!] = "s" + (string)s.Attribute("id")!;
        foreach (var s in slides)
        {
            var rid = (string)s.Attribute(Ns.R + "id")!; if (!rels.TryGetValue(rid, out var rel)) continue;
            var key = keyById[rid];
            var slide = new SlideReader(this, rel.Target, key, index++, _theme, _cx, _cy, rels, keyById).Read();
            m.Slides.Add(slide);
            _res.SlideFingerprints[key] = slide.Fingerprint;
        }
        foreach (var cs in root.Element(Ns.P + "custShowLst")?.Elements(Ns.P + "custShow") ?? Enumerable.Empty<XElement>())
            m.CustomShows.Add(new CustomShow { Id = (string?)cs.Attribute("id") ?? "", Name = (string?)cs.Attribute("name") ?? "",
                Slides = cs.Element(Ns.P + "sldLst")?.Elements(Ns.P + "sld").Select(x => (string?)x.Attribute(Ns.R + "id")).Where(x => x != null && keyById.ContainsKey(x!)).Select(x => keyById[x!]).ToList() ?? new() });
        // inventaire des polices (le droit d'incorporation se lit dans le fichier de police : Loriot.Publish/Fonts)
        var fonts = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var sl in m.Slides) Walk(sl.Layers, n => { if (n is ShapeNode sn && sn.Text != null) foreach (var p in sn.Text.Paragraphs) foreach (var r in p.Runs) fonts.Add(r.Font.Latin); });
        var embedded = root.Element(Ns.P + "embeddedFontLst")?.Elements(Ns.P + "embeddedFont").Select(e => (string?)e.Element(Ns.P + "font")?.Attribute("typeface")).Where(x => x != null).ToHashSet() ?? new HashSet<string?>();
        foreach (var f in fonts) m.Fonts.Add(new FontInventoryEntry { Name = f, Embeddable = false, Present = false, EmbeddedInPptx = embedded.Contains(f) });
        _ = ct;
    }
    internal static void Walk(IEnumerable<SceneNode> nodes, Action<SceneNode> f)
    { foreach (var n in nodes) { f(n); if (n.Kids is { } g) Walk(g, f); } }

    internal string AddAsset(byte[] data, string ext)
    {
        var id = Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant()[..12];
        ext = ext.ToLowerInvariant().TrimStart('.');
        var mime = ext switch { "png" => "image/png", "jpg" or "jpeg" => "image/jpeg", "gif" => "image/gif", "svg" => "image/svg+xml", "emf" => "image/emf", "wmf" => "image/wmf", "mp4" => "video/mp4", "m4a" => "audio/mp4", "mp3" => "audio/mpeg", "wav" => "audio/wav", "wmv" => "video/x-ms-wmv", _ => "application/octet-stream" };
        _res.Assets[id] = new AssetBytes(data, ext, mime);
        return id;
    }
    internal void AddMedia(MediaAsset a) { if (!_res.Model.Media.Any(x => x.Id == a.Id)) _res.Model.Media.Add(a); }

    public static string Sha(params byte[][] parts)
    {
        using var h = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var p in parts) h.AppendData(p);
        return Convert.ToHexString(h.GetHashAndReset()).ToLowerInvariant();
    }
    internal static JsonNode RawOf(XElement e)
        => new JsonObject { ["element"] = e.Name.LocalName, ["ns"] = e.Name.NamespaceName, ["xml"] = e.ToString(SaveOptions.DisableFormatting) };
}

/// <summary>Couleurs et polices du thème.</summary>
public sealed class ThemeInfo
{
    public SortedDictionary<string, string> Colors { get; } = new(StringComparer.Ordinal);
    public string Major { get; set; } = "Calibri Light"; public string Minor { get; set; } = "Calibri";
    /// <summary>Styles du thème (fmtScheme) : remplissages, contours, effets et fonds, dans l'ordre de leurs numéros ; `phClr` y désigne la couleur de la forme.</summary>
    public List<XElement> Fills { get; } = new(); public List<XElement> Lines { get; } = new(); public List<XElement> Effects { get; } = new(); public List<XElement> Backgrounds { get; } = new();
    public static ThemeInfo Read(XDocument d)
    {
        var t = new ThemeInfo(); var fs = d.Descendants(Ns.A + "fmtScheme").FirstOrDefault();
        void Take(string n, List<XElement> l) { if (fs?.Element(Ns.A + n) is { } x) l.AddRange(x.Elements()); } Take("fillStyleLst", t.Fills); Take("lnStyleLst", t.Lines); Take("effectStyleLst", t.Effects); Take("bgFillStyleLst", t.Backgrounds);
        var cs = d.Descendants(Ns.A + "clrScheme").FirstOrDefault();
        if (cs != null) foreach (var c in cs.Elements())
        {
            var v = c.Element(Ns.A + "srgbClr")?.Attribute("val")?.Value ?? c.Element(Ns.A + "sysClr")?.Attribute("lastClr")?.Value;
            if (v != null) t.Colors[c.Name.LocalName] = v.ToUpperInvariant() + "FF";
        }
        t.Major = (string?)d.Descendants(Ns.A + "majorFont").FirstOrDefault()?.Element(Ns.A + "latin")?.Attribute("typeface") ?? t.Major;
        t.Minor = (string?)d.Descendants(Ns.A + "minorFont").FirstOrDefault()?.Element(Ns.A + "latin")?.Attribute("typeface") ?? t.Minor;
        return t;
    }
    public string Resolve(string scheme)
    {
        var map = scheme switch { "tx1" => "dk1", "bg1" => "lt1", "tx2" => "dk2", "bg2" => "lt2", _ => scheme };
        return Colors.TryGetValue(map, out var c) ? c : "000000FF";
    }
}
