using System;
using System.Collections.Generic;
using Loriot.Ipc;

namespace Loriot.AddIn
{
    /// <summary>
    /// Cache de l'état du ruban (IF-2 `ui.state`). Les rappels de l'hôte ne lisent que ce cache.
    /// Tant que l'application n'a rien poussé, l'état de secours (jury T-7) s'applique : visibilités du lot livré,
    /// libellés FR/EN incorporés, image de fidélité neutre, commandes « présentation » grisées sans présentation.
    /// </summary>
    public sealed class RibbonStateCache
    {
        private readonly object _gate = new object();
        private readonly Dictionary<string, CommandState> _pushed = new Dictionary<string, CommandState>(StringComparer.Ordinal);
        private string _theme = Themes.Light;
        private bool _english;
        private bool _hasPresentation;
        private bool _appRelaunching;

        public string Theme { get { lock (_gate) return _theme; } }
        public bool ReceivedFromApp { get { lock (_gate) return _pushed.Count > 0; } }

        /// <summary>Langue d'interface de l'hôte (LCID) : français si 0x0C, sinon anglais (F-186, repli anglais).</summary>
        public void SetHostLanguage(int lcid) { lock (_gate) _english = (lcid & 0x3FF) != 0x0C; }
        public void SetInitialTheme(string t) { lock (_gate) if (_pushed.Count == 0) _theme = t; }
        public void SetHasPresentation(bool v) { lock (_gate) _hasPresentation = v; }
        public void SetAppRelaunching(bool v) { lock (_gate) _appRelaunching = v; }

        /// <summary>Applique un `ui.state` ; renvoie les identifiants à invalider (ou null si tout le ruban doit l'être).</summary>
        public IList<string>? Apply(UiState st)
        {
            lock (_gate)
            {
                var all = false;
                if (st.Theme != null && st.Theme != _theme) { _theme = st.Theme; all = true; }
                var ids = new List<string>();
                foreach (var c in st.Commands)
                {
                    if (string.IsNullOrEmpty(c.CommandId)) continue;
                    _pushed[c.CommandId] = c;
                    ids.Add(c.CommandId);
                }
                return all ? null : ids;
            }
        }

        public void Reset() { lock (_gate) _pushed.Clear(); }

        private CommandState? Pushed(string id) { lock (_gate) return _pushed.TryGetValue(id, out var s) ? s : null; }

        public bool Visible(string id)
        {
            var p = Pushed(id);
            if (p != null) return p.Visible;
            foreach (var g in RibbonModel.Groups) if (g.Id == id) return RibbonModel.GroupVisibleByDefault(id);
            var c = RibbonModel.Find(id.EndsWith("Split", StringComparison.Ordinal) ? id.Substring(0, id.Length - 5) : id);
            return c == null || RibbonModel.Delivered(c.Lot);
        }

        public bool Enabled(string id)
        {
            var p = Pushed(id);
            if (p != null) return p.Enabled;
            var c = RibbonModel.Find(id.EndsWith("Split", StringComparison.Ordinal) ? id.Substring(0, id.Length - 5) : id);
            if (c == null) return true;
            lock (_gate) return !c.NeedsPresentation || _hasPresentation;
        }

        public bool Pressed(string id) => Pushed(id)?.Pressed == true || (Pushed(id) == null && id == "tglDeviceDesktop");

        public string Label(string id)
        {
            var p = Pushed(id);
            if (p?.Label != null) return p.Label;
            bool en; lock (_gate) en = _english;
            foreach (var g in RibbonModel.Groups) if (g.Id == id) return en ? g.LabelEn : g.LabelFr;
            var c = RibbonModel.Find(id);
            return c == null ? id : (en ? c.LabelEn : c.LabelFr);
        }

        public string Screentip(string id)
        {
            var p = Pushed(id);
            if (p?.Screentip != null) return p.Screentip;
            return Label(id);
        }

        public string Supertip(string id)
        {
            var p = Pushed(id);
            if (p?.Supertip != null) return p.Supertip;
            bool en, rel, pres; lock (_gate) { en = _english; rel = _appRelaunching; pres = _hasPresentation; }
            if (rel) return en ? "Eapsilon is restarting. Your command will run in a moment." : "Eapsilon redémarre. Votre commande sera exécutée dans un instant.";
            var c = RibbonModel.Find(id);
            if (c == null) return "";
            if (c.NeedsPresentation && !pres)
                return en ? "Open or create a presentation to use this command." : "Ouvrez ou créez une présentation pour utiliser cette commande.";
            return en ? c.ScreentipEn : c.ScreentipFr;
        }

        public string ImageKey(string id)
        {
            var p = Pushed(id);
            if (p?.ImageKey != null) return p.ImageKey;
            foreach (var g in RibbonModel.Groups) if (g.Id == id) return g.ImageKey;
            var c = RibbonModel.Find(id);
            // Fidélité inconnue avant la première conversion : image « exact » neutre en attendant l'état poussé.
            return c?.ImageKey ?? "";
        }

        public string MenuXml(string id) =>
            Pushed(id)?.MenuXml ?? "<menu xmlns=\"" + RibbonModel.Ns + "\"/>";
    }

    /// <summary>Choix de l'image pré-rendue : clé + thème + taille + échelle (PPP de la fenêtre de l'hôte).</summary>
    public static class RibbonImages
    {
        public static readonly int[] Scales = { 100, 125, 150, 175, 200, 250 };

        /// <summary>Échelle la plus proche par valeur supérieure (évite de réduire une image floue).</summary>
        public static int ScaleForDpi(uint dpi)
        {
            var pct = (int)Math.Round(dpi * 100.0 / 96.0);
            foreach (var s in Scales) if (pct <= s) return s;
            return Scales[Scales.Length - 1];
        }

        public static string ResourceName(string key, string theme, bool large, uint dpi) =>
            "img." + Themes.ImageFolder(theme) + "." + key + "-" + (large ? 32 : 16) + "-" + ScaleForDpi(dpi) + ".png";
    }
}
