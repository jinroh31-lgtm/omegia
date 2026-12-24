// Formules des formes libres (ECMA-376 partie 1, §20.1.9.11).
using System.Globalization;
using System.Xml.Linq;
using static Loriot.Ooxml.Ns;

namespace Loriot.Ooxml;

internal static class Guides
{
    public const double Rad = Math.PI / 10800000;

    /// <summary>Valeur d'une coordonnée : nombre ou nom de guide, dans une forme de w × h.</summary>
    public static Func<string?, double> Of(XElement cust, double w, double h)
    {
        double ss = Math.Min(w, h); var v = new Dictionary<string, double>(StringComparer.Ordinal) { ["l"] = 0, ["t"] = 0, ["r"] = w, ["b"] = h, ["w"] = w, ["h"] = h, ["hc"] = w / 2, ["vc"] = h / 2, ["ss"] = ss, ["ls"] = Math.Max(w, h), ["cd2"] = 10800000, ["cd4"] = 5400000, ["cd8"] = 2700000, ["3cd4"] = 16200000, ["3cd8"] = 8100000, ["5cd8"] = 13500000, ["7cd8"] = 18900000 };
        foreach (var i in new[] { 2, 3, 4, 5, 6, 8, 10, 12, 16, 32 }) { v["wd" + i] = w / i; v["hd" + i] = h / i; v["ssd" + i] = ss / i; }
        double Get(string? k) => k == null ? 0 : v.TryGetValue(k, out var q) ? q : double.TryParse(k, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && double.IsFinite(d) ? d : 0;
        foreach (var gd in new[] { "avLst", "gdLst" }.SelectMany(l => cust.Element(A + l)?.Elements(A + "gd") ?? Enumerable.Empty<XElement>()))
        {
            var f = ((string?)gd.Attribute("fmla") ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries); if (f.Length < 2 || (string?)gd.Attribute("name") is not { } name) continue;
            double At(int i) => i < f.Length ? Get(f[i]) : 0; double x = At(1), y = At(2), z = At(3), r = Calc(f[0], x, y, z); v[name] = double.IsFinite(r) ? r : 0;
        }
        return Get;
    }

    private static double Calc(string op, double x, double y, double z) => op switch
    {
        "val" => x, "*/" => z != 0 ? x * y / z : 0, "+-" => x + y - z, "+/" => z != 0 ? (x + y) / z : 0, "?:" => x > 0 ? y : z, "abs" => Math.Abs(x), "max" => Math.Max(x, y), "min" => Math.Min(x, y),
        "mod" => Math.Sqrt(x * x + y * y + z * z), "pin" => y < x ? x : y > z ? z : y, "sqrt" => Math.Sqrt(Math.Max(0, x)), "sin" => x * Math.Sin(y * Rad), "cos" => x * Math.Cos(y * Rad), "tan" => x * Math.Tan(y * Rad),
        "at2" => Math.Atan2(y, x) / Rad, "cat2" => x * Math.Cos(Math.Atan2(z, y)), "sat2" => x * Math.Sin(Math.Atan2(z, y)), _ => 0,
    };
}
