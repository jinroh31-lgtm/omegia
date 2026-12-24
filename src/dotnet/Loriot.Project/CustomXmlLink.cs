using System.IO.Compression;
using System.Xml;
using System.Xml.Linq;

namespace Loriot.Project;

/// <summary>
/// Lien présentation ↔ projet (F-183) : partie XML personnalisée conforme OOXML portant l'identifiant du projet.
/// L'écriture passe par l'hôte (IHostWrites.WriteCustomXmlPart) ; ici : contenu de la partie et lecture d'un .pptx.
/// </summary>
public static class CustomXmlLink
{
    public const string Namespace = "urn:loriot:project:1";
    public const long MaxPartBytes = 64 * 1024;

    public static string BuildPart(string projectId, string dataFolderName) =>
        new XDocument(new XElement(XName.Get("project", Namespace),
            new XAttribute(XNamespace.Xmlns + "eapsilon", Namespace),
            new XAttribute("id", projectId), new XAttribute("dataFolder", dataFolderName))).ToString(SaveOptions.DisableFormatting);

    /// <summary>
    /// Lit l'identifiant de projet d'un .pptx sans rapatrier un fichier dématérialisé (jury T-9) :
    /// fichier « en ligne seulement » ou hors ligne ⇒ null sans ouverture ; lecture limitée au répertoire central et à customXml/.
    /// </summary>
    public static string? ReadProjectId(string pptx, IFileAttributesProbe probe)
    {
        if (SyncAwareness.Classify(probe.Get(pptx)) != SyncState.Local) return null;
        try
        {
            using var zip = ZipFile.OpenRead(pptx);
            foreach (var e in zip.Entries)
            {
                if (!e.FullName.StartsWith("customXml/item", StringComparison.OrdinalIgnoreCase) || !e.FullName.EndsWith(".xml", StringComparison.OrdinalIgnoreCase)) continue;
                if (e.FullName.Contains("Props", StringComparison.OrdinalIgnoreCase) || e.Length > MaxPartBytes) continue;
                using var s = e.Open();
                using var r = XmlReader.Create(s, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = MaxPartBytes });
                try
                {
                    var doc = XDocument.Load(r);
                    if (doc.Root?.Name == XName.Get("project", Namespace)) return (string?)doc.Root.Attribute("id");
                }
                catch (XmlException) { }
            }
        }
        catch (Exception e) when (e is IOException or InvalidDataException or UnauthorizedAccessException) { }
        return null;
    }

    /// <summary>Recherche bornée des présentations portant un identifiant (dossiers donnés, non récursif, fichiers locaux seulement).</summary>
    public static IReadOnlyList<string> FindPresentations(IEnumerable<string> dirs, string projectId, IFileAttributesProbe probe, int maxFiles = 200)
    {
        var res = new List<string>();
        var seen = 0;
        foreach (var d in dirs.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (!Directory.Exists(d)) continue;
            foreach (var f in Directory.EnumerateFiles(d, "*.pptx"))
            {
                if (++seen > maxFiles) return res;
                if (ReadProjectId(f, probe) == projectId) res.Add(f);
            }
        }
        return res;
    }
}
