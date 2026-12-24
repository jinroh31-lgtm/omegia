using System.Security.Cryptography;
using System.Text;

namespace Loriot.Ipc
{
    /// <summary>
    /// Nom du canal : « loriot-&lt;16 hex du SHA-256 du SID&gt; » (architecture §1.3).
    /// Jamais string.GetHashCode (aléatoire en .NET 8, différent en net48).
    /// </summary>
    public static class PipeNaming
    {
        public const string Prefix = "loriot-";

        public static string ForSid(string sid)
        {
            using (var sha = SHA256.Create())
            {
                var h = sha.ComputeHash(Encoding.UTF8.GetBytes(sid));
                var sb = new StringBuilder(Prefix, Prefix.Length + 16);
                for (var i = 0; i < 8; i++) sb.Append(h[i].ToString("x2", System.Globalization.CultureInfo.InvariantCulture));
                return sb.ToString();
            }
        }
    }
}
