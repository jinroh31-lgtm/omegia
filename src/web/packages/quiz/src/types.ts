// Fichier de quiz (F-064, format ouvert F-211) : `contents/<id>.quiz.json`. Aucun champ propre à un éditeur tiers.
export type QuestionType =
  | 'single' | 'truefalse' | 'multiple' | 'short' | 'numeric' | 'sequence' | 'matching' | 'cloze' | 'hotspot' | 'sort'
  | 'likert' | 'essay' | 'info';
/** Crédit partiel (I-38) : tout ou rien, proportion de bonnes réponses, bonnes moins mauvaises, ou points par réponse. */
export type Partial_ = 'none' | 'proportion' | 'rightMinusWrong' | 'perChoice';
export type NumOp = 'eq' | 'between' | 'gt' | 'ge' | 'lt' | 'le' | 'ne';

/** Sous-titre d'un son ou d'une vidéo : instants en ms, retours à la ligne conservés. */
export interface MediaCue { start: number; end: number; text: string }
export interface MediaRef { kind: 'image' | 'audio' | 'video'; ref: string; alt?: string; maxPlays?: number; cues?: MediaCue[] }
export interface Choice { id: string; text: string; correct?: boolean; points?: number; feedback?: string; media?: MediaRef }
export interface Item { id: string; text: string; media?: MediaRef }
export interface Pair { id: string; left: string; right: string }
export interface NumCondition { op: NumOp; a: number; b?: number }
export interface Zone { id: string; name: string; shape: 'rect' | 'ellipse'; x: number; y: number; w: number; h: number; correct?: boolean }
export interface SortObject { id: string; text: string; target?: string; media?: MediaRef }
/** Destination : suite, fin du quiz, question précise. */
export type Branch = { kind: 'next' } | { kind: 'end' } | { kind: 'question'; id: string };

export interface Feedback { mode: 'none' | 'result' | 'choice'; correct?: string; incorrect?: string; retry?: string; any?: string }

/** Placement en fraction (0..1) de la zone 16:9 de la question. */
export interface Box { x: number; y: number; w: number; h: number }
export interface Anim { effect: 'none' | 'fade' | 'slide' | 'zoom' | 'wipe'; dir?: 'l' | 'r' | 't' | 'b'; order?: 'together' | 'sequence'; dur?: number; delay?: number }
export interface QObject extends Box { id: string; kind: 'text' | 'image' | 'rect' | 'ellipse' | 'arrow'; text?: string; media?: MediaRef; fill?: string; line?: string; color?: string; size?: number; anim?: Anim }
export interface Layout { mode: 'flow' | 'free'; media?: 'top' | 'left' | 'right'; columns?: 1 | 2 | 3; boxes?: { question: Box; answers: Box; media?: Box }; objects?: QObject[] }
export interface QuizTheme { accent?: string; background?: string; image?: MediaRef; font?: string }

export interface Question {
  id: string; type: QuestionType; prompt: string;
  /** titre des diapositives d'information */ title?: string;
  /** question d'enquête : ni bonne réponse ni points */ survey?: boolean;
  media?: MediaRef;
  /** toujours posée juste après la précédente du groupe (F-077) */ linked?: boolean;
  layout?: Layout; anim?: Anim;
  points?: number; penalty?: number; noAnswerPenalty?: number; partial?: Partial_;
  attempts?: number;                 // 0 = illimité ; absent = réglage du quiz
  attemptReduction?: number;         // % retiré par tentative au-delà de la première
  timeLimit?: number;                // secondes
  shuffle?: boolean; keepLast?: boolean; maxSelect?: number;
  feedback?: Feedback; branch?: { correct?: Branch; incorrect?: Branch };
  choices?: Choice[];                                        // single, truefalse, multiple
  accept?: string[]; caseSensitive?: boolean; ignoreAccents?: boolean; // short, cloze
  conditions?: NumCondition[];                               // numeric (l'une suffit)
  items?: Item[];                                            // sequence (dans le bon ordre)
  pairs?: Pair[]; decoys?: string[];                         // matching, cloze banque
  text?: string; clozeMode?: 'type' | 'list' | 'bank'; sortBank?: boolean; // cloze : [[bonne|variante]] ou [[*bonne|autre]] en liste
  zones?: Zone[];                                            // hotspot (coordonnées 0..1 de l'image `media`)
  targets?: Item[]; objects?: SortObject[];                  // sort
  statements?: Item[]; scale?: string[]; numbered?: boolean; // likert
}

export interface Group { id: string; title: string; mode: 'all' | 'draw' | 'excluded'; draw?: number; questions: Question[] }
export interface GradeLevel { label: string; min: number; comment?: string }
export interface LearnerField { id: string; label: string; type: 'text' | 'email' | 'list'; mode: 'required' | 'optional'; options?: string[]; prefill?: 'name' }
export interface ResultPage { show: 'full' | 'summary' | 'hidden'; message?: string }
export interface QuizSettings {
  submit: 'each' | 'end';
  passing: { kind: 'percent' | 'points'; value: number };
  timeLimit?: number;
  attempts: number; attemptReduction: number; penalty: number; noAnswerPenalty: number; points: number;
  shuffleQuestions: boolean; shuffleAnswers: boolean; allowNegative: boolean;
  reveal: boolean; showList: boolean; showPoints: boolean; allowSkip: boolean;
  retakes: number;                   // 0 = aucune, -1 = illimitées
  groupsDraw?: number;
  pass: ResultPage; fail: ResultPage; showCorrect: boolean; allowPrint: boolean;
  grades?: GradeLevel[];
  end: { kind: 'continue' } | { kind: 'url'; url: string; newWindow: boolean };
  learner?: { title: string; message: string; fields: LearnerField[] };
  accent?: string; theme?: QuizTheme;
}
export interface QuizFile {
  format: 'eapsilon.quiz'; version: 1; id: string; title: string; lang: 'fr' | 'en'; kind: 'graded' | 'survey';
  intro: { show: boolean; title: string; text: string };
  settings: QuizSettings; groups: Group[];
  /** bilan de contrôle écrit par l'éditeur, lu par la publication */ check?: { errors: string[]; warnings: string[] };
}

export type Answer =
  | { t: 'ids'; v: string[] }                 // choix, séquence, zones (liste accessible)
  | { t: 'text'; v: string }
  | { t: 'map'; v: Record<string, string> }   // appariement, tri, échelle
  | { t: 'blanks'; v: string[] }
  | { t: 'points'; v: [number, number][] };

export const SETTINGS: QuizSettings = {
  submit: 'each', passing: { kind: 'percent', value: 80 }, attempts: 1, attemptReduction: 0, penalty: 0, noAnswerPenalty: 0, points: 10,
  shuffleQuestions: false, shuffleAnswers: true, allowNegative: false, reveal: true, showList: true, showPoints: true, allowSkip: true, retakes: -1,
  pass: { show: 'full' }, fail: { show: 'full' }, showCorrect: true, allowPrint: true, end: { kind: 'continue' },
};
export function normalize(f: QuizFile): QuizFile { return { ...f, intro: f.intro ?? { show: false, title: '', text: '' }, settings: { ...SETTINGS, ...f.settings } }; }
export const PARTIAL_OK: Partial<Record<QuestionType, Partial_[]>> = {
  single: ['none', 'perChoice'], truefalse: ['none'], multiple: ['none', 'proportion', 'rightMinusWrong', 'perChoice'], short: ['none'], numeric: ['none'],
  sequence: ['none', 'proportion'], matching: ['none', 'proportion', 'rightMinusWrong'], cloze: ['none', 'proportion'], hotspot: ['none', 'proportion', 'rightMinusWrong'], sort: ['none', 'proportion', 'rightMinusWrong'],
};
export function graded(f: QuizFile, q: Question) { return f.kind === 'graded' && !q.survey && !['likert', 'essay', 'info'].includes(q.type); }
