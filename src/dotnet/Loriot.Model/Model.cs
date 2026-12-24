// IF-1 — Modèle interne côté C# (architecture §3.2). Mêmes noms que les types TS (camelCase à la sérialisation)
// et que le schéma publié src/schema/loriot-model.schema.json. Ordre de déclaration = ordre d'écriture (§3.3).
// Unités : EMU, 60 000es de degré, 100 000 = 100 %, millisecondes ; couleurs "RRGGBBAA".
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace Loriot.Model;

public sealed class PresentationModel
{
    public string Format { get; set; } = "loriot.model";
    public string SchemaVersion { get; set; } = "1.0.0";
    public string ConverterVersion { get; set; } = "0.1.0";
    public string? HostBuild { get; set; }
    public Size SlideSize { get; set; } = new();
    public Theme Theme { get; set; } = new();
    public List<FontInventoryEntry> Fonts { get; set; } = new();
    public List<MediaAsset> Media { get; set; } = new();
    public List<SlideModel> Slides { get; set; } = new();
    public List<CustomShow> CustomShows { get; set; } = new();
    public List<Diagnostic> Diagnostics { get; set; } = new();
}

public sealed class Size { public long Cx { get; set; } public long Cy { get; set; } }
public sealed class Theme
{
    public SortedDictionary<string, string> Colors { get; set; } = new(StringComparer.Ordinal);
    public ThemeFonts Fonts { get; set; } = new();
}
public sealed class ThemeFonts { public FontRef Major { get; set; } = new(); public FontRef Minor { get; set; } = new(); }
public sealed class FontRef { public string Latin { get; set; } = "Calibri"; public string? Ea { get; set; } public string? Cs { get; set; } }
public sealed class FontInventoryEntry { public string Name { get; set; } = ""; public bool Embeddable { get; set; } public bool Present { get; set; } public bool EmbeddedInPptx { get; set; } public int? FsType { get; set; } }
public sealed class MediaAsset
{
    public string Id { get; set; } = ""; public string Type { get; set; } = "video";
    public MediaSource Source { get; set; } = new(); public string Mime { get; set; } = ""; public long? DurationMs { get; set; } public bool BrowserPlayable { get; set; }
}
public sealed class MediaSource { public string? EmbeddedHash { get; set; } public string? LinkPath { get; set; } public string? Online { get; set; } }
public sealed class CustomShow { public string Id { get; set; } = ""; public string Name { get; set; } = ""; public List<string> Slides { get; set; } = new(); }
public sealed class Diagnostic
{
    public string Level { get; set; } = "info"; public string Code { get; set; } = ""; public string Message { get; set; } = "";
    public string? Slide { get; set; } public string? Object { get; set; } public string? XmlPath { get; set; }
}
public sealed class FidelityStatus
{
    public string Status { get; set; } = "exact"; public string? Reason { get; set; }
    public static FidelityStatus Exact => new();
    public static FidelityStatus Of(string s, string? r = null) => new() { Status = s, Reason = r };
}

// ---------- Remplissages, traits, tracés ----------
[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(NoFill), "none")]
[JsonDerivedType(typeof(SolidFill), "solid")]
[JsonDerivedType(typeof(GradFill), "grad")]
[JsonDerivedType(typeof(PatternFill), "pattern")]
[JsonDerivedType(typeof(ImageFill), "image")]
public abstract class Fill { }
public sealed class NoFill : Fill { }
public sealed class SolidFill : Fill { public string Color { get; set; } = "000000FF"; }
public sealed class GradFill : Fill { public string Kind { get; set; } = "linear"; public long Angle { get; set; } public List<GradStop> Stops { get; set; } = new(); public bool? Scaled { get; set; } public bool? Fixed { get; set; } public long[]? Focus { get; set; } }
public sealed class GradStop { public long Pos { get; set; } public string Color { get; set; } = "000000FF"; }
public sealed class PatternFill : Fill { public string Prst { get; set; } = ""; public string Fg { get; set; } = "000000FF"; public string Bg { get; set; } = "FFFFFFFF"; }
public sealed class ImageFill : Fill { public string Image { get; set; } = ""; public string Mode { get; set; } = "stretch"; public RectPct? SrcRect { get; set; } }
public sealed class RectPct { public long L { get; set; } public long T { get; set; } public long R { get; set; } public long B { get; set; } }

public sealed class Line
{
    public Fill Fill { get; set; } = new NoFill(); public long W { get; set; } public string? Dash { get; set; } public string? Cap { get; set; } public string? Join { get; set; } /* trait composé : dbl, thickThin, thinThick, tri */ public string? Cmpd { get; set; }
    public LineEnd? HeadEnd { get; set; } public LineEnd? TailEnd { get; set; }
}
public sealed class LineEnd { public string Type { get; set; } = "none"; public string? W { get; set; } public string? Len { get; set; } }

/// <summary>Commande de tracé, sérialisée en tableau ["M", x, y] / ["C", …] / ["Z"].</summary>
[JsonConverter(typeof(PathCommandConverter))]
public sealed class PathCommand
{
    public char Op { get; set; } public long[] Args { get; set; } = Array.Empty<long>();
    public PathCommand() { }
    public PathCommand(char op, params long[] args) { Op = op; Args = args; }
}

[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(SlideAction), "slide")]
[JsonDerivedType(typeof(FirstAction), "first")]
[JsonDerivedType(typeof(LastAction), "last")]
[JsonDerivedType(typeof(NextAction), "next")]
[JsonDerivedType(typeof(PrevAction), "prev")]
[JsonDerivedType(typeof(LastViewedAction), "lastViewed")]
[JsonDerivedType(typeof(EndShowAction), "endShow")]
[JsonDerivedType(typeof(UrlAction), "url")]
[JsonDerivedType(typeof(MailAction), "mail")]
[JsonDerivedType(typeof(FileAction), "file")]
[JsonDerivedType(typeof(CustomShowAction), "customShow")]
[JsonDerivedType(typeof(UnsupportedAction), "unsupported")]
public abstract class ActionBase { }
public sealed class SlideAction : ActionBase { public string Slide { get; set; } = ""; }
public sealed class FirstAction : ActionBase { }
public sealed class LastAction : ActionBase { }
public sealed class NextAction : ActionBase { }
public sealed class PrevAction : ActionBase { }
public sealed class LastViewedAction : ActionBase { }
public sealed class EndShowAction : ActionBase { }
public sealed class UrlAction : ActionBase { public string Url { get; set; } = ""; public string? Tooltip { get; set; } }
public sealed class MailAction : ActionBase { public string Url { get; set; } = ""; }
public sealed class FileAction : ActionBase { public string Path { get; set; } = ""; }
public sealed class CustomShowAction : ActionBase { public string Show { get; set; } = ""; }
public sealed class UnsupportedAction : ActionBase { public string What { get; set; } = "program"; }

public sealed class NodeActions { public ActionBase? Click { get; set; } public ActionBase? Hover { get; set; } public MediaRef? Sound { get; set; } public bool? Highlight { get; set; } }
public sealed class MediaRef { public string Media { get; set; } = ""; }

public sealed class VisualEffects
{
    public Shadow? OuterShadow { get; set; } public Shadow? InnerShadow { get; set; }
    public Glow? Glow { get; set; } public SoftEdge? SoftEdge { get; set; }
    public Reflection? Reflection { get; set; } public Bevel? Bevel { get; set; } public Scene3d? Scene3d { get; set; }
}
public sealed class Shadow { public string Color { get; set; } = "00000080"; public long Blur { get; set; } public long Dist { get; set; } public long Dir { get; set; } /// <summary>Ombre agrandie ou inclinée (100000 = taille de l'objet, angles en 60000es de degré), à partir du point `Algn`.</summary>
    public long? Sx { get; set; } public long? Sy { get; set; } public long? Kx { get; set; } public long? Ky { get; set; } public string? Algn { get; set; } public bool? Fixed { get; set; } }
public sealed class Glow { public string Color { get; set; } = "FFFF00FF"; public long Rad { get; set; } }
public sealed class SoftEdge { public long Rad { get; set; } }
public sealed class Reflection { public long StA { get; set; } public long EndA { get; set; } public long Dist { get; set; } public long EndPos { get; set; } public long? StPos { get; set; } public long? Blur { get; set; } public long? Sy { get; set; } public bool? Fixed { get; set; } }
public sealed class Bevel { public string Prst { get; set; } = "circle"; public long W { get; set; } public long H { get; set; } public string? Material { get; set; } }
public sealed class Scene3d { public string Camera { get; set; } = ""; public long? RotX { get; set; } public long? RotY { get; set; } public long? RotZ { get; set; } public long? Fov { get; set; } }

// ---------- Texte ----------
public sealed class Run
{
    public string Text { get; set; } = ""; public FontRef Font { get; set; } = new(); public long Size { get; set; } = 1800;
    public bool? B { get; set; } public bool? I { get; set; } public string? U { get; set; } public string? Strike { get; set; }
    public Fill Fill { get; set; } = new SolidFill(); public Line? Outline { get; set; } public VisualEffects? Effects { get; set; }
    public long? Baseline { get; set; } public long? Spc { get; set; } public string? Cap { get; set; } public string? Lang { get; set; } public ActionBase? Link { get; set; }
    /// <summary>Surlignage, et couleur propre du soulignement.</summary>
    public string? Highlight { get; set; } public string? UColor { get; set; }
}
public sealed class Bullet { public string Kind { get; set; } = "none"; public string? Char { get; set; } public string? Scheme { get; set; } public long? StartAt { get; set; } public FontRef? Font { get; set; } public string? Color { get; set; } public long? SizePct { get; set; } public long? SizePts { get; set; } }
public sealed class Spacing { public long? Pct { get; set; } public long? Pts { get; set; } }
public sealed class Paragraph
{
    public long Level { get; set; } public string Align { get; set; } = "l"; public long Indent { get; set; } public long MarL { get; set; }
    public long SpcBef { get; set; } public long SpcAft { get; set; } public Spacing LnSpc { get; set; } = new() { Pct = 100000 };
    public Bullet? Bullet { get; set; } public List<Run> Runs { get; set; } = new(); public string? Lang { get; set; }
}
public sealed class TextLine { public long Paragraph { get; set; } public long Start { get; set; } public long Length { get; set; } public Box Box { get; set; } = new(); public long Baseline { get; set; } public long? JustifyExtra { get; set; } }
public sealed class Box { public long X { get; set; } public long Y { get; set; } public long Cx { get; set; } public long Cy { get; set; } }
public sealed class BodyPr
{
    public long[] Insets { get; set; } = { 91440, 45720, 91440, 45720 }; public string Anchor { get; set; } = "t"; public bool Wrap { get; set; } = true;
    public Warp? Warp { get; set; } public string? Vert { get; set; } public Autofit? Autofit { get; set; } public long? Columns { get; set; } public long? ColumnGap { get; set; } public bool? AnchorCtr { get; set; } public long? Rot { get; set; } public bool? Upright { get; set; }
}
/// <summary>Déformation d'un texte décoratif (prstTxWarp) et ses réglages.</summary>
public sealed class Warp { public string Prst { get; set; } = "textPlain"; public Dictionary<string, long> Adj { get; set; } = new(); }
public sealed class Autofit { public long FontScale { get; set; } = 100000; public long LnSpcReduction { get; set; } }
public sealed class TextLayout { public string Source { get; set; } = "host"; public List<TextLine> Lines { get; set; } = new(); }
public sealed class TextBody { public BodyPr BodyPr { get; set; } = new(); public List<Paragraph> Paragraphs { get; set; } = new(); public TextLayout? Layout { get; set; } }

// ---------- Scène ----------
public sealed class Xfrm { public long X { get; set; } public long Y { get; set; } public long Cx { get; set; } public long Cy { get; set; } public long Rot { get; set; } public bool FlipH { get; set; } public bool FlipV { get; set; } }
public sealed class Placeholder { public string Type { get; set; } = "body"; public long? Idx { get; set; } }
public sealed class SourceRef { public string XmlPath { get; set; } = ""; public List<JsonNode>? RawExt { get; set; } }

[JsonPolymorphic(TypeDiscriminatorPropertyName = "kind")]
[JsonDerivedType(typeof(ShapeNode), "shape")]
[JsonDerivedType(typeof(ConnectorNode), "connector")]
[JsonDerivedType(typeof(PictureNode), "picture")]
[JsonDerivedType(typeof(GroupNode), "group")]
[JsonDerivedType(typeof(TableNode), "table")]
[JsonDerivedType(typeof(MediaNode), "media")]
[JsonDerivedType(typeof(StaticObjectNode), "static")]
[JsonDerivedType(typeof(DiagramNode), "diagram")]
[JsonDerivedType(typeof(ChartNode), "chart")]
[JsonDerivedType(typeof(MathNode), "math")]
public abstract class SceneNode
{
    public string Id { get; set; } = ""; public string Name { get; set; } = ""; public string Origin { get; set; } = "slide"; public Placeholder? Placeholder { get; set; }
    public Xfrm Xfrm { get; set; } = new(); public bool Hidden { get; set; } public string? AltText { get; set; } public bool? Decorative { get; set; } public string? Lang { get; set; }
    public NodeActions? Action { get; set; } public VisualEffects? Effects { get; set; } public FidelityStatus Fidelity { get; set; } = new();
    public SourceRef? Source { get; set; }
    /// <summary>Objets contenus : groupe, diagramme.</summary>
    [JsonIgnore] public virtual List<SceneNode>? Kids => null;
}
/// <summary>Géométrie : prédéfinie {preset, adj} ou libre {custom:{w,h,paths}} (sérialisée sans discriminant par <see cref="GeometryConverter"/>).</summary>
[JsonConverter(typeof(GeometryConverter))]
public sealed class Geometry
{
    public string? Preset { get; set; } public SortedDictionary<string, long> Adj { get; set; } = new(StringComparer.Ordinal);
    public CustomGeometry? Custom { get; set; }
}
public sealed class CustomGeometry
{
    public long W { get; set; } public long H { get; set; } public List<List<PathCommand>> Paths { get; set; } = new();
    /// <summary>Réglages de chaque tracé, dans l'ordre ; absent si tous ont le fond et le contour de la forme.</summary>
    public List<PathPart>? Parts { get; set; }
    /// <summary>Zone du texte (gauche, haut, droite, bas) en fractions de la forme ; absente si c'est toute la forme.</summary>
    public double[]? Rect { get; set; }
}
/// <summary>Fond : none, lighten, lightenLess, darken, darkenLess (absent : celui de la forme) ; contour : faux s'il n'est pas tracé.</summary>
public sealed class PathPart { public string? Fill { get; set; } public bool? Stroke { get; set; } }
public class ShapeNode : SceneNode { public Geometry Geometry { get; set; } = new() { Preset = "rect" }; public Fill Fill { get; set; } = new NoFill(); public Line Line { get; set; } = new(); public TextBody? Text { get; set; }
    /// <summary>Zone du texte quand le fichier la donne (diagrammes), relative à la forme ; et identifiant du nœud dans son diagramme.</summary>
    public Box? TextBox { get; set; } public string? Part { get; set; } }
public sealed class ConnectorNode : SceneNode { public Geometry Geometry { get; set; } = new() { Preset = "line" }; public Line Line { get; set; } = new(); }
public sealed class PictureAdjust { public long? Brightness { get; set; } public long? Contrast { get; set; } public bool? Grayscale { get; set; } public string? Recolor { get; set; } public long? Alpha { get; set; } }
public sealed class PictureNode : SceneNode
{
    public string Image { get; set; } = ""; public bool? Vector { get; set; } public RectPct? SrcRect { get; set; } public Geometry? Geometry { get; set; }
    public PictureAdjust? Adjust { get; set; } public bool? Animated { get; set; } public Line? Line { get; set; } public bool? Missing { get; set; }
}
public sealed class GroupNode : SceneNode { [JsonIgnore] public override List<SceneNode>? Kids => Children; public List<SceneNode> Children { get; set; } = new(); public Point ChOff { get; set; } = new(); public Size ChExt { get; set; } = new(); }
public sealed class Point { public long X { get; set; } public long Y { get; set; } }
public sealed class TableCell
{
    public TextBody? Text { get; set; } public Fill Fill { get; set; } = new NoFill(); public long? GridSpan { get; set; } public long? RowSpan { get; set; }
    public bool? HMerge { get; set; } public bool? VMerge { get; set; } public CellBorders? Borders { get; set; }
}
public sealed class CellBorders { public Line? L { get; set; } public Line? R { get; set; } public Line? T { get; set; } public Line? B { get; set; } /* diagonales */ public Line? Down { get; set; } public Line? Up { get; set; } }
public sealed class TableRow { public long H { get; set; } public List<TableCell> Cells { get; set; } = new(); }
public sealed class TableNode : SceneNode { public List<long> Cols { get; set; } = new(); public List<TableRow> Rows { get; set; } = new(); public Fill? Fill { get; set; } public bool FirstRowHeader { get; set; } public bool? FirstColHeader { get; set; } }
// ---------- Graphiques (F-007) ----------
/// <summary>Textes d'un graphique : un seul passage d'exemple porte la police, la taille et la couleur ; `BodyPr.Rot` l'inclinaison.</summary>
public sealed class ChartText { public TextBody Text { get; set; } = new(); public Box? Box { get; set; } public bool? Overlay { get; set; } public Fill? Fill { get; set; } public Line? Line { get; set; } }
public sealed class ChartLegend { public string Pos { get; set; } = "r"; /* min, ctr ou max le long du bord */ public string? Align { get; set; } public TextBody Style { get; set; } = new(); public Box? Box { get; set; } public bool? Overlay { get; set; } public List<long>? Hidden { get; set; } public Fill? Fill { get; set; } public Line? Line { get; set; } }
public sealed class ChartMarker { public string Symbol { get; set; } = "none"; public long Size { get; set; } = 5; public Fill Fill { get; set; } = new NoFill(); public Line? Line { get; set; } }
public sealed class ChartPoint { public long Idx { get; set; } public Fill? Fill { get; set; } public Line? Line { get; set; } public long? Explosion { get; set; } public ChartMarker? Marker { get; set; } }
public sealed class ChartLabel { public long Idx { get; set; } public bool? Deleted { get; set; } public string? Pos { get; set; } public TextBody? Text { get; set; } /* décalage par rapport à la place automatique, en fraction du graphique */ public double? Dx { get; set; } public double? Dy { get; set; } }
public sealed class ChartLabels { public bool? Val { get; set; } public bool? Cat { get; set; } public bool? Ser { get; set; } public bool? Pct { get; set; } public bool? Key { get; set; } public string? Pos { get; set; } public string Sep { get; set; } = "; "; public string? Format { get; set; } public TextBody Style { get; set; } = new(); public Fill? Fill { get; set; } public Line? Line { get; set; } public List<ChartLabel>? Items { get; set; } }
public sealed class ChartTrend { public string Type { get; set; } = "linear"; public long? Order { get; set; } public long? Period { get; set; } public double? Forward { get; set; } public double? Backward { get; set; } public Line Line { get; set; } = new(); }
public sealed class ChartErrors { public string Dir { get; set; } = "y"; public string Type { get; set; } = "both"; public string Kind { get; set; } = "fixedVal"; public double Value { get; set; } public List<double?>? Plus { get; set; } public List<double?>? Minus { get; set; } public bool? NoCap { get; set; } public Line Line { get; set; } = new(); }
public sealed class ChartSeries
{
    public long Idx { get; set; } public string Name { get; set; } = ""; public List<string>? Cats { get; set; } public List<double?> Values { get; set; } = new(); public List<double?>? Xs { get; set; } public List<double?>? Sizes { get; set; }
    public string? Format { get; set; } public Fill Fill { get; set; } = new NoFill(); public Line? Line { get; set; } public ChartMarker? Marker { get; set; } public string? Shape { get; set; } public bool? Smooth { get; set; } public long? Explosion { get; set; }
    public List<ChartPoint>? Points { get; set; } public ChartLabels? Labels { get; set; } public List<ChartTrend>? Trends { get; set; } public List<ChartErrors>? Errors { get; set; } public ChartExtra? Extra { get; set; }
}
/// <summary>Ce qui est propre aux graphiques récents : cascade, compartimentage, rayons de soleil, histogramme, boîtes à moustaches, entonnoir.</summary>
public sealed class ChartExtra
{
    /// <summary>cascade : points qui sont des totaux</summary>
    public List<long>? Totals { get; set; } public bool? NoConnectors { get; set; }
    /// <summary>couleurs automatiques : hausse, baisse, total, ou une par branche</summary>
    public List<Fill>? Fills { get; set; }
    /// <summary>hiérarchie : noms par niveau, de la feuille à la branche</summary>
    public List<List<string>>? Levels { get; set; }
    /// <summary>nom des branches : overlapping, banner ou none</summary>
    public string? Parents { get; set; }
    public bool? Inclusive { get; set; } public bool? MeanLine { get; set; } public bool? MeanMark { get; set; } public bool? Inner { get; set; } public bool? Outliers { get; set; }
}
/// <summary>Vue d'un graphique en volume : angles en degrés, proportions en pourcentage, murs et sol.</summary>
public sealed class ChartView3d
{
    public double RotX { get; set; } public double RotY { get; set; } public bool? RightAngle { get; set; } public double? Perspective { get; set; } public double? Height { get; set; } public double? Depth { get; set; } public double? GapDepth { get; set; }
    public Fill? FloorFill { get; set; } public Line? FloorLine { get; set; } public Fill? SideFill { get; set; } public Line? SideLine { get; set; } public Fill? BackFill { get; set; } public Line? BackLine { get; set; }
}
public sealed class ChartGroup
{
    /// <summary>bar, line, area, pie, doughnut, scatter, bubble, radar, stock ; récents : waterfall, treemap, sunburst, histogram, box, funnel</summary>
    public string Type { get; set; } = "bar"; public bool? Horizontal { get; set; } public string? Grouping { get; set; } public long? Gap { get; set; } public long? Overlap { get; set; } public string? Shape { get; set; } public long? Hole { get; set; } public long? FirstAngle { get; set; } public string? Style { get; set; } public long? Scale { get; set; }
    public string? CatAxis { get; set; } public string? ValAxis { get; set; } public List<ChartSeries> Series { get; set; } = new(); public Line? HighLow { get; set; } public Line? Drop { get; set; } public Fill? Up { get; set; } public Fill? Down { get; set; } public Line? UpDownLine { get; set; }
}
public sealed class ChartAxis
{
    public string Id { get; set; } = ""; public string Kind { get; set; } = "val"; public string Pos { get; set; } = "l"; public string? Cross { get; set; } public bool? Deleted { get; set; } public bool? Reverse { get; set; }
    public double? Min { get; set; } public double? Max { get; set; } public double? Major { get; set; } public double? Minor { get; set; } public double? Log { get; set; } public string? Crosses { get; set; } public double? CrossesAt { get; set; } public bool? Between { get; set; }
    public Line? Line { get; set; } public Line? Grid { get; set; } public Line? MinorGrid { get; set; } public string Tick { get; set; } = "out"; public string MinorTick { get; set; } = "none"; public string Labels { get; set; } = "nextTo"; public string? Format { get; set; } public TextBody Style { get; set; } = new(); public ChartText? Title { get; set; } public long? Skip { get; set; }
}
/// <summary>Graphique : données et mise en forme ; `Plot` = cadre intérieur du tracé, `Read` = échelles effectives, lus dans l'hôte quand il est là.</summary>
public sealed class ChartNode : SceneNode
{
    public Fill? Fill { get; set; } public Line? Line { get; set; } public bool? Rounded { get; set; } public ChartText? Title { get; set; } public ChartLegend? Legend { get; set; } public Box? Plot { get; set; } public Fill? PlotFill { get; set; } public Line? PlotLine { get; set; }
    public List<ChartGroup> Groups { get; set; } = new(); public List<ChartAxis> Axes { get; set; } = new(); public string? Blanks { get; set; } public ChartView3d? View3d { get; set; }
    /// <summary>graphique récent (cascade, compartimentage…) : dessin et place des parties propres à ces types</summary>
    public bool? Recent { get; set; }
}
/// <summary>Diagramme structuré : une forme par nœud et par connecteur (F-007).</summary>
public sealed class DiagramNode : SceneNode { public List<SceneNode> Children { get; set; } = new(); [JsonIgnore] public override List<SceneNode>? Kids => Children; }
public sealed class MediaNode : SceneNode
{
    public string Media { get; set; } = ""; public string? Poster { get; set; }
    public Trim Trim { get; set; } = new(); public FadeMs Fade { get; set; } = new(); public long Volume { get; set; } = 100000; public bool Muted { get; set; }
    public List<Bookmark> Bookmarks { get; set; } = new(); public Playback Playback { get; set; } = new(); public List<Caption> Captions { get; set; } = new();
    /// <summary>son enregistré par « Enregistrer le diaporama » de PowerPoint (`p:audio/@isNarration`)</summary>
    public bool? Narration { get; set; }
}
public sealed class Trim { public long StartMs { get; set; } public long EndMs { get; set; } }
public sealed class FadeMs { public long InMs { get; set; } public long OutMs { get; set; } }
public sealed class Bookmark { public string Name { get; set; } = ""; public long TimeMs { get; set; } }
public sealed class Caption { public string? Lang { get; set; } public string Label { get; set; } = ""; public string Vtt { get; set; } = ""; }
public sealed class Playback
{
    public string Start { get; set; } = "inClickSequence"; public bool FullScreen { get; set; } public bool HideWhileNotPlaying { get; set; } public bool Loop { get; set; }
    public bool Rewind { get; set; } public bool PauseSlideshow { get; set; } public AcrossSlides? AcrossSlides { get; set; } public bool ShowControls { get; set; } = true;
}
public sealed class AcrossSlides { public long StopAfterSlides { get; set; } }
public sealed class StaticObjectNode : SceneNode { public string? Image { get; set; } public string ObjectKind { get; set; } = "other"; }
public sealed class MathNode : SceneNode { public string Mathml { get; set; } = ""; public string Linear { get; set; } = ""; }

// ---------- Chronologie ----------
public sealed class TextTarget { public long[]? Paragraphs { get; set; } public long[]? Range { get; set; } }
public sealed class EffectTarget { public string Node { get; set; } = ""; public TextTarget? Text { get; set; } public bool? Background { get; set; } }
public sealed class Repeat { public long? Count { get; set; } public bool? UntilNextClick { get; set; } public bool? UntilEndOfSlide { get; set; } public bool? Indefinite { get; set; } public long? DurMs { get; set; } }
public sealed class IterateDelay { public long? Pct { get; set; } public long? Ms { get; set; } }
public sealed class Iterate { public string Unit { get; set; } = "el"; public IterateDelay Delay { get; set; } = new() { Pct = 0 }; public bool Backwards { get; set; } }
public sealed class Build { public long Level { get; set; } public bool AnimateBackground { get; set; } public bool Reverse { get; set; } public long? AutoAfterMs { get; set; } }
public sealed class After { public string Kind { get; set; } = "none"; public string? Color { get; set; } }
public sealed class EffectSound { public MediaRef? Media { get; set; } public string? Builtin { get; set; } public bool StopPrevious { get; set; } }
public sealed class EffectSource { public string? PresetClass { get; set; } public long? PresetId { get; set; } public long? PresetSubtype { get; set; } public long? OmEffectType { get; set; } public string? OmDisplayName { get; set; } }
public sealed class FallbackSegmentRef
{
    public string CacheKey { get; set; } = ""; public string Mode { get; set; } = "spriteAlpha"; public Box Region { get; set; } = new();
    public long BeginMs { get; set; } public long DurMs { get; set; } public long Fps { get; set; } = 30;
    public string? Asset { get; set; } public long? Columns { get; set; } public long? Frames { get; set; }
}

public sealed class Effect
{
    public string Id { get; set; } = ""; public string Kind { get; set; } = "generic"; public string Cls { get; set; } = "entr";
    public SortedDictionary<string, JsonNode?> Options { get; set; } = new(StringComparer.Ordinal);
    public EffectTarget Target { get; set; } = new(); public string Start { get; set; } = "onClick"; public long DelayMs { get; set; } public long DurMs { get; set; }
    public Repeat? Repeat { get; set; } public bool? AutoReverse { get; set; } public bool? Rewind { get; set; } public string Restart { get; set; } = "always";
    public long Accel { get; set; } public long Decel { get; set; } public long? BounceEnd { get; set; } public long Speed { get; set; } = 100000;
    public Iterate? Iterate { get; set; } public Build? Build { get; set; } public After? After { get; set; } public EffectSound? Sound { get; set; }
    public List<Behavior> Behaviors { get; set; } = new(); public FidelityStatus Fidelity { get; set; } = new(); public FallbackSegmentRef? Fallback { get; set; }
    public EffectSource Source { get; set; } = new();
}

[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(MotionBehavior), "motion")]
[JsonDerivedType(typeof(ScaleBehavior), "scale")]
[JsonDerivedType(typeof(RotateBehavior), "rotate")]
[JsonDerivedType(typeof(ColorBehavior), "color")]
[JsonDerivedType(typeof(PropertyBehavior), "property")]
[JsonDerivedType(typeof(FilterBehavior), "filter")]
[JsonDerivedType(typeof(SetBehavior), "set")]
[JsonDerivedType(typeof(CommandBehavior), "command")]
public abstract class Behavior
{
    public long BeginMs { get; set; } public long DurMs { get; set; } public long Accel { get; set; } public long Decel { get; set; } public bool AutoRev { get; set; }
    public List<long[]>? TimeFilter { get; set; }
    public long? RepeatCount { get; set; } public string Additive { get; set; } = "base"; public string Accumulate { get; set; } = "none"; public string Fill { get; set; } = "hold";
}
public sealed class MotionBehavior : Behavior { public List<PathCommand> Path { get; set; } = new(); public string Origin { get; set; } = "layout"; public bool RotateWithPath { get; set; } public string? PathEditMode { get; set; } }
public sealed class ScaleBehavior : Behavior { public long[]? From { get; set; } public long[]? To { get; set; } public long[]? By { get; set; } }
public sealed class RotateBehavior : Behavior { public long? From { get; set; } public long? To { get; set; } public long? By { get; set; } }
public sealed class ColorBehavior : Behavior { public string Attr { get; set; } = "fillcolor"; public string Space { get; set; } = "rgb"; public string? From { get; set; } public string? To { get; set; } public bool? Ccw { get; set; } public long[]? By { get; set; } }
public sealed class AnimKey { public long T { get; set; } public string V { get; set; } = ""; public string? Fmla { get; set; } }
public sealed class PropertyBehavior : Behavior { public string Attr { get; set; } = ""; public string ValueType { get; set; } = "num"; public List<AnimKey> Keys { get; set; } = new(); public string CalcMode { get; set; } = "lin"; }
public sealed class FilterBehavior : Behavior { public string Filter { get; set; } = "fade"; public bool Reveal { get; set; } = true; public string? Params { get; set; } }
public sealed class SetBehavior : Behavior { public string Attr { get; set; } = ""; public string To { get; set; } = ""; }
public sealed class CommandBehavior : Behavior { public string CmdType { get; set; } = "verb"; public string Cmd { get; set; } = ""; }

public sealed class Step { public long Index { get; set; } public List<Effect> Effects { get; set; } = new(); }
public sealed class Trigger { public string Kind { get; set; } = "shapeClick"; public string? Shape { get; set; } public string? Media { get; set; } public string? Bookmark { get; set; } }
public sealed class InteractiveSequence { public string Id { get; set; } = ""; public Trigger Trigger { get; set; } = new(); public List<Effect> Effects { get; set; } = new(); }
public sealed class SlideTiming { public JsonNode? Raw { get; set; } public List<Step> Main { get; set; } = new(); public List<InteractiveSequence> Interactive { get; set; } = new(); public bool FirstStepAutomatic { get; set; }
    /// <summary>avances au clic enregistrées par PowerPoint (`p14:showEvtLst`), en ms, transition exclue</summary>
    public List<long>? Recorded { get; set; } }
public sealed class Advance { public bool OnClick { get; set; } = true; public long? AfterMs { get; set; } }
public sealed class TransitionSound { public MediaRef? Media { get; set; } public bool LoopUntilNext { get; set; } public bool StopPrevious { get; set; } }
public sealed class TransitionSource { public string Element { get; set; } = ""; public List<JsonNode>? RawExt { get; set; } }
public sealed class Transition
{
    public string Kind { get; set; } = "none"; public SortedDictionary<string, JsonNode?> Options { get; set; } = new(StringComparer.Ordinal); public long DurMs { get; set; }
    public TransitionSound? Sound { get; set; } public Advance Advance { get; set; } = new(); public string? InheritedFrom { get; set; }
    public FidelityStatus Fidelity { get; set; } = new(); public FallbackSegmentRef? Fallback { get; set; } public TransitionSource Source { get; set; } = new();
}
public sealed class SlideTitle { public string Auto { get; set; } = ""; public string Source { get; set; } = "default"; }
public sealed class SlideModel
{
    public string Key { get; set; } = ""; public long Index { get; set; } public string Fingerprint { get; set; } = ""; public bool Hidden { get; set; }
    public SlideTitle Title { get; set; } = new(); public Fill Background { get; set; } = new SolidFill { Color = "FFFFFFFF" };
    public List<SceneNode> Layers { get; set; } = new(); public List<string> ReadingOrder { get; set; } = new();
    public Transition? Transition { get; set; } public SlideTiming Timing { get; set; } = new(); public TextBody? Notes { get; set; }
}
