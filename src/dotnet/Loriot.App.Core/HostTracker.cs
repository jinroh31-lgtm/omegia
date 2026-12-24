using Loriot.Ipc;

namespace Loriot.App;

/// <summary>Notification à afficher dans la fenêtre de l'outil (bandeau HTML dans WebView2, jamais au-dessus, jury T-3).</summary>
public sealed record Notice(string Key, IReadOnlyDictionary<string, object> Args);

/// <summary>
/// Suivi de la présentation à partir des événements du complément (§1.9 N1/N2) : ajouts, suppressions et déplacements
/// de diapositives (réglages suivis en continu, F-049), sortie d'une diapositive (empreinte légère à recalculer), fermeture.
/// Les événements arrivent dans l'ordre (`seq`) ; un événement en retard est ignoré.
/// </summary>
public sealed class HostTracker
{
    private long _lastSeq = -1;
    private long _active;
    public string? Presentation { get; private set; }
    public IReadOnlyList<long> SlideIds { get; private set; } = Array.Empty<long>();
    public IReadOnlyList<long> Selection { get; private set; } = Array.Empty<long>();
    public bool ReadOnly { get; private set; }
    public bool SlideShow { get; private set; }

    public event Action<IReadOnlyList<long>>? SlideListChanged;
    public event Action<long>? SlideLeft;
    public event Action<string>? PresentationClosing;
    public event Action<string>? PresentationSaved;

    /// <summary>Diapositives choisies ; à défaut (rien de sélectionné à l'ouverture), celle qui est affichée. Aussi appelée par chaque commande du ruban.</summary>
    public void Select(IReadOnlyList<long> selected, long active) => Selection = selected.Count > 0 ? selected : active > 0 ? new[] { active } : Array.Empty<long>();

    public bool Apply(HostEvent e)
    {
        if (e.Seq <= _lastSeq) return false;
        _lastSeq = e.Seq;
        switch (e.Kind)
        {
            case HostEventKinds.PresentationClosing:
                if (Presentation != null) PresentationClosing?.Invoke(Presentation);
                return true;
            // Une autre présentation (ou une copie sans fenêtre) s'est fermée : celle de l'auteur est toujours là, rien ne se ferme.
            case HostEventKinds.PresentationClosed when string.IsNullOrEmpty(e.PresentationFullName):
                Presentation = null; SlideIds = Array.Empty<long>(); Selection = Array.Empty<long>();
                return true;
            case HostEventKinds.SlideShowBegin: SlideShow = true; break;
            case HostEventKinds.SlideShowEnd: SlideShow = false; break;
        }
        if (string.IsNullOrEmpty(e.PresentationFullName)) return true;
        var changedPres = !string.Equals(Presentation, e.PresentationFullName, StringComparison.OrdinalIgnoreCase);
        Presentation = e.PresentationFullName;
        ReadOnly = e.ReadOnly;
        if (changedPres || !SlideIds.SequenceEqual(e.SlideIds)) { SlideIds = e.SlideIds; SlideListChanged?.Invoke(e.SlideIds); }
        Select(e.SelectedSlideIds, e.ActiveSlideId);
        if (e.Kind == HostEventKinds.PresentationSaved) PresentationSaved?.Invoke(e.PresentationFullName);
        if (!changedPres && _active != 0 && e.ActiveSlideId != _active && e.SlideIds.Contains(_active)) SlideLeft?.Invoke(_active);
        _active = e.ActiveSlideId;
        return true;
    }
}
