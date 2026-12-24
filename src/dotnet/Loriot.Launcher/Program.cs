using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;

namespace Loriot.Launcher
{
    /// <summary>
    /// Module emballé (F-152) : ce programme porte à sa suite le module en ZIP, puis sa longueur (8 octets) et « OMEGIA01 ».
    /// Il l'extrait dans le dossier temporaire de l'utilisateur et l'ouvre dans une fenêtre d'Edge, ou dans le navigateur par défaut.
    /// </summary>
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            var fr = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "fr";
            try
            {
                var page = Path.Combine(Unpack(), "index.html"); if (args.Contains("--verifier")) { Console.WriteLine(page); return 0; }
                var url = new Uri(page).AbsoluteUri; var edge = Edge();
                if (edge != null) Process.Start(new ProcessStartInfo(edge, "--app=\"" + url + "\" --no-first-run") { UseShellExecute = false }); else Process.Start(new ProcessStartInfo(page) { UseShellExecute = true });
                return 0;
            }
            catch (Exception e)
            {
                MessageBox.Show((fr ? "Ce module n'a pas pu s'ouvrir. Le fichier est peut-être incomplet, ou le disque plein.\n\n" : "This module could not be opened. The file may be incomplete, or the disk full.\n\n") + e.Message, "Module", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1;
            }
        }
        private static string Edge()
        {
            foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) }) { var f = Path.Combine(root, "Microsoft", "Edge", "Application", "msedge.exe"); if (File.Exists(f)) return f; }
            return null;
        }
        private static string Unpack()
        {
            using (var f = File.OpenRead(System.Reflection.Assembly.GetExecutingAssembly().Location))
            {
                var tail = new byte[16]; f.Seek(-16, SeekOrigin.End); if (f.Read(tail, 0, 16) != 16 || Encoding.ASCII.GetString(tail, 8, 8) != "OMEGIA01") throw new InvalidDataException("module absent");
                var len = BitConverter.ToInt64(tail, 0); if (len <= 0 || len > f.Length - 16) throw new InvalidDataException("longueur"); f.Seek(-16 - len, SeekOrigin.End); var zip = new byte[len]; for (var n = 0; n < len;) { var k = f.Read(zip, n, (int)Math.Min(1 << 20, len - n)); if (k <= 0) throw new EndOfStreamException(); n += k; }
                string id; using (var h = SHA256.Create()) id = BitConverter.ToString(h.ComputeHash(zip)).Replace("-", "").Substring(0, 16).ToLowerInvariant();
                var root = Path.Combine(Path.GetTempPath(), "module-" + id); var ready = Path.Combine(root, ".pret"); if (File.Exists(ready)) return root;
                if (Directory.Exists(root)) Directory.Delete(root, true); Directory.CreateDirectory(root); var top = Path.GetFullPath(root) + Path.DirectorySeparatorChar;
                using (var z = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read)) foreach (var e in z.Entries)
                {
                    var to = Path.GetFullPath(Path.Combine(root, e.FullName)); if (!to.StartsWith(top, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("chemin"); if (e.FullName.EndsWith("/")) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(to)); using (var i = e.Open()) using (var o = File.Create(to)) i.CopyTo(o);
                }
                File.WriteAllText(ready, ""); return root;
            }
        }
    }
}
