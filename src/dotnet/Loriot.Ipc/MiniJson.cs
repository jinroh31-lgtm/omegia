using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Loriot.Ipc
{
    /// <summary>
    /// Lecteur/écrivain JSON minimal (RFC 8259), sans dépendance, partagé par le complément net48 et l'application.
    /// Représentation : objet = <see cref="JsonObj"/> (ordre d'insertion conservé), tableau = List&lt;object?&gt;,
    /// chaîne = string, nombre = double, booléen = bool, null = null.
    /// </summary>
    public static class MiniJson
    {
        public const int MaxDepth = 64;

        public static object? Parse(string text)
        {
            if (text == null) throw new ArgumentNullException(nameof(text));
            var p = new Parser(text);
            p.SkipWs();
            var v = p.ReadValue(0);
            p.SkipWs();
            if (!p.End) throw new FormatException("JSON : contenu inattendu après la valeur, position " + p.Pos);
            return v;
        }

        public static string Serialize(object? value)
        {
            var sb = new StringBuilder();
            Write(sb, value, 0);
            return sb.ToString();
        }

        private static void Write(StringBuilder sb, object? v, int depth)
        {
            if (depth > MaxDepth) throw new FormatException("JSON : profondeur maximale dépassée");
            switch (v)
            {
                case null: sb.Append("null"); break;
                case bool b: sb.Append(b ? "true" : "false"); break;
                case string s: WriteString(sb, s); break;
                case double d: WriteNumber(sb, d); break;
                case float f: WriteNumber(sb, f); break;
                case int i: sb.Append(i.ToString(CultureInfo.InvariantCulture)); break;
                case long l: sb.Append(l.ToString(CultureInfo.InvariantCulture)); break;
                case uint ui: sb.Append(ui.ToString(CultureInfo.InvariantCulture)); break;
                case JsonObj o:
                    sb.Append('{');
                    var first = true;
                    foreach (var kv in o)
                    {
                        if (!first) sb.Append(',');
                        first = false;
                        WriteString(sb, kv.Key);
                        sb.Append(':');
                        Write(sb, kv.Value, depth + 1);
                    }
                    sb.Append('}');
                    break;
                case System.Collections.IEnumerable e:
                    sb.Append('[');
                    var f2 = true;
                    foreach (var item in e)
                    {
                        if (!f2) sb.Append(',');
                        f2 = false;
                        Write(sb, item, depth + 1);
                    }
                    sb.Append(']');
                    break;
                default: throw new FormatException("JSON : type non pris en charge " + v.GetType().Name);
            }
        }

        private static void WriteNumber(StringBuilder sb, double d)
        {
            if (double.IsNaN(d) || double.IsInfinity(d)) throw new FormatException("JSON : nombre non fini");
            if (Math.Abs(d) < 9.007199254740992E15 && Math.Floor(d) == d) sb.Append(((long)d).ToString(CultureInfo.InvariantCulture));
            else sb.Append(d.ToString("R", CultureInfo.InvariantCulture));
        }

        public static void WriteString(StringBuilder sb, string s)
        {
            sb.Append('"');
            foreach (var c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    default:
                        // U+2028/U+2029 échappés : la chaîne reste insérable dans un script.
                        if (c < 0x20 || c == '\u2028' || c == '\u2029')
                            sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
        }

        private sealed class Parser
        {
            private readonly string _s;
            public int Pos;
            public Parser(string s) { _s = s; }
            public bool End => Pos >= _s.Length;

            public void SkipWs()
            {
                while (Pos < _s.Length && (_s[Pos] == ' ' || _s[Pos] == '\t' || _s[Pos] == '\n' || _s[Pos] == '\r')) Pos++;
            }

            private char Peek() => Pos < _s.Length ? _s[Pos] : '\0';

            private void Expect(char c)
            {
                if (Peek() != c) throw new FormatException("JSON : « " + c + " » attendu, position " + Pos);
                Pos++;
            }

            public object? ReadValue(int depth)
            {
                if (depth > MaxDepth) throw new FormatException("JSON : profondeur maximale dépassée");
                SkipWs();
                var c = Peek();
                switch (c)
                {
                    case '{': return ReadObject(depth);
                    case '[': return ReadArray(depth);
                    case '"': return ReadString();
                    case 't': Lit("true"); return true;
                    case 'f': Lit("false"); return false;
                    case 'n': Lit("null"); return null;
                    default:
                        if (c == '-' || (c >= '0' && c <= '9')) return ReadNumber();
                        throw new FormatException("JSON : valeur attendue, position " + Pos);
                }
            }

            private void Lit(string lit)
            {
                if (string.CompareOrdinal(_s, Pos, lit, 0, lit.Length) != 0) throw new FormatException("JSON : littéral invalide, position " + Pos);
                Pos += lit.Length;
            }

            private JsonObj ReadObject(int depth)
            {
                Expect('{');
                var o = new JsonObj();
                SkipWs();
                if (Peek() == '}') { Pos++; return o; }
                while (true)
                {
                    SkipWs();
                    var k = ReadString();
                    SkipWs();
                    Expect(':');
                    var v = ReadValue(depth + 1);
                    o[k] = v;
                    SkipWs();
                    if (Peek() == ',') { Pos++; continue; }
                    Expect('}');
                    return o;
                }
            }

            private List<object?> ReadArray(int depth)
            {
                Expect('[');
                var a = new List<object?>();
                SkipWs();
                if (Peek() == ']') { Pos++; return a; }
                while (true)
                {
                    a.Add(ReadValue(depth + 1));
                    SkipWs();
                    if (Peek() == ',') { Pos++; continue; }
                    Expect(']');
                    return a;
                }
            }

            private string ReadString()
            {
                Expect('"');
                var sb = new StringBuilder();
                while (true)
                {
                    if (End) throw new FormatException("JSON : chaîne non terminée");
                    var c = _s[Pos++];
                    if (c == '"') return sb.ToString();
                    if (c < 0x20) throw new FormatException("JSON : caractère de contrôle dans une chaîne, position " + Pos);
                    if (c != '\\') { sb.Append(c); continue; }
                    if (End) throw new FormatException("JSON : échappement incomplet");
                    var e = _s[Pos++];
                    switch (e)
                    {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u':
                            if (Pos + 4 > _s.Length) throw new FormatException("JSON : \\u incomplet");
                            sb.Append((char)int.Parse(_s.Substring(Pos, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                            Pos += 4;
                            break;
                        default: throw new FormatException("JSON : échappement inconnu, position " + Pos);
                    }
                }
            }

            private double ReadNumber()
            {
                var start = Pos;
                if (Peek() == '-') Pos++;
                while (!End && "0123456789+-.eE".IndexOf(_s[Pos]) >= 0) Pos++;
                var tok = _s.Substring(start, Pos - start);
                if (!double.TryParse(tok, NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                    throw new FormatException("JSON : nombre invalide « " + tok + " »");
                return d;
            }
        }
    }

    /// <summary>Objet JSON à ordre d'insertion conservé (sérialisation stable).</summary>
    public sealed class JsonObj : IEnumerable<KeyValuePair<string, object?>>
    {
        private readonly List<string> _keys = new List<string>();
        private readonly Dictionary<string, object?> _map = new Dictionary<string, object?>(StringComparer.Ordinal);

        public object? this[string key]
        {
            get => _map.TryGetValue(key, out var v) ? v : null;
            set
            {
                if (!_map.ContainsKey(key)) _keys.Add(key);
                _map[key] = value;
            }
        }

        public bool Has(string key) => _map.ContainsKey(key);
        public int Count => _keys.Count;

        public string? Str(string key) => this[key] as string;
        public bool? Bool(string key) => this[key] is bool b ? b : (bool?)null;
        public long? Long(string key) => this[key] is double d ? (long)d : (long?)null;
        public int? Int(string key) => this[key] is double d ? (int)d : (int?)null;
        public JsonObj? Obj(string key) => this[key] as JsonObj;
        public List<object?>? Arr(string key) => this[key] as List<object?>;

        public JsonObj Set(string key, object? value) { this[key] = value; return this; }

        /// <summary>N'écrit la clé que si la valeur n'est pas nulle (messages compacts).</summary>
        public JsonObj SetIf(string key, object? value) { if (value != null) this[key] = value; return this; }

        public IEnumerator<KeyValuePair<string, object?>> GetEnumerator()
        {
            foreach (var k in _keys) yield return new KeyValuePair<string, object?>(k, _map[k]);
        }

        System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
    }
}
