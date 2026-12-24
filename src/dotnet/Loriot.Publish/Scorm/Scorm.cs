using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using System.Xml.Schema;

namespace Loriot.Publish.Scorm;

public enum LmsTarget { None, Scorm12, Scorm2004Second, Scorm2004Third, Scorm2004Fourth, Xapi, Cmi5, Aicc }

public sealed record ScormMetadata(string Identifier, string CourseTitle, string LessonTitle, string Description, IReadOnlyList<string> Keywords, string Lang);

/// <summary>Description des paquets xAPI (tincan.xml) et cmi5 (cmi5.xml) — F-148. Identifiants stables d'une publication à l'autre.</summary>
public static class ActivityPackage
{
    public static bool Is(LmsTarget t) => t is LmsTarget.Xapi or LmsTarget.Cmi5;
    /// <summary>Identifiant d'activité : IRI non résoluble, dérivé du projet seul (aucun domaine imposé).</summary>
    public static string ActivityId(string projectId) => "urn:omegia:" + projectId.ToLowerInvariant();

    public static (string Name, XDocument Doc) Build(LmsTarget t, ScormMetadata m, string activity, bool graded)
    {
        XAttribute L() => new("lang", m.Lang); var desc = m.Description.Length > 0 ? m.Description : m.CourseTitle;
        if (t == LmsTarget.Cmi5)
        {
            XNamespace n = "https://w3id.org/xapi/profiles/cmi5/v1/CourseStructure.xsd";
            XElement S(string tag, string text) => new(n + tag, new XElement(n + "langstring", L(), text));
            return ("cmi5.xml", new XDocument(new XDeclaration("1.0", "utf-8", null), new XElement(n + "courseStructure",
                new XElement(n + "course", new XAttribute("id", activity + ":cours"), S("title", m.CourseTitle), S("description", desc)),
                new XElement(n + "au", new XAttribute("id", activity), new XAttribute("moveOn", graded ? "CompletedAndPassed" : "Completed"), new XAttribute("launchMethod", "AnyWindow"),
                    S("title", m.LessonTitle), S("description", desc), new XElement(n + "url", "index.html")))));
        }
        XNamespace tc = "http://projecttincan.com/tincan.xsd";
        return ("tincan.xml", new XDocument(new XDeclaration("1.0", "utf-8", null), new XElement(tc + "tincan", new XElement(tc + "activities",
            new XElement(tc + "activity", new XAttribute("id", activity), new XAttribute("type", "http://adlnet.gov/expapi/activities/course"),
                new XElement(tc + "name", L(), m.CourseTitle), new XElement(tc + "description", L(), desc), new XElement(tc + "launch", L(), "index.html"))))));
    }
}

/// <summary>Fichiers descriptifs d'un paquet AICC, niveau 1 (F-149) : cours, unité, description, structure.</summary>
public static class AiccPackage
{
    private static string Q(string s) => "\"" + s.Replace('"', '\'').ReplaceLineEndings(" ") + "\""; private static byte[] B(params string[] l) => new UTF8Encoding(false).GetBytes(string.Join("\r\n", l) + "\r\n");
    public static IEnumerable<(string Name, byte[] Bytes)> Files(ScormMetadata m, string tool)
    {
        static string L(string s) => s.ReplaceLineEndings(" ").Trim(); var desc = m.Description.Length > 0 ? m.Description : m.CourseTitle;
        yield return ("course.crs", B("[Course]", "Course_Creator=" + tool, "Course_ID=" + L(m.Identifier), "Course_System=" + tool, "Course_Title=" + L(m.CourseTitle), "Level=1", "Max_Fields_CST=2", "Max_Fields_ORT=0", "Total_AUs=1", "Total_Blocks=0", "Total_Complex_Objectives=0", "Total_Objectives=0", "Version=4.0", "[Course_Behavior]", "Max_Normal=99", "[Course_Description]", L(desc)));
        yield return ("course.au", B("\"System_ID\",\"Type\",\"Command_Line\",\"File_Name\",\"Max_Score\",\"Mastery_Score\",\"Max_Time_Allowed\",\"Time_Limit_Action\",\"System_Vendor\",\"Core_Vendor\",\"Web_Launch\",\"AU_Password\"", string.Join(",", new[] { "A1", "Lesson", "", "index.html", "100", "", "", "", tool, "", "", "" }.Select(Q))));
        yield return ("course.des", B("\"System_ID\",\"Developer_ID\",\"Title\",\"Description\"", string.Join(",", new[] { "A1", L(m.Identifier), L(m.LessonTitle), L(desc) }.Select(Q))));
        yield return ("course.cst", B("\"Block\",\"Member\"", "\"ROOT\",\"A1\""));
    }
}

/// <summary>Manifestes SCORM 1.2 et 2004 (2e, 3e, 4e éditions) — F-145.</summary>
public static class ScormManifest
{
    public static readonly XNamespace Xsi = "http://www.w3.org/2001/XMLSchema-instance";

    public static bool Is2004(LmsTarget t) => t is LmsTarget.Scorm2004Second or LmsTarget.Scorm2004Third or LmsTarget.Scorm2004Fourth;

    /// <summary>Identifiant conforme à xs:ID (NCName) : corrigé et signalé si besoin (cas limite F-145).</summary>
    /// <summary>Adresse d'un fichier du paquet : espaces et accents échappés, comme le demande la norme.</summary>
    private static string Href(string path) => string.Join('/', path.Split('/').Select(Uri.EscapeDataString));
    public static string SanitizeId(string raw, out bool changed)
    {
        var s = Regex.Replace(raw.Normalize(NormalizationForm.FormD), @"\p{Mn}", "");
        s = Regex.Replace(s, @"[^A-Za-z0-9._-]", "-");
        if (s.Length == 0 || !(char.IsLetter(s[0]) || s[0] == '_')) s = "OMEG-" + s;
        changed = s != raw;
        return s;
    }

    public static XDocument Build(LmsTarget target, ScormMetadata meta, IEnumerable<string> files, string launch = "index.html", string? metadataFile = null)
    {
        var id = SanitizeId(meta.Identifier, out _);
        var fileEls = files.Where(f => f != "imsmanifest.xml" && !f.EndsWith(".xsd", StringComparison.Ordinal) && !f.EndsWith(".dtd", StringComparison.Ordinal))
                           .OrderBy(f => f, StringComparer.Ordinal).ToList();
        if (target == LmsTarget.Scorm12)
        {
            XNamespace ns = "http://www.imsproject.org/xsd/imscp_rootv1p1p2";
            XNamespace adlcp = "http://www.adlnet.org/xsd/adlcp_rootv1p2";
            XNamespace md = "http://www.imsglobal.org/xsd/imsmd_rootv1p2p1";
            XElement Lang(string tag, string text) => new(md + tag, new XElement(md + "langstring", new XAttribute(XNamespace.Xml + "lang", meta.Lang), text));
            var general = new XElement(md + "general", Lang("title", meta.CourseTitle));
            if (meta.Description.Length > 0) general.Add(Lang("description", meta.Description));
            foreach (var k in meta.Keywords.Where(k => k.Length > 0)) general.Add(Lang("keyword", k));
            return new XDocument(new XDeclaration("1.0", "UTF-8", null),
                new XElement(ns + "manifest",
                    new XAttribute("identifier", id), new XAttribute("version", "1.0"),
                    new XAttribute(XNamespace.Xmlns + "adlcp", adlcp), new XAttribute(XNamespace.Xmlns + "imsmd", md), new XAttribute(XNamespace.Xmlns + "xsi", Xsi),
                    new XAttribute(Xsi + "schemaLocation", "http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd"),
                    new XElement(ns + "metadata", new XElement(ns + "schema", "ADL SCORM"), new XElement(ns + "schemaversion", "1.2"), new XElement(md + "lom", general)),
                    new XElement(ns + "organizations", new XAttribute("default", "ORG-1"),
                        new XElement(ns + "organization", new XAttribute("identifier", "ORG-1"),
                            new XElement(ns + "title", meta.CourseTitle),
                            new XElement(ns + "item", new XAttribute("identifier", "ITEM-1"), new XAttribute("identifierref", "RES-1"), new XAttribute("isvisible", "true"),
                                new XElement(ns + "title", meta.LessonTitle)))),
                    new XElement(ns + "resources",
                        new XElement(ns + "resource", new XAttribute("identifier", "RES-1"), new XAttribute("type", "webcontent"),
                            new XAttribute(adlcp + "scormtype", "sco"), new XAttribute("href", launch),
                            fileEls.Select(f => new XElement(ns + "file", new XAttribute("href", Href(f))))))));
        }
        XNamespace cp = "http://www.imsglobal.org/xsd/imscp_v1p1";
        XNamespace a3 = "http://www.adlnet.org/xsd/adlcp_v1p3";
        XNamespace seq = "http://www.adlnet.org/xsd/adlseq_v1p3";
        XNamespace nav = "http://www.adlnet.org/xsd/adlnav_v1p3";
        XNamespace ss = "http://www.imsglobal.org/xsd/imsss";
        var version = target switch { LmsTarget.Scorm2004Second => "CAM 1.3", LmsTarget.Scorm2004Third => "2004 3rd Edition", _ => "2004 4th Edition" };
        var metadata = new XElement(cp + "metadata", new XElement(cp + "schema", "ADL SCORM"), new XElement(cp + "schemaversion", version));
        if (metadataFile != null) metadata.Add(new XElement(a3 + "location", metadataFile));
        return new XDocument(new XDeclaration("1.0", "UTF-8", null),
            new XElement(cp + "manifest",
                new XAttribute("identifier", id), new XAttribute("version", "1"),
                new XAttribute(XNamespace.Xmlns + "adlcp", a3), new XAttribute(XNamespace.Xmlns + "adlseq", seq), new XAttribute(XNamespace.Xmlns + "adlnav", nav),
                new XAttribute(XNamespace.Xmlns + "imsss", ss), new XAttribute(XNamespace.Xmlns + "xsi", Xsi),
                new XAttribute(Xsi + "schemaLocation", "http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd"),
                metadata,
                new XElement(cp + "organizations", new XAttribute("default", "ORG-1"),
                    new XElement(cp + "organization", new XAttribute("identifier", "ORG-1"),
                        new XElement(cp + "title", meta.CourseTitle),
                        new XElement(cp + "item", new XAttribute("identifier", "ITEM-1"), new XAttribute("identifierref", "RES-1"),
                            new XElement(cp + "title", meta.LessonTitle)),
                        // Achèvement et réussite rapportés par le contenu (pas de règle de séquencement imposée).
                        new XElement(ss + "sequencing",
                            new XElement(ss + "controlMode", new XAttribute("choice", "true"), new XAttribute("flow", "true"))))),
                new XElement(cp + "resources",
                    new XElement(cp + "resource", new XAttribute("identifier", "RES-1"), new XAttribute("type", "webcontent"),
                        new XAttribute(a3 + "scormType", "sco"), new XAttribute("href", launch),
                        fileEls.Select(f => new XElement(cp + "file", new XAttribute("href", Href(f))))))));
    }

    /// <summary>Métadonnées LOM du cours (SCORM 2004, référencées par adlcp:location).</summary>
    public static XDocument Lom(ScormMetadata meta)
    {
        XNamespace lom = "http://ltsc.ieee.org/xsd/LOM";
        XElement Str(string tag, string text) => new(lom + tag, new XElement(lom + "string", new XAttribute("language", meta.Lang), text));
        var general = new XElement(lom + "general",
            new XElement(lom + "identifier", new XElement(lom + "catalog", "omegia"), new XElement(lom + "entry", meta.Identifier)),
            Str("title", meta.CourseTitle), new XElement(lom + "language", meta.Lang));
        if (meta.Description.Length > 0) general.Add(Str("description", meta.Description));
        foreach (var k in meta.Keywords.Where(k => k.Length > 0)) general.Add(Str("keyword", k));
        return new XDocument(new XDeclaration("1.0", "UTF-8", null), new XElement(lom + "lom", general));
    }

    public static string SchemaFolder(LmsTarget t) => t switch
    {
        LmsTarget.Scorm12 => "scorm12",
        LmsTarget.Scorm2004Fourth => "scorm2004-4",
        _ => "scorm2004-3", // 2e et 3e éditions : mêmes espaces de noms (CAM 1.3)
    };

    /// <summary>Schémas à placer à la racine du paquet : (nom, contenu).</summary>
    public static IEnumerable<(string Name, byte[] Bytes)> SchemaFiles(LmsTarget t)
    {
        var asm = typeof(ScormManifest).Assembly;
        var prefix = "schemas/" + SchemaFolder(t) + "/";
        foreach (var n in asm.GetManifestResourceNames().Where(n => n.StartsWith(prefix, StringComparison.Ordinal)).OrderBy(n => n, StringComparer.Ordinal))
        {
            using var s = asm.GetManifestResourceStream(n)!;
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            yield return (n[prefix.Length..], ms.ToArray());
        }
    }
}

/// <summary>
/// Validateur de manifeste : schémas XSD ADL/IMS (incorporés, aucune requête réseau) + règles de paquet
/// (fichiers référencés présents, point d'entrée, identifiants). Utilisé par les tests et par F-209 (« manifeste invalide »).
/// </summary>
public static class ScormValidator
{
    public static List<string> Validate(string packageDir, LmsTarget target)
    {
        var errors = new List<string>();
        var manifestPath = Path.Combine(packageDir, "imsmanifest.xml");
        if (!File.Exists(manifestPath)) { errors.Add("imsmanifest.xml absent de la racine du paquet"); return errors; }
        var set = new XmlSchemaSet { XmlResolver = new EmbeddedResolver(ScormManifest.SchemaFolder(target)) };
        // Le schéma IMS MD 1.2.1 (fourni par la norme) enfreint la règle d'attribution unique des particules ; les
        // validateurs stricts le signalent à la compilation. Ce défaut du schéma lui-même n'est pas une erreur du manifeste.
        set.ValidationEventHandler += (_, e) => { if (!e.Message.Contains("content model to become ambiguous", StringComparison.Ordinal)) errors.Add("schéma : " + e.Message); };
        var roots = target == LmsTarget.Scorm12
            ? new[] { "imscp_rootv1p1p2.xsd", "adlcp_rootv1p2.xsd", "imsmd_rootv1p2p1.xsd" }
            : new[] { "imscp_v1p1.xsd", "adlcp_v1p3.xsd", "adlseq_v1p3.xsd", "adlnav_v1p3.xsd", "imsss_v1p0.xsd" };
        foreach (var r in roots)
        {
            using var reader = XmlReader.Create(new EmbeddedResolver(ScormManifest.SchemaFolder(target)).Open(r),
                new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null }, "omegia-schema:///" + r);
            set.Add(null, reader);
        }
        set.Compile();
        var settings = new XmlReaderSettings { ValidationType = ValidationType.Schema, Schemas = set, DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null };
        settings.ValidationFlags |= XmlSchemaValidationFlags.ReportValidationWarnings;
        settings.ValidationEventHandler += (_, e) => errors.Add($"manifeste ({e.Exception?.LineNumber}:{e.Exception?.LinePosition}) : {e.Message}");
        XDocument doc;
        using (var r = XmlReader.Create(manifestPath, settings))
        {
            try { while (r.Read()) { } }
            catch (XmlException ex) { errors.Add("XML mal formé : " + ex.Message); return errors; }
        }
        doc = XDocument.Load(manifestPath);
        foreach (var f in doc.Descendants().Where(e => e.Name.LocalName == "file"))
        {
            var href = Uri.UnescapeDataString((string?)f.Attribute("href") ?? "");
            if (!File.Exists(Path.Combine(packageDir, href.Replace('/', Path.DirectorySeparatorChar)))) errors.Add("fichier référencé absent : " + href);
        }
        foreach (var res in doc.Descendants().Where(e => e.Name.LocalName == "resource"))
        {
            var href = (string?)res.Attribute("href");
            if (href != null && !File.Exists(Path.Combine(packageDir, href))) errors.Add("point d'entrée absent : " + href);
        }
        var version = doc.Descendants().FirstOrDefault(e => e.Name.LocalName == "schemaversion")?.Value;
        var expected = target switch { LmsTarget.Scorm12 => "1.2", LmsTarget.Scorm2004Second => "CAM 1.3", LmsTarget.Scorm2004Third => "2004 3rd Edition", _ => "2004 4th Edition" };
        if (version != expected) errors.Add($"schemaversion « {version} » au lieu de « {expected} »");
        return errors;
    }

    /// <summary>Résout les schémas importés vers les ressources incorporées (jamais le réseau).</summary>
    private sealed class EmbeddedResolver : XmlResolver
    {
        private readonly string _folder;
        public EmbeddedResolver(string folder) { _folder = folder; }
        public Stream Open(string name)
        {
            var asm = typeof(ScormValidator).Assembly;
            // ims_xml.xsd (IMS, 2001) redéclare l'espace de noms « xml » comme espace par défaut, ce que le lecteur .NET
            // refuse : pour la seule validation, on lui substitue xml.xsd du W3C (mêmes attributs lang/base). Le paquet
            // livré garde le fichier d'origine.
            if (name == "ims_xml.xsd") return asm.GetManifestResourceStream("schemas/scorm2004-4/xml.xsd")!;
            var s = asm.GetManifestResourceStream("schemas/" + _folder + "/" + name);
            if (s != null && name == "imsmd_rootv1p2p1.xsd")
            {
                // Correction usuelle du défaut d'attribution unique : jokers « ##any » restreints à « ##other ».
                using var r = new StreamReader(s);
                return new MemoryStream(System.Text.Encoding.UTF8.GetBytes(r.ReadToEnd().Replace("namespace=\"##any\"", "namespace=\"##other\"", StringComparison.Ordinal)));
            }
            return s ?? throw new FileNotFoundException("schéma non incorporé : " + name);
        }
        public override object? GetEntity(Uri absoluteUri, string? role, Type? ofObjectToReturn) => Open(Path.GetFileName(absoluteUri.AbsolutePath));
        public override Uri ResolveUri(Uri? baseUri, string? relativeUri) => new("omegia-schema:///" + Path.GetFileName(relativeUri ?? ""));
    }
}
