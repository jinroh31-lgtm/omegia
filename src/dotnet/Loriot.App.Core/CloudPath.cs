namespace Loriot.App;

/// <summary>
/// L'hôte donne une adresse https comme nom complet d'une présentation ouverte dans un dossier OneDrive : conversion vers le
/// chemin local à partir des points de montage du service (F-204). Aucune requête réseau.
/// </summary>
public static class CloudPath
{
    public static string? Resolve(string fullName, IEnumerable<(string Url, string Mount)> mounts, Func<string, bool> exists)
    {
        if (!fullName.StartsWith("http", StringComparison.OrdinalIgnoreCase)) return Path.IsPathRooted(fullName) || fullName.Contains(":\\", StringComparison.Ordinal) ? fullName : null;
        var name = Uri.UnescapeDataString(fullName.Split('?')[0]);
        foreach (var (url, mount) in mounts.OrderByDescending(m => m.Url.Length))
        {
            var u = Uri.UnescapeDataString(url).TrimEnd('/');
            if (u.Length == 0 || !name.StartsWith(u + "/", StringComparison.OrdinalIgnoreCase)) continue;
            var parts = name[(u.Length + 1)..].Split('/');
            // Le préfixe distant peut contenir des dossiers de plus que le montage (bibliothèque partagée) : essais successifs.
            for (var skip = 0; skip < parts.Length; skip++)
            {
                var p = Path.Combine(new[] { mount }.Concat(parts.Skip(skip)).ToArray());
                if (exists(p)) return p;
            }
        }
        return null;
    }
}
