using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Loriot.Ipc
{
    /// <summary>
    /// Trames du canal (IF-2) : longueur sur 4 octets petit-boutiste + JSON UTF-8 (JSON-RPC 2.0).
    /// </summary>
    public static class Framing
    {
        /// <summary>Taille maximale d'une trame : protège l'hôte et l'application d'un message aberrant.</summary>
        public const int MaxFrameBytes = 4 * 1024 * 1024;

        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

        public static byte[] Encode(string json)
        {
            var body = Utf8.GetBytes(json);
            if (body.Length > MaxFrameBytes) throw new InvalidDataException("Trame trop grande : " + body.Length + " octets");
            var frame = new byte[4 + body.Length];
            frame[0] = (byte)body.Length;
            frame[1] = (byte)(body.Length >> 8);
            frame[2] = (byte)(body.Length >> 16);
            frame[3] = (byte)(body.Length >> 24);
            Buffer.BlockCopy(body, 0, frame, 4, body.Length);
            return frame;
        }

        public static void Write(Stream s, string json)
        {
            var f = Encode(json);
            s.Write(f, 0, f.Length);
            s.Flush();
        }

        public static async Task WriteAsync(Stream s, string json, CancellationToken ct)
        {
            var f = Encode(json);
            await s.WriteAsync(f, 0, f.Length, ct).ConfigureAwait(false);
            await s.FlushAsync(ct).ConfigureAwait(false);
        }

        /// <summary>Lit une trame ; renvoie null si le flux est fermé proprement entre deux trames.</summary>
        public static string? Read(Stream s)
        {
            var len = new byte[4];
            if (!ReadExactly(s, len, 4, allowEofAtStart: true)) return null;
            var n = len[0] | (len[1] << 8) | (len[2] << 16) | (len[3] << 24);
            if (n < 0 || n > MaxFrameBytes) throw new InvalidDataException("Longueur de trame invalide : " + n);
            var body = new byte[n];
            ReadExactly(s, body, n, allowEofAtStart: false);
            return Utf8.GetString(body);
        }

        public static async Task<string?> ReadAsync(Stream s, CancellationToken ct)
        {
            var len = new byte[4];
            if (!await ReadExactlyAsync(s, len, 4, true, ct).ConfigureAwait(false)) return null;
            var n = len[0] | (len[1] << 8) | (len[2] << 16) | (len[3] << 24);
            if (n < 0 || n > MaxFrameBytes) throw new InvalidDataException("Longueur de trame invalide : " + n);
            var body = new byte[n];
            await ReadExactlyAsync(s, body, n, false, ct).ConfigureAwait(false);
            return Utf8.GetString(body);
        }

        private static bool ReadExactly(Stream s, byte[] buf, int n, bool allowEofAtStart)
        {
            var off = 0;
            while (off < n)
            {
                var r = s.Read(buf, off, n - off);
                if (r == 0)
                {
                    if (off == 0 && allowEofAtStart) return false;
                    throw new EndOfStreamException("Trame tronquée");
                }
                off += r;
            }
            return true;
        }

        private static async Task<bool> ReadExactlyAsync(Stream s, byte[] buf, int n, bool allowEofAtStart, CancellationToken ct)
        {
            var off = 0;
            while (off < n)
            {
                var r = await s.ReadAsync(buf, off, n - off, ct).ConfigureAwait(false);
                if (r == 0)
                {
                    if (off == 0 && allowEofAtStart) return false;
                    throw new EndOfStreamException("Trame tronquée");
                }
                off += r;
            }
            return true;
        }
    }
}
