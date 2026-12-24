using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using Loriot.AddIn.Interop;
using Loriot.Ipc;

namespace Loriot.AddIn
{
    /// <summary>
    /// Complément COM partagé d'Eapsilon (net48, AnyCPU, HKCU). Mince : ruban piloté par l'état poussé,
    /// relais des événements de l'hôte, lancement de l'application. Aucune fenêtre, aucune attente sur le fil de l'hôte,
    /// toute exception capturée à la frontière COM (architecture §1.1).
    /// </summary>
    [ComVisible(true)]
    [Guid(ClassId)]
    [ProgId(ProgIdValue)]
    [ClassInterface(ClassInterfaceType.AutoDispatch)]
    public sealed class Connect : IDTExtensibility2, IRibbonExtensibility
    {
        public const string ClassId = "72250E64-6FE8-42E2-B7AE-C465BD8CE57B";
        public const string ProgIdValue = "Loriot.AddIn.Connect";

        private object? _app;
        private object? _ribbon;
        private uint _lastDpi = 96;
        private bool _automation;
        private long _seq;
        private System.Windows.Forms.Control? _marshal;
        private readonly RibbonStateCache _cache = new RibbonStateCache();
        private readonly ConcurrentDictionary<string, Bitmap> _images = new ConcurrentDictionary<string, Bitmap>();
        private AppChannel? _channel;
        private HostEventSink? _sink;

        // ------------------------------------------------------------------ IDTExtensibility2
        public void OnConnection(object Application, ext_ConnectMode ConnectMode, object AddInInst, ref Array custom)
        {
            try
            {
                _app = Application;
                if (Native.AppsDark()) _cache.SetInitialTheme(Themes.Dark);
                _automation = ConnectMode == ext_cm_External() || IsAutomationCommandLine();
                _marshal = new System.Windows.Forms.Control();
                _marshal.CreateControl(); // fil de l'hôte : sert à revenir dessus pour InvalidateControl
                _cache.SetHostLanguage(Late.Safe(() => Convert.ToInt32(Late.Get(Late.Get(_app, "LanguageSettings"), "LanguageID", 2)), 1036));
                _channel = new AppChannel(BuildHello, OnUiState, OnConnectionChanged);
                _channel.Start(); // connexion seulement si l'application tourne déjà ; pas de lancement au démarrage (< 50 ms)
                _sink = new HostEventSink(OnHostEvent);
                _sink.Advise(_app);
                RefreshPresentationState();
            }
            catch (Exception ex) { Log.Write("OnConnection: " + ex.GetType().Name); }
        }

        private static ext_ConnectMode ext_cm_External() => ext_ConnectMode.ext_cm_External;

        private static bool IsAutomationCommandLine()
        {
            var cl = Environment.CommandLine;
            return cl.IndexOf("/automation", StringComparison.OrdinalIgnoreCase) >= 0 || cl.IndexOf("-embedding", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        public void OnDisconnection(ext_DisconnectMode RemoveMode, ref Array custom)
        {
            try
            {
                _sink?.Unadvise();
                _channel?.Dispose();
                Late.Release(_ribbon); _ribbon = null;
                Late.Release(_app); _app = null;
            }
            catch (Exception ex) { Log.Write("OnDisconnection: " + ex.GetType().Name); }
        }

        public void OnAddInsUpdate(ref Array custom) { }
        public void OnStartupComplete(ref Array custom) { }
        public void OnBeginShutdown(ref Array custom) { }

        public string GetCustomUI(string RibbonID)
        {
            try { return RibbonModel.BuildXml(); }
            catch (Exception ex) { Log.Write("GetCustomUI: " + ex.GetType().Name); return ""; }
        }

        // ------------------------------------------------------------------ rappels du ruban (cache seulement)
        public void OnRibbonLoad(object ribbon) { _ribbon = ribbon; }
        public bool GetEnabled(IRibbonControl c) { try { return _cache.Enabled(c.Id); } catch { return true; } }
        public bool GetVisible(IRibbonControl c) { try { return _cache.Visible(c.Id); } catch { return true; } }
        public bool GetPressed(IRibbonControl c) { try { return _cache.Pressed(c.Id); } catch { return false; } }
        public string GetLabel(IRibbonControl c) { try { return _cache.Label(c.Id); } catch { return c.Id; } }
        public string GetScreentip(IRibbonControl c) { try { return _cache.Screentip(c.Id); } catch { return ""; } }
        public string GetSupertip(IRibbonControl c) { try { return _cache.Supertip(c.Id); } catch { return ""; } }
        public string GetContent(IRibbonControl c) { try { return _cache.MenuXml(c.Id); } catch { return "<menu xmlns=\"" + RibbonModel.Ns + "\"/>"; } }

        public object? GetImage(IRibbonControl c)
        {
            try
            {
                var key = _cache.ImageKey(c.Id);
                if (string.IsNullOrEmpty(key)) return null;
                var cmd = RibbonModel.Find(c.Id);
                var large = cmd == null ? true : (cmd.Large && cmd.Parent == null);
                return Picture(key, large);
            }
            catch (Exception ex) { Log.Write("GetImage: " + ex.GetType().Name); return null; }
        }

        public object? LoadImage(string imageId) { try { return Picture(imageId, true); } catch { return null; } }

        private object? Picture(string key, bool large)
        {
            _lastDpi = CurrentDpi();
            var res = RibbonImages.ResourceName(key, _cache.Theme, large, _lastDpi);
            var bmp = _images.GetOrAdd(res, n =>
            {
                using (var st = typeof(Connect).Assembly.GetManifestResourceStream(n))
                    return st == null ? new Bitmap(large ? 32 : 16, large ? 32 : 16) : new Bitmap(st);
            });
            return PictureConverter.ToIPictureDisp(bmp);
        }

        private uint CurrentDpi()
        {
            try { var h = Native.HostWindow(); return h == IntPtr.Zero ? _lastDpi : Native.GetDpiForWindow(h); }
            catch { return 96; }
        }

        public void OnAction(IRibbonControl control) => Command(control.Id, null);
        public void OnToggle(IRibbonControl control, bool pressed) => Command(control.Id, pressed);

        private void Command(string id, bool? pressed)
        {
            try
            {
                if (_channel == null) return;
                var cmd = new UiCommand { CommandId = id, Pressed = pressed, HostPid = System.Diagnostics.Process.GetCurrentProcess().Id };
                FillContext(cmd);
                if (!_channel.Connected)
                {
                    _cache.SetAppRelaunching(true);
                    _channel.EnsureApp(); // F-182 : relance à la commande suivante
                }
                else Native.AllowSetForegroundWindow(_channel.AppPid); // §1.12 : l'application pourra passer au premier plan
                _channel.Send(Methods.UiCommand, cmd.ToJson());
            }
            catch (Exception ex) { Log.Write("OnAction: " + ex.GetType().Name); }
        }

        private void FillContext(UiCommand cmd)
        {
            var ev = ReadContext(HostEventKinds.SelectionChanged);
            cmd.PresentationFullName = ev.PresentationFullName;
            cmd.ActiveSlideId = ev.ActiveSlideId;
            cmd.SelectedSlideIds = ev.SelectedSlideIds;
        }

        // ------------------------------------------------------------------ canal
        private HostHello BuildHello()
        {
            // Appelé hors du fil de l'hôte : lectures COM courtes, marshalées par le CLR.
            var h = new HostHello
            {
                Pid = System.Diagnostics.Process.GetCurrentProcess().Id,
                Bitness = IntPtr.Size * 8,
                AddinVersion = typeof(Connect).Assembly.GetName().Version?.ToString() ?? "",
                StartedByAutomation = _automation,
                Dpi = (int)_lastDpi,
            };
            h.Hwnd = Native.HostWindow().ToInt64();
            h.HostVersion = Late.Safe(() => Convert.ToString(Late.Get(_app, "Version")) ?? "", "");
            h.HostBuild = Late.Safe(() => Convert.ToString(Late.Get(_app, "Build")) ?? "", "");
            h.HostUiLcid = Late.Safe(() => Convert.ToInt32(Late.Get(Late.Get(_app, "LanguageSettings"), "LanguageID", 2)), 0);
            h.HostUiLanguage = Late.Safe(() => new System.Globalization.CultureInfo(h.HostUiLcid).Name, "");
            return h;
        }

        private void OnUiState(UiState st)
        {
            _cache.SetAppRelaunching(false);
            var ids = _cache.Apply(st);
            Invalidate(ids);
        }

        private void OnConnectionChanged(bool connected)
        {
            if (connected)
            {
                _cache.SetAppRelaunching(false);
                // Premier état : l'application reçoit le contexte courant pour calculer le ruban.
                PostToHost(() => SendEvent(HostEventKinds.WindowActivated));
            }
            else { _cache.Reset(); Invalidate(null); }
        }

        private void Invalidate(IList<string>? ids)
        {
            PostToHost(() =>
            {
                if (_ribbon == null) return;
                if (ids == null) Late.Call(_ribbon, "Invalidate");
                else foreach (var id in ids) Late.Call(_ribbon, "InvalidateControl", id);
            });
        }

        private void PostToHost(Action a)
        {
            var m = _marshal;
            if (m == null || !m.IsHandleCreated) return;
            try { m.BeginInvoke((Action)(() => { try { a(); } catch (Exception ex) { Log.Write("hôte: " + ex.GetType().Name); } })); }
            catch { }
        }

        // ------------------------------------------------------------------ événements de l'hôte (fil de l'hôte)
        private static readonly Dictionary<string, string> EventMap = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            { "AfterPresentationOpen", HostEventKinds.PresentationOpened },
            { "AfterNewPresentation", HostEventKinds.PresentationOpened },
            { "PresentationSave", HostEventKinds.PresentationSaved },
            { "PresentationBeforeClose", HostEventKinds.PresentationClosing },
            { "PresentationCloseFinal", HostEventKinds.PresentationClosed },
            { "PresentationNewSlide", HostEventKinds.PresentationNewSlide },
            { "WindowActivate", HostEventKinds.WindowActivated },
            { "WindowSelectionChange", HostEventKinds.SelectionChanged },
            { "SlideSelectionChanged", HostEventKinds.SelectionChanged },
            { "SlideShowBegin", HostEventKinds.SlideShowBegin },
            { "SlideShowEnd", HostEventKinds.SlideShowEnd },
        };

        private void OnHostEvent(string name, object?[] args)
        {
            if (!EventMap.TryGetValue(name, out var kind)) return;
            if (kind == HostEventKinds.WindowActivated)
            {
                var dpi = CurrentDpi();
                if (dpi != _lastDpi) { _lastDpi = dpi; Invalidate(null); } // double écran : nouvelles images
            }
            if (kind == HostEventKinds.PresentationClosing)
            {
                // D-19 : jamais de blocage de la fermeture ; notification sans attente.
                _channel?.Send(Methods.HostEvent, new HostEvent { Kind = kind, Seq = Interlocked.Increment(ref _seq) }.ToJson());
                return;
            }
            // Différé d'un tour de boucle : l'état de sélection est alors à jour.
            PostToHost(() => SendEvent(kind));
        }

        private void SendEvent(string kind)
        {
            var ev = ReadContext(kind);
            // Pas d'invalidation à chaque changement de sélection (coût sur le fil de l'hôte) : seulement si l'état de secours change.
            if (RefreshPresentationState()) Invalidate(null);
            if (_channel != null && _channel.Connected) _channel.Send(Methods.HostEvent, ev.ToJson());
        }

        private bool _hasPresentation;
        private bool RefreshPresentationState()
        {
            var n = Late.Safe(() => Convert.ToInt32(Late.Get(Late.Get(_app, "Presentations"), "Count")), 0);
            var changed = _hasPresentation != n > 0; _hasPresentation = n > 0;
            _cache.SetHasPresentation(n > 0);
            return changed;
        }

        /// <summary>Lecture en processus de la liste des diapositives et de la sélection (N1, §1.9).</summary>
        private HostEvent ReadContext(string kind)
        {
            var ev = new HostEvent { Kind = kind, Seq = Interlocked.Increment(ref _seq), HostPid = System.Diagnostics.Process.GetCurrentProcess().Id };
            object? win = null, pres = null, slides = null, sel = null;
            try
            {
                if (Late.Safe(() => Convert.ToInt32(Late.Get(Late.Get(_app, "Windows"), "Count")), 0) == 0) return ev;
                win = Late.Get(_app, "ActiveWindow");
                pres = Late.Get(win, "Presentation");
                ev.PresentationFullName = Late.Safe(() => Convert.ToString(Late.Get(pres, "FullName")) ?? "", "");
                ev.ReadOnly = Late.Safe(() => Convert.ToInt32(Late.Get(pres, "ReadOnly")) != 0, false);
                slides = Late.Get(pres, "Slides");
                ev.SlideIds = Late.SlideIds(slides);
                sel = Late.Get(win, "Selection");
                var type = Late.Safe(() => Convert.ToInt32(Late.Get(sel, "Type")), 0);
                if (type >= 1) ev.SelectedSlideIds = Late.Safe(() => Late.SlideIds(Late.Get(sel, "SlideRange")), new List<long>());
                if (type >= 2) ev.SelectedShapeIds = Late.Safe(() => Late.ShapeIds(Late.Get(sel, "ShapeRange")), new List<long>());
                ev.ActiveSlideId = ev.SelectedSlideIds.Count > 0 ? ev.SelectedSlideIds[0]
                    : Late.Safe(() => Convert.ToInt64(Late.Get(Late.Get(Late.Get(win, "View"), "Slide"), "SlideID")), 0L);
            }
            catch (Exception ex) { Log.Write("contexte: " + ex.GetType().Name); }
            finally { Late.Release(sel); Late.Release(slides); Late.Release(pres); Late.Release(win); }
            return ev;
        }
    }
}
