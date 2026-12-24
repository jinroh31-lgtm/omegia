namespace Loriot.HostBridge;

// ------------------------------------------------------------------ DTO de lecture du modèle objet (OmSnapshot)
// Ce que le modèle objet de l'hôte apporte au rapprochement (règle I-01) : ordre effectif des effets, séquences
// interactives, DisplayName, minutages effectifs, lignes de texte mises en page par l'hôte, boîtes des objets.
// Unités : points (comme le modèle objet) ; la conversion en EMU (× 12 700) est faite par Loriot.Convert.

public sealed record OmBox(double Left, double Top, double Width, double Height);

public sealed record OmTextLine(int Paragraph, int Start, int Length, OmBox Box);

public sealed record OmShape(int Id, string Name, int ZOrder, OmBox Box, double Rotation, bool Visible, string AltText, bool? Decorative,
    bool HasText, IReadOnlyList<OmTextLine> Lines, int? PlaceholderType, bool FlipV = false, IReadOnlyList<OmPart>? Parts = null, OmChart? Chart = null);

/// <summary>Géométrie d'un graphique mise en page par l'hôte, en points, relative à son cadre : tracé intérieur, titre, légende, échelles effectives.</summary>
public sealed record OmChart(OmBox Plot, OmBox? Title, OmBox? Legend, IReadOnlyList<OmChartAxis> Axes);
/// <summary>Type : 1 = catégories (ou X), 2 = valeurs ; Group : 1 = principal, 2 = secondaire.</summary>
public sealed record OmChartAxis(int Type, int Group, double? Min, double? Max, double? Major, OmBox? Title);

/// <summary>Forme d'un groupe (clé = son identifiant) ou d'un diagramme (clé = « identifiant du cadre » d « rang ») : ses lignes de texte. Boîte et lignes dans le même repère.</summary>
public sealed record OmPart(string Key, OmBox Box, double Rotation, bool FlipV, IReadOnlyList<OmTextLine> Lines);

public sealed record OmEffect(int Index, int ShapeId, int EffectType, string DisplayName, int TriggerType, double TriggerDelaySec,
    double DurationSec, double RepeatCount, bool Exit, int? Paragraph, int? TriggerShapeId);

public sealed record OmTransition(int EntryEffect, double DurationSec, bool AdvanceOnClick, bool AdvanceOnTime, double AdvanceTimeSec);

public sealed record OmSlide(long SlideId, int Index, bool Hidden, string Title, IReadOnlyList<OmShape> Shapes, IReadOnlyList<OmEffect> MainSequence,
    IReadOnlyList<IReadOnlyList<OmEffect>> InteractiveSequences, OmTransition Transition);

public sealed record OmSnapshot(string HostBuild, string FullName, double SlideWidth, double SlideHeight, IReadOnlyList<OmSlide> Slides);

/// <summary>Empreinte légère N2 (§1.9) : formes (Id, boîte, rotation, texte), effets, transition — sans lecture du fichier.</summary>
public sealed record LightFingerprint(long SlideId, string Hash);

// ------------------------------------------------------------------ IF-3
public enum WriteStatus { Written, Queued, Refused }
public sealed record WriteResult(WriteStatus Status, string? Reason = null);

public interface IHostSession
{
    /// <summary>Lecture complète (ou d'un sous-ensemble de diapositives), en appels courts sur le fil STA.</summary>
    Task<OmSnapshot> ReadAsync(IReadOnlyCollection<long>? slideIds = null, CancellationToken ct = default);
    Task<IReadOnlyList<LightFingerprint>> LightFingerprintsAsync(IReadOnlyCollection<long> slideIds, CancellationToken ct = default);
}

public interface IHostExport
{
    Task<WriteResult> ExportSlideAsync(long slideId, string pngPath, int widthPx, CancellationToken ct = default);
    Task<WriteResult> ExportShapeAsync(long slideId, int shapeId, string path, bool svg, CancellationToken ct = default);
    Task<WriteResult> SaveCopyAsAsync(string path, CancellationToken ct = default);
    /// <summary>
    /// Vidéo d'UNE diapositive (repli F-033, I-13) : `workCopy` est une copie jetable, ouverte sans fenêtre, réduite à la
    /// diapositive demandée, puis fermée sans enregistrement. La présentation de l'auteur n'est jamais utilisée.
    /// `isolateShapeId` : seule cette forme reste visible ; `backgroundRgb` : fond uni (noir puis blanc pour le double fond).
    /// </summary>
    Task<WriteResult> CreateVideoAsync(VideoRequest request, CancellationToken ct = default);
}

public sealed record VideoRequest(string WorkCopy, string Mp4Path, long SlideId, int? IsolateShapeId = null, int? BackgroundRgb = null, int Height = 1080, int Fps = 30);

public interface IHostCommands
{
    Task<WriteResult> GotoSlideAsync(long slideId, CancellationToken ct = default);
    Task<WriteResult> SelectShapeAsync(long slideId, int shapeId, CancellationToken ct = default);
}

/// <summary>Écritures dans la présentation (§1.17) : file + garde + StartNewUndoEntry + annonce + journal.</summary>
public interface IHostWrites
{
    Task<WriteResult> WriteCustomXmlPartAsync(string xml, CancellationToken ct = default);
    Task<WriteResult> SetNotesAsync(long slideId, string text, CancellationToken ct = default);
    Task<WriteResult> SetAltTextAsync(long slideId, int shapeId, string text, CancellationToken ct = default);
    Task<WriteResult> SetDecorativeAsync(long slideId, int shapeId, bool decorative, CancellationToken ct = default);
    /// <summary>Vidéo produite par l'outil, placée dans la diapositive (F-119) ; celle du même projet est remplacée en gardant place et options de lecture.</summary>
    /// <summary>Image incorporée, centrée ; rend aussi l'identifiant de la forme.</summary>
    Task<(WriteResult Result, int Shape)> InsertPictureAsync(long slideId, string file, string altText, CancellationToken ct = default);
    Task<WriteResult> InsertVideoAsync(long slideId, string file, string altText, string projectFile, CancellationToken ct = default);
    /// <summary>Projet de la première vidéo de l'outil présente sur la diapositive, ou null.</summary>
    Task<string?> VideoTagAsync(long slideId, CancellationToken ct = default);
    /// <summary>Diapositive « titre seul » insérée après une autre ; identifiant rendu, ou null si l'écriture n'a pas eu lieu tout de suite.</summary>
    Task<long?> InsertSlideAfterAsync(long slideId, string title, CancellationToken ct = default);
    /// <summary>Diapositive « titre et contenu » du thème en cours, avec ses puces et ses notes (F-161) ; mêmes conventions.</summary>
    Task<long?> InsertContentSlideAsync(long slideId, string title, IReadOnlyList<string> bullets, string notes, CancellationToken ct = default);
}

/// <summary>État de l'hôte vu par la garde (§1.3) : boîte de dialogue ouverte, diaporama, enregistrement.</summary>
public enum HostBusyReason { None, ModalDialog, SlideShow, Saving, NotResponding }

/// <summary>Accès en liaison tardive à un objet COM (IDispatch) : remplaçable par un modèle objet simulé dans les tests.</summary>
public interface IComInvoker
{
    object? Get(object target, string property, params object[] args);
    object? Call(object target, string method, params object[] args);
    void Set(object target, string property, object value);
    void Release(object? o);
}

/// <summary>Annonce à l'auteur d'une écriture faite dans PowerPoint (bandeau de la fenêtre de l'outil, §1.17).</summary>
public sealed record HostWriteAnnouncement(string Kind, long? SlideId, int? ShapeId, WriteStatus Status, string? Reason);
