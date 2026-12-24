// IF-1 — Types du modèle interne (architecture §3.2), côté TypeScript.
// Source de vérité : src/schema/loriot-model.schema.json. Ce fichier est tenu aligné
// (test `schema-alignment.test.ts` : chaque propriété déclarée ici existe dans le schéma).
// Unités : longueurs en EMU (1 pt = 12 700 ; 1 px CSS = 9 525), angles en 60 000es de degré,
// pourcentages en millièmes de pour cent (100000 = 100 %), temps en millisecondes.

export type SlideKey = string;      // "s<sldId>"
export type ObjectId = string;      // "s<sldId>/o<id>", "l<i>/o<id>", "m<i>/o<id>"
export type EffectId = string;      // "s<sldId>/e<cTn id>"
/** Couleur "RRGGBBAA" (hexadécimal, sRGB). */
export type Rgba = string;

export interface FontRef { latin: string; ea?: string; cs?: string }

export type Fill =
  | { type: 'none' }
  | { type: 'solid'; color: Rgba }
  | { type: 'grad'; kind: 'linear' | 'circle' | 'rect'; angle: number; stops: { pos: number; color: Rgba }[]; /** angle étiré avec la forme */ scaled?: boolean; /** ne tourne pas avec la forme */ fixed?: boolean; /** foyer d'un dégradé rayonnant : marges gauche, haut, droite, bas (100000 = la forme) */ focus?: number[] }
  | { type: 'pattern'; prst: string; fg: Rgba; bg: Rgba }
  | { type: 'image'; image: string; mode: 'stretch' | 'tile'; srcRect?: { l: number; t: number; r: number; b: number } };

export interface Line {
  fill: Fill; w: number; dash?: string; cap?: 'flat' | 'rnd' | 'sq'; join?: 'miter' | 'round' | 'bevel'; cmpd?: string;
  headEnd?: { type: string; w?: string; len?: string }; tailEnd?: { type: string; w?: string; len?: string };
}

/** Commande de tracé ; coordonnées en EMU relatives à la boîte de l'objet (géométrie libre)
 *  ou en 100 000es de la taille de la diapositive (trajectoires). Arcs convertis en cubiques à la conversion. */
export type PathCommand = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];

export type Action =
  | { kind: 'slide'; slide: SlideKey } | { kind: 'first' } | { kind: 'last' } | { kind: 'next' } | { kind: 'prev' }
  | { kind: 'lastViewed' } | { kind: 'customShow'; show: string } | { kind: 'url'; url: string; tooltip?: string }
  | { kind: 'mail'; url: string } | { kind: 'file'; path: string } | { kind: 'endShow' }
  | { kind: 'unsupported'; what: 'program' | 'macro' | 'ole' };

export interface MediaRef { media: string }

export interface VisualEffects {
  outerShadow?: { color: Rgba; blur: number; dist: number; dir: number; sx?: number; sy?: number; kx?: number; ky?: number; algn?: string; fixed?: boolean };
  innerShadow?: { color: Rgba; blur: number; dist: number; dir: number; sx?: number; sy?: number; kx?: number; ky?: number; algn?: string; fixed?: boolean };
  glow?: { color: Rgba; rad: number };
  softEdge?: { rad: number };
  reflection?: { stA: number; endA: number; dist: number; endPos: number; stPos?: number; blur?: number; sy?: number; fixed?: boolean };
  bevel?: { prst: string; w: number; h: number; material?: string };
  scene3d?: { camera: string; rotX?: number; rotY?: number; rotZ?: number; fov?: number };
}

export type FidelityLevel = 'exact' | 'approx' | 'fallback' | 'unsupported';
export interface FidelityStatus { status: FidelityLevel; reason?: string }

export interface Diagnostic { level: 'info' | 'warning' | 'error'; code: string; message: string; slide?: SlideKey; object?: ObjectId; xmlPath?: string }

// ---------- Texte ----------
export interface Run {
  text: string; font: FontRef; size: number; b?: boolean; i?: boolean; u?: string; strike?: string;
  fill: Fill; outline?: Line; effects?: VisualEffects; baseline?: number; spc?: number; cap?: string; lang?: string; link?: Action; highlight?: Rgba; uColor?: Rgba;
}
export interface Bullet { kind: 'char' | 'autoNum' | 'none'; char?: string; scheme?: string; startAt?: number; font?: FontRef; color?: Rgba; sizePct?: number; sizePts?: number }
export type Spacing = { pct: number } | { pts: number };
export interface Paragraph {
  level: number; align: string; indent: number; marL: number; spcBef: number; spcAft: number; lnSpc: Spacing;
  bullet?: Bullet; runs: Run[]; lang?: string;
}
export interface TextLine {
  paragraph: number; start: number; length: number;
  /** Boîte de la ligne en EMU, relative au coin haut-gauche de l'objet. */
  box: { x: number; y: number; cx: number; cy: number }; baseline: number; justifyExtra?: number;
}
export interface TextBody {
  bodyPr: { insets: [number, number, number, number]; anchor: 't' | 'ctr' | 'b'; wrap: boolean; vert?: string;
    autofit?: { fontScale: number; lnSpcReduction: number }; columns?: number; columnGap?: number; anchorCtr?: boolean; rot?: number; upright?: boolean; /** texte décoratif déformé */ warp?: { prst: string; adj: Record<string, number> } };
  paragraphs: Paragraph[];
  layout?: { source: 'host' | 'engine'; lines: TextLine[] };
}

// ---------- Scène ----------
export interface Xfrm { x: number; y: number; cx: number; cy: number; rot: number; flipH: boolean; flipV: boolean }
export interface NodeBase {
  id: ObjectId; name: string; origin: 'slide' | 'layout' | 'master'; placeholder?: { type: string; idx?: number };
  xfrm: Xfrm; hidden: boolean; altText?: string; decorative?: boolean; lang?: string;
  action?: { click?: Action; hover?: Action; sound?: MediaRef; highlight?: boolean };
  effects?: VisualEffects; fidelity: FidelityStatus;
  source?: { xmlPath: string; rawExt?: unknown[] };
}
export type Geometry = { preset: string; adj: Record<string, number> } | { custom: { w: number; h: number; paths: PathCommand[][]; parts?: { fill?: string; stroke?: boolean }[]; rect?: number[] } };
export interface ShapeNode extends NodeBase { kind: 'shape'; geometry: Geometry; fill: Fill; line: Line; text?: TextBody; textBox?: { x: number; y: number; cx: number; cy: number }; /** nœud de diagramme */ part?: string }
export interface PictureNode extends NodeBase {
  kind: 'picture'; image: string; vector?: boolean; srcRect?: { l: number; t: number; r: number; b: number };
  geometry?: Geometry; adjust?: { brightness?: number; contrast?: number; grayscale?: boolean; recolor?: Rgba; alpha?: number };
  animated?: boolean; line?: Line; missing?: boolean;
}
export interface GroupNode extends NodeBase { kind: 'group'; children: SceneNode[]; chOff: { x: number; y: number }; chExt: { cx: number; cy: number } }
export interface TableCell { text?: TextBody; fill: Fill; gridSpan?: number; rowSpan?: number; hMerge?: boolean; vMerge?: boolean;
  borders?: { l?: Line; r?: Line; t?: Line; b?: Line; down?: Line; up?: Line } }
export interface TableNode extends NodeBase { kind: 'table'; fill?: Fill; cols: number[]; rows: { h: number; cells: TableCell[] }[]; firstRowHeader: boolean; firstColHeader?: boolean }
type Rect4 = { x: number; y: number; cx: number; cy: number };
export interface ChartText { text: TextBody; box?: Rect4; overlay?: boolean; fill?: Fill; line?: Line }
export interface ChartMarker { symbol: string; size: number; fill: Fill; line?: Line }
export interface ChartPoint { idx: number; fill?: Fill; line?: Line; explosion?: number; marker?: ChartMarker }
export interface ChartLabels { val?: boolean; cat?: boolean; ser?: boolean; pct?: boolean; key?: boolean; pos?: string; sep: string; format?: string; style: TextBody; fill?: Fill; line?: Line; items?: { idx: number; deleted?: boolean; pos?: string; text?: TextBody; dx?: number; dy?: number }[] }
export interface ChartTrend { type: string; order?: number; period?: number; forward?: number; backward?: number; line: Line }
export interface ChartErrors { dir: string; type: string; kind: string; value: number; plus?: (number | null)[]; minus?: (number | null)[]; noCap?: boolean; line: Line }
export interface ChartSeries { idx: number; name: string; cats?: string[]; values: (number | null)[]; xs?: (number | null)[]; sizes?: (number | null)[]; format?: string; fill: Fill; line?: Line; marker?: ChartMarker; smooth?: boolean; shape?: string; explosion?: number; points?: ChartPoint[]; labels?: ChartLabels; trends?: ChartTrend[]; errors?: ChartErrors[]; extra?: ChartExtra }
/** Ce qui est propre aux graphiques récents (cascade, compartimentage, rayons de soleil, histogramme, boîtes, entonnoir). */
export interface ChartExtra { totals?: number[]; noConnectors?: boolean; fills?: Fill[]; levels?: string[][]; parents?: string; inclusive?: boolean; meanLine?: boolean; meanMark?: boolean; inner?: boolean; outliers?: boolean }
export interface ChartGroup { type: string; horizontal?: boolean; grouping?: string; gap?: number; overlap?: number; shape?: string; hole?: number; firstAngle?: number; style?: string; scale?: number; catAxis?: string; valAxis?: string; series: ChartSeries[]; highLow?: Line; drop?: Line; up?: Fill; down?: Fill; upDownLine?: Line }
export interface ChartAxis { id: string; kind: string; pos: string; cross?: string; deleted?: boolean; reverse?: boolean; min?: number; max?: number; major?: number; minor?: number; log?: number; crosses?: string; crossesAt?: number; between?: boolean; line?: Line; grid?: Line; minorGrid?: Line; tick: string; minorTick: string; labels: string; format?: string; style: TextBody; title?: ChartText; skip?: number }
/** Vue d'un graphique en volume ; angles en degrés, proportions en pourcentage. */
export interface ChartView3d { rotX: number; rotY: number; rightAngle?: boolean; perspective?: number; height?: number; depth?: number; gapDepth?: number; floorFill?: Fill; floorLine?: Line; sideFill?: Fill; sideLine?: Line; backFill?: Fill; backLine?: Line }
export interface ChartNode extends NodeBase { kind: 'chart'; fill?: Fill; line?: Line; rounded?: boolean; title?: ChartText; legend?: { pos: string; align?: string; style: TextBody; box?: Rect4; overlay?: boolean; hidden?: number[]; fill?: Fill; line?: Line }; plot?: Rect4; plotFill?: Fill; plotLine?: Line; groups: ChartGroup[]; axes: ChartAxis[]; blanks?: string; view3d?: ChartView3d; recent?: boolean }
export interface DiagramNode extends NodeBase { kind: 'diagram'; children: SceneNode[] }
export interface MediaNode extends NodeBase {
  kind: 'media'; media: string; poster?: string;
  trim: { startMs: number; endMs: number }; fade: { inMs: number; outMs: number }; volume: number; muted: boolean;
  bookmarks: { name: string; timeMs: number }[];
  playback: { start: 'inClickSequence' | 'auto' | 'onClick'; fullScreen: boolean; hideWhileNotPlaying: boolean; loop: boolean;
    rewind: boolean; pauseSlideshow: boolean; acrossSlides?: { stopAfterSlides: number }; showControls: boolean };
  captions: { lang?: string; label: string; vtt: string }[];
}
export interface ConnectorNode extends NodeBase { kind: 'connector'; geometry: Geometry; line: Line }
export interface MathNode extends NodeBase { kind: 'math'; mathml: string; linear: string }
export interface StaticObjectNode extends NodeBase { kind: 'static'; image?: string; objectKind: 'ole' | 'activeX' | 'legacyPlugin' | 'other' }
export type SceneNode = ShapeNode | PictureNode | GroupNode | TableNode | ChartNode | DiagramNode | MediaNode | ConnectorNode | MathNode | StaticObjectNode;

// ---------- Chronologie ----------
export type Behavior = (
  | { type: 'motion'; path: PathCommand[]; origin: 'parent' | 'layout'; rotateWithPath: boolean; pathEditMode?: string }
  | { type: 'scale'; from?: [number, number]; to?: [number, number]; by?: [number, number] }
  | { type: 'rotate'; from?: number; to?: number; by?: number }
  | { type: 'color'; attr: string; space: 'rgb' | 'hsl'; from?: Rgba; to?: Rgba; by?: number[]; /** teinte parcourue en sens antihoraire */ ccw?: boolean }
  | { type: 'property'; attr: string; valueType: 'num' | 'str' | 'clr'; keys: { t: number; v: string; fmla?: string }[]; calcMode: 'discrete' | 'lin' | 'fmla' }
  | { type: 'filter'; filter: string; reveal: boolean; /** attribut prLst (« gradientSize: 0.1 », « opacity: 0.5 ») */ params?: string }
  | { type: 'set'; attr: string; to: string }
  | { type: 'command'; cmdType: 'evt' | 'call' | 'verb'; cmd: string }
) & { beginMs: number; durMs: number; accel: number; decel: number; autoRev: boolean;
  /** Courbe de temps (p:cTn@tmFilter) : points (temps, progression) en 100 000es. */ timeFilter?: [number, number][];
  repeatCount?: number; additive: 'base' | 'sum' | 'replace' | 'mult'; accumulate: 'none' | 'always'; fill: 'remove' | 'freeze' | 'hold' };

export interface FallbackSegmentRef { cacheKey: string; mode: 'spriteAlpha' | 'videoOpaque'; region: { x: number; y: number; cx: number; cy: number };
  beginMs: number; durMs: number; fps: number;
  /** Ajout compatible (Dev A) : planche de sprites publiée (colonnes × lignes) ou vidéo. */
  asset?: string; columns?: number; frames?: number }

export interface Effect {
  id: EffectId; kind: string; cls: 'entr' | 'exit' | 'emph' | 'path' | 'verb' | 'media';
  options: Record<string, string | number | boolean>;
  target: { node: ObjectId; text?: { paragraphs?: [number, number]; range?: [number, number] }; background?: boolean };
  start: 'onClick' | 'withPrevious' | 'afterPrevious'; delayMs: number; durMs: number;
  repeat?: { count?: number; untilNextClick?: boolean; untilEndOfSlide?: boolean; indefinite?: boolean; durMs?: number };
  autoReverse?: boolean; rewind?: boolean; restart: 'always' | 'whenNotActive' | 'never';
  accel: number; decel: number; bounceEnd?: number; speed: number;
  iterate?: { unit: 'el' | 'wd' | 'lt'; delay: { pct: number } | { ms: number }; backwards: boolean };
  build?: { level: number; animateBackground: boolean; reverse: boolean; autoAfterMs?: number };
  after?: { kind: 'none' | 'dim' | 'hide' | 'hideOnNextClick'; color?: Rgba };
  sound?: { media?: MediaRef; builtin?: string; stopPrevious: boolean };
  behaviors: Behavior[];
  fidelity: FidelityStatus; fallback?: FallbackSegmentRef;
  source: { presetClass?: string; presetId?: number; presetSubtype?: number; omEffectType?: number; omDisplayName?: string };
}
export interface Step { index: number; effects: Effect[] }
export interface InteractiveSequence {
  id: string; trigger: { kind: 'shapeClick'; shape: ObjectId } | { kind: 'mediaBookmark'; media: ObjectId; bookmark: string };
  effects: Effect[];
}
export interface SlideTiming { raw?: unknown; main: Step[]; interactive: InteractiveSequence[]; firstStepAutomatic: boolean }

export interface Transition {
  kind: string; options: Record<string, string | boolean>; durMs: number;
  sound?: { media?: MediaRef; loopUntilNext: boolean; stopPrevious: boolean };
  advance: { onClick: boolean; afterMs?: number }; inheritedFrom?: 'layout' | 'master';
  fidelity: FidelityStatus; fallback?: FallbackSegmentRef; source: { element: string; rawExt?: unknown[] };
}

export interface MediaAsset { id: string; type: 'video' | 'audio'; source: { embeddedHash?: string; linkPath?: string; online?: string };
  mime: string; durationMs?: number; browserPlayable: boolean }
export interface FontInventoryEntry { name: string; embeddable: boolean; present: boolean; embeddedInPptx: boolean; fsType?: number }

export interface SlideModel {
  key: SlideKey; index: number; fingerprint: string; hidden: boolean;
  title: { auto: string; source: 'title' | 'firstText' | 'default' };
  background: Fill; layers: SceneNode[]; readingOrder: ObjectId[];
  transition?: Transition; timing: SlideTiming; notes?: TextBody;
}
export interface PresentationModel {
  format: 'loriot.model'; schemaVersion: '1.0.0'; converterVersion: string; hostBuild?: string;
  slideSize: { cx: number; cy: number };
  theme: { colors: Record<string, Rgba>; fonts: { major: FontRef; minor: FontRef } };
  fonts: FontInventoryEntry[]; media: MediaAsset[]; slides: SlideModel[];
  customShows: { id: string; name: string; slides: SlideKey[] }[];
  diagnostics: Diagnostic[];
}

// ---------- IF-4 : charges utiles publiées ----------
/** data/s/<clé>.js : LRT.put("s/<clé>", "<json SlidePayload>") */
export interface SlidePayload {
  format: 'loriot.slide'; version: 1; slideSize: { cx: number; cy: number };
  slide: SlideModel;
  /** identifiant d'actif → chemin relatif publié (m/i/…, m/a/…, m/r/…) */
  assets: Record<string, string>;
  fonts: string[];
}
/** data/course.js : LRT.put("course", "<json CoursePayload>") */
export interface CoursePayload {
  format: 'loriot.course'; version: 1; title: string; lang: string; product: string;
  slideSize: { cx: number; cy: number };
  slides: { key: SlideKey; title: string; hidden: boolean; file: string }[];
  capabilities: string[];
}

export const EMU_PER_PX = 9525;
export const PRODUCT_NAME = 'Omegia';

// ---------- IF-6 : rapport de fidélité (fidelity-report.json) ----------
export interface BenchRef { family: string; caseKind: string; runId: string; benchVersion: string; hostBuild: string; metric: string; value: number; unit: string }
export interface FidelityItem {
  kind: 'object' | 'effect' | 'transition'; id: string; name: string; status: FidelityLevel; reason?: string;
  /** de quoi sélectionner l'élément dans l'hôte (F-032, IF-3 IHostCommands.SelectShape) */
  selectRef: { slideId: number; shapeId?: number; effectId?: number };
  benchRef?: BenchRef;
}
export interface FidelityReport {
  format: 'loriot.fidelity-report'; version: 1; product: string; converterVersion: string; hostBuild?: string;
  presentationFingerprint: string;
  summary: { exact: number; approx: number; fallback: number; unsupported: number };
  slides: { slide: SlideKey; index: number; title: string; items: FidelityItem[] }[];
}
