using System;
using System.Collections.Generic;
using System.Globalization;

namespace Loriot.Ipc
{
    /// <summary>Version du contrat IF-2 (v1.2 : thèmes de contraste élevé clair/sombre, jury T-6 ; état « relance », jury T-7/I-3).</summary>
    public static class Protocol
    {
        public const string Version = "1.2";
    }

    public static class Methods
    {
        public const string HostHello = "host.hello";
        public const string HostEvent = "host.event";
        public const string UiCommand = "ui.command";
        public const string UiState = "ui.state";
        public const string AppPing = "app.ping";
    }

    public static class HostEventKinds
    {
        public const string PresentationOpened = "presentationOpened";
        public const string PresentationSaved = "presentationSaved";
        public const string PresentationClosing = "presentationClosing";
        public const string PresentationClosed = "presentationClosed";
        public const string PresentationNewSlide = "presentationNewSlide";
        public const string WindowActivated = "windowActivated";
        public const string SelectionChanged = "selectionChanged";
        public const string SlideShowBegin = "slideShowBegin";
        public const string SlideShowEnd = "slideShowEnd";

        public static readonly string[] All =
        {
            PresentationOpened, PresentationSaved, PresentationClosing, PresentationClosed, PresentationNewSlide,
            WindowActivated, SelectionChanged, SlideShowBegin, SlideShowEnd,
        };
    }

    /// <summary>Thème poussé au complément. v1.2 : deux variantes de contraste élevé (choix du jeu d'images monochrome).</summary>
    public static class Themes
    {
        public const string Light = "light";
        public const string Dark = "dark";
        public const string HighContrastLight = "highContrastLight";
        public const string HighContrastDark = "highContrastDark";

        /// <summary>Dossier d'images pré-rendues (design/out/ribbon/&lt;dossier&gt;).</summary>
        public static string ImageFolder(string theme)
        {
            switch (theme)
            {
                case Dark: return "sombre";
                case HighContrastLight: return "monochrome-clair";
                case HighContrastDark: return "monochrome-sombre";
                default: return "clair";
            }
        }
    }

    public static class RpcErrors
    {
        public const int ParseError = -32700;
        public const int InvalidRequest = -32600;
        public const int MethodNotFound = -32601;
        public const int InvalidParams = -32602;
        public const int InternalError = -32603;
        public const int Unauthorized = -32001;
        public const int HostBusy = -32002;
    }

    internal static class J
    {
        public static List<object?> Longs(IEnumerable<long>? v)
        {
            var l = new List<object?>();
            if (v != null) foreach (var x in v) l.Add((double)x);
            return l;
        }

        public static List<long> ToLongs(List<object?>? a)
        {
            var l = new List<long>();
            if (a != null) foreach (var x in a) if (x is double d) l.Add((long)d);
            return l;
        }

        public static List<object?> Strings(IEnumerable<string>? v)
        {
            var l = new List<object?>();
            if (v != null) foreach (var x in v) l.Add(x);
            return l;
        }

        public static List<string> ToStrings(List<object?>? a)
        {
            var l = new List<string>();
            if (a != null) foreach (var x in a) if (x is string s) l.Add(s);
            return l;
        }
    }

    /// <summary>complément → application : poignée de main.</summary>
    public sealed class HostHello
    {
        public int Pid;
        public long Hwnd;
        public string HostVersion = "";
        public string HostBuild = "";
        public int Bitness;
        public string AddinVersion = "";
        public bool StartedByAutomation;
        public int HostUiLcid;
        public string HostUiLanguage = "";
        public int Dpi = 96;
        public string SessionToken = "";
        public string ProtocolVersion = Protocol.Version;

        public JsonObj ToJson() => new JsonObj()
            .Set("pid", (double)Pid).Set("hwnd", (double)Hwnd).Set("hostVersion", HostVersion).Set("hostBuild", HostBuild)
            .Set("bitness", (double)Bitness).Set("addinVersion", AddinVersion).Set("startedByAutomation", StartedByAutomation)
            .Set("hostUiLanguage", new JsonObj().Set("lcid", (double)HostUiLcid).Set("bcp47", HostUiLanguage))
            .Set("dpi", (double)Dpi).Set("sessionToken", SessionToken).Set("protocolVersion", ProtocolVersion);

        public static HostHello FromJson(JsonObj o)
        {
            var lang = o.Obj("hostUiLanguage");
            return new HostHello
            {
                Pid = o.Int("pid") ?? 0,
                Hwnd = o.Long("hwnd") ?? 0,
                HostVersion = o.Str("hostVersion") ?? "",
                HostBuild = o.Str("hostBuild") ?? "",
                Bitness = o.Int("bitness") ?? 0,
                AddinVersion = o.Str("addinVersion") ?? "",
                StartedByAutomation = o.Bool("startedByAutomation") ?? false,
                HostUiLcid = lang?.Int("lcid") ?? 0,
                HostUiLanguage = lang?.Str("bcp47") ?? "",
                Dpi = o.Int("dpi") ?? 96,
                SessionToken = o.Str("sessionToken") ?? "",
                ProtocolVersion = o.Str("protocolVersion") ?? "1.1",
            };
        }
    }

    public sealed class HostHelloResult
    {
        public int AppPid;
        public string SessionToken = "";
        public string ProtocolVersion = Protocol.Version;

        public JsonObj ToJson() => new JsonObj().Set("appPid", (double)AppPid).Set("sessionToken", SessionToken).Set("protocolVersion", ProtocolVersion);

        public static HostHelloResult FromJson(JsonObj o) => new HostHelloResult
        {
            AppPid = o.Int("appPid") ?? 0,
            SessionToken = o.Str("sessionToken") ?? "",
            ProtocolVersion = o.Str("protocolVersion") ?? "1.1",
        };
    }

    /// <summary>complément → application : événement de l'hôte (liste complète des diapositives, sélection).</summary>
    public sealed class HostEvent
    {
        public string Kind = "";
        public string PresentationFullName = "";
        public long ActiveSlideId;
        public List<long> SlideIds = new List<long>();
        public List<long> SelectedSlideIds = new List<long>();
        public List<long> SelectedShapeIds = new List<long>();
        public bool ReadOnly;
        public long Seq;
        public int HostPid;

        public JsonObj ToJson() => new JsonObj()
            .Set("kind", Kind).Set("presentationFullName", PresentationFullName).Set("activeSlideId", (double)ActiveSlideId)
            .Set("slideIds", J.Longs(SlideIds)).Set("selectedSlideIds", J.Longs(SelectedSlideIds))
            .Set("selectedShapeIds", J.Longs(SelectedShapeIds)).Set("readOnly", ReadOnly).Set("seq", (double)Seq)
            .Set("hostPid", (double)HostPid);

        public static HostEvent FromJson(JsonObj o) => new HostEvent
        {
            Kind = o.Str("kind") ?? "",
            PresentationFullName = o.Str("presentationFullName") ?? "",
            ActiveSlideId = o.Long("activeSlideId") ?? 0,
            SlideIds = J.ToLongs(o.Arr("slideIds")),
            SelectedSlideIds = J.ToLongs(o.Arr("selectedSlideIds")),
            SelectedShapeIds = J.ToLongs(o.Arr("selectedShapeIds")),
            ReadOnly = o.Bool("readOnly") ?? false,
            Seq = o.Long("seq") ?? 0,
            HostPid = o.Int("hostPid") ?? 0,
        };
    }

    /// <summary>complément → application : commande du ruban (précédée d'AllowSetForegroundWindow).</summary>
    public sealed class UiCommand
    {
        public string CommandId = "";
        public bool? Pressed;
        public string PresentationFullName = "";
        public long ActiveSlideId;
        public List<long> SelectedSlideIds = new List<long>();
        public int HostPid;

        public JsonObj ToJson() => new JsonObj()
            .Set("commandId", CommandId).SetIf("pressed", Pressed)
            .Set("context", new JsonObj().Set("presentationFullName", PresentationFullName)
                .Set("activeSlideId", (double)ActiveSlideId).Set("selectedSlideIds", J.Longs(SelectedSlideIds))
                .Set("hostPid", (double)HostPid));

        public static UiCommand FromJson(JsonObj o)
        {
            var c = o.Obj("context") ?? new JsonObj();
            return new UiCommand
            {
                CommandId = o.Str("commandId") ?? "",
                Pressed = o.Bool("pressed"),
                PresentationFullName = c.Str("presentationFullName") ?? "",
                ActiveSlideId = c.Long("activeSlideId") ?? 0,
                SelectedSlideIds = J.ToLongs(c.Arr("selectedSlideIds")),
                HostPid = c.Int("hostPid") ?? 0,
            };
        }
    }

    /// <summary>État d'une commande du ruban, entièrement calculé par l'application (libellés déjà localisés).</summary>
    public sealed class CommandState
    {
        public string CommandId = "";
        public bool Enabled = true;
        public bool Visible = true;
        public bool? Pressed;
        public string? Label;
        public string? Screentip;
        public string? Supertip;
        public string? ImageKey;
        public string? MenuXml;

        public JsonObj ToJson() => new JsonObj()
            .Set("commandId", CommandId).Set("enabled", Enabled).Set("visible", Visible).SetIf("pressed", Pressed)
            .SetIf("label", Label).SetIf("screentip", Screentip).SetIf("supertip", Supertip)
            .SetIf("imageKey", ImageKey).SetIf("menuXml", MenuXml);

        public static CommandState FromJson(JsonObj o) => new CommandState
        {
            CommandId = o.Str("commandId") ?? "",
            Enabled = o.Bool("enabled") ?? true,
            Visible = o.Bool("visible") ?? true,
            Pressed = o.Bool("pressed"),
            Label = o.Str("label"),
            Screentip = o.Str("screentip"),
            Supertip = o.Str("supertip"),
            ImageKey = o.Str("imageKey"),
            MenuXml = o.Str("menuXml"),
        };

        public bool SameAs(CommandState other) =>
            other != null && CommandId == other.CommandId && Enabled == other.Enabled && Visible == other.Visible &&
            Pressed == other.Pressed && Label == other.Label && Screentip == other.Screentip && Supertip == other.Supertip &&
            ImageKey == other.ImageKey && MenuXml == other.MenuXml;
    }

    /// <summary>application → complément : état du ruban (envoi différentiel).</summary>
    public sealed class UiState
    {
        public string? Theme;
        public List<CommandState> Commands = new List<CommandState>();

        public JsonObj ToJson()
        {
            var a = new List<object?>();
            foreach (var c in Commands) a.Add(c.ToJson());
            return new JsonObj().SetIf("theme", Theme).Set("commands", a);
        }

        public static UiState FromJson(JsonObj o)
        {
            var s = new UiState { Theme = o.Str("theme") };
            var a = o.Arr("commands");
            if (a != null) foreach (var x in a) if (x is JsonObj c) s.Commands.Add(CommandState.FromJson(c));
            return s;
        }
    }

    /// <summary>Enveloppe JSON-RPC 2.0.</summary>
    public sealed class RpcMessage
    {
        public long? Id;
        public string? Method;
        public JsonObj? Params;
        public object? Result;
        public int? ErrorCode;
        public string? ErrorMessage;

        public bool IsRequest => Method != null && Id != null;
        public bool IsNotification => Method != null && Id == null;
        public bool IsResponse => Method == null && Id != null;

        public static RpcMessage Request(long id, string method, JsonObj p) => new RpcMessage { Id = id, Method = method, Params = p };
        public static RpcMessage Notification(string method, JsonObj p) => new RpcMessage { Method = method, Params = p };
        public static RpcMessage Response(long id, object? result) => new RpcMessage { Id = id, Result = result ?? new JsonObj() };
        public static RpcMessage Error(long? id, int code, string message) => new RpcMessage { Id = id, ErrorCode = code, ErrorMessage = message };

        public string Serialize()
        {
            var o = new JsonObj().Set("jsonrpc", "2.0");
            if (Id != null) o.Set("id", (double)Id.Value);
            if (Method != null) { o.Set("method", Method); o.Set("params", Params ?? new JsonObj()); }
            else if (ErrorCode != null) o.Set("error", new JsonObj().Set("code", (double)ErrorCode.Value).Set("message", ErrorMessage ?? ""));
            else o.Set("result", Result);
            return MiniJson.Serialize(o);
        }

        public static RpcMessage Parse(string json)
        {
            if (!(MiniJson.Parse(json) is JsonObj o)) throw new FormatException("JSON-RPC : objet attendu");
            if (o.Str("jsonrpc") != "2.0") throw new FormatException("JSON-RPC : version 2.0 attendue");
            var m = new RpcMessage { Id = o.Long("id"), Method = o.Str("method"), Params = o.Obj("params") };
            if (o.Has("result")) m.Result = o["result"];
            var e = o.Obj("error");
            if (e != null) { m.ErrorCode = e.Int("code"); m.ErrorMessage = e.Str("message"); }
            if (m.Method == null && m.Id == null && m.ErrorCode == null) throw new FormatException("JSON-RPC : message sans méthode ni identifiant");
            return m;
        }
    }

    /// <summary>Fichier de session écrit par l'application (%LOCALAPPDATA%\loriot\run\session.json).</summary>
    public sealed class SessionFile
    {
        public int AppPid;
        public string SessionToken = "";
        public string PipeName = "";
        public string AppPath = "";

        public string Serialize() => MiniJson.Serialize(new JsonObj().Set("appPid", (double)AppPid)
            .Set("sessionToken", SessionToken).Set("pipeName", PipeName).Set("appPath", AppPath));

        public static SessionFile? TryParse(string text)
        {
            try
            {
                if (!(MiniJson.Parse(text) is JsonObj o)) return null;
                return new SessionFile
                {
                    AppPid = o.Int("appPid") ?? 0,
                    SessionToken = o.Str("sessionToken") ?? "",
                    PipeName = o.Str("pipeName") ?? "",
                    AppPath = o.Str("appPath") ?? "",
                };
            }
            catch (FormatException) { return null; }
        }

        public static string Directory(string localAppData) => System.IO.Path.Combine(localAppData, "loriot", "run");
        public static string PathIn(string localAppData) => System.IO.Path.Combine(Directory(localAppData), "session.json");
    }

    public static class Inv
    {
        public static string S(long v) => v.ToString(CultureInfo.InvariantCulture);
    }
}
