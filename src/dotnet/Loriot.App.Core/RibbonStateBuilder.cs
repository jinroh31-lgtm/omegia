using Loriot.AddIn;
using Loriot.Ipc;

namespace Loriot.App;

/// <summary>Situation de l'application qui détermine le ruban (calculé ici, jamais dans le complément).</summary>
public sealed record AppRibbonContext(
    bool HasPresentation, bool ReadOnly, string Navigation, (int Exact, int Approx, int Fallback, int Unsupported)? Fidelity,
    string Device, string Theme, Loriot.HostBridge.HostBusyReason Busy = Loriot.HostBridge.HostBusyReason.None);

/// <summary>
/// Construit `ui.state` (IF-2) : libellés résolus et localisés, visibilités par lot (commandes non livrées absentes, D-12),
/// image de fidélité selon le statut le plus grave (4 variantes, pas de compteur dans le bouton), info-bulles en texte brut.
/// Envoi différentiel : seules les commandes modifiées depuis le dernier envoi.
/// </summary>
public sealed class RibbonStateBuilder
{
    private readonly Dictionary<string, CommandState> _sent = new(StringComparer.Ordinal);
    private string? _sentTheme;

    public static string FidelityImage((int Exact, int Approx, int Fallback, int Unsupported)? f) => f switch
    {
        null => "gauge-exact",
        { Unsupported: > 0 } => "gauge-nonpris",
        { Fallback: > 0 } => "gauge-remplace",
        { Approx: > 0 } => "gauge-approche",
        _ => "gauge-exact",
    };

    public List<CommandState> Full(AppRibbonContext ctx, Strings s)
    {
        var list = new List<CommandState>();
        foreach (var g in RibbonModel.Groups)
            list.Add(new CommandState { CommandId = g.Id, Visible = RibbonModel.GroupVisibleByDefault(g.Id), Label = s.Lang == "fr" ? g.LabelFr : g.LabelEn, ImageKey = g.ImageKey });
        foreach (var c in RibbonModel.Commands)
        {
            var st = new CommandState { CommandId = c.Id, Visible = RibbonModel.Delivered(c.Lot) };
            var key = "ribbon." + c.Id;
            st.Label = s[key] == key ? (s.Lang == "fr" ? c.LabelFr : c.LabelEn) : s[key];
            st.ImageKey = c.ImageKey.Length > 0 ? c.ImageKey : null;
            st.Enabled = !c.NeedsPresentation || ctx.HasPresentation;
            st.Supertip = !st.Enabled ? s["ribbon.tip.noPresentation"] : null;
            if (ctx.Busy != Loriot.HostBridge.HostBusyReason.None && c.NeedsPresentation) st.Supertip = s["ribbon.tip.hostBusy", ("reason", ctx.Busy)];
            switch (c.Id)
            {
                case "cmdNavigationType":
                    st.Label = ctx.HasPresentation ? s["ribbon.cmdNavigationType", ("type", s["nav." + ctx.Navigation])] : (s.Lang == "fr" ? "Navigation" : "Navigation");
                    break;
                case "cmdFidelity":
                    st.ImageKey = FidelityImage(ctx.Fidelity);
                    if (ctx.HasPresentation)
                    {
                        var f = ctx.Fidelity;
                        st.Supertip = f == null ? s["ribbon.fidelity.none"]
                            : f.Value.Approx + f.Value.Fallback + f.Value.Unsupported == 0 ? s["ribbon.fidelity.ok"]
                            : s["ribbon.fidelity.review", ("n", f.Value.Approx + f.Value.Fallback + f.Value.Unsupported), ("approx", f.Value.Approx), ("fallback", f.Value.Fallback), ("unsupported", f.Value.Unsupported)];
                    }
                    break;
                case "cmdPublish":
                    if (ctx.ReadOnly && ctx.HasPresentation) st.Supertip = s["ribbon.tip.readOnly"]; // « Publier » reste actif en lecture seule (D-11)
                    break;
                case "tglDeviceDesktop": st.Pressed = ctx.Device == "desktop"; break;
                case "tglDeviceTablet": st.Pressed = ctx.Device == "tablet"; break;
                case "tglDevicePhone": st.Pressed = ctx.Device == "phone"; break;
            }
            list.Add(st);
        }
        return list;
    }

    /// <summary>`ui.state` différentiel ; null si rien n'a changé.</summary>
    public UiState? Diff(AppRibbonContext ctx, Strings s, bool force = false)
    {
        var st = new UiState();
        if (force || _sentTheme != ctx.Theme) { st.Theme = ctx.Theme; _sentTheme = ctx.Theme; }
        foreach (var c in Full(ctx, s))
            if (force || !_sent.TryGetValue(c.CommandId, out var prev) || !prev.SameAs(c)) { st.Commands.Add(c); _sent[c.CommandId] = c; }
        return st.Theme == null && st.Commands.Count == 0 ? null : st;
    }

    public void Reset() { _sent.Clear(); _sentTheme = null; }
}
