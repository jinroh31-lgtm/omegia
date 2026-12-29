// Configuration de la coquille publiée (extension Dev B d'IF-4) : data/player.js → LRT.put("player", "<json>").
// Calculée à la publication à partir du projet (réglages du module et des diapositives) ; libellés dans la langue du module.
import type { SlideKey } from '@loriot/model-types';
import type { LogicFile } from './logic';
import type { ScenarioFile } from './scenario';
import type { Look } from './look';
import type { DocItem, WebItem } from './attach';
import type { Speaker } from './speaker';
import type { CameraView, Captions, PublishedMusic, PublishedNarration } from '@loriot/narration';

export type NavigationType = 'free' | 'limited' | 'forward';
export type AdvanceMode = 'click' | 'auto' | 'both' | 'none';
export type NavTarget = { kind: 'default' } | { kind: 'slide'; slide: SlideKey } | { kind: 'disabled' };
export type KeyAction =
  | 'nextStep' | 'prevStep' | 'nextSlide' | 'prevSlide' | 'playPause' | 'replay' | 'toSlideEnd' | 'rewind' | 'forward'
  | 'first' | 'last' | 'lastViewed' | 'volumeUp' | 'volumeDown' | 'outline' | 'notes';

export interface SlideSettings {
  advance?: { mode: AdvanceMode; afterMs?: number };
  locked?: boolean;
  nav?: { next?: NavTarget; prev?: NavTarget };
  stateOnReturn?: 'final' | 'initial';
  /** disposition propre à la diapositive (F-056) */ look?: string;
  /** quiz attaché à la diapositive (F-058) : il en prend la place */
  content?: SlideContent;
  /** intervenant montré (F-061) */ speaker?: string;
  /** contenus web posés sur la diapositive (F-062) */ web?: WebItem[];
  /** narration calée (lot L2) */
  narration?: PublishedNarration;
}
export type ContentTarget = { kind: 'next' } | { kind: 'slide'; slide: SlideKey } | { kind: 'end' } | { kind: 'stay' };
export interface SlideContent {
  kind: 'quiz' | 'activity' | 'dialogue' | 'book'; quiz?: string; /** livre à feuilleter (F-122) */ book?: string; /** dialogue à choix (F-089) */ dialogue?: string; graded: boolean;
  /** activité interactive (F-097) ; `drive` : Précédent et Suivant parcourent d'abord ses éléments (I-45) */
  activity?: string; drive?: boolean;
  /** condition d'accès à la suite : aucune, une tentative terminée, la réussite */
  gate: 'none' | 'attempt' | 'pass';
  onPass: ContentTarget; onFail: ContentTarget;
}

export interface PlayerConfig {
  format: 'loriot.player'; version: 1;
  projectId: string; structureVersion: string; lang: string;
  navigation: NavigationType;
  /** précédent/suivant par étape d'animation (F-132) plutôt que par diapositive */
  stepNavigation: boolean;
  resume: 'prompt' | 'auto' | 'off';
  stateOnReturn: 'final' | 'initial';
  autoStart: boolean;
  /** « none » : sans habillage (F-127) — aucune commande rendue, clavier et accessibilité conservés */
  skin: 'full' | 'none';
  progressSeek: boolean;
  keyboard: { singleKey: boolean; map?: Partial<Record<KeyAction, string[]>> };
  slides: Record<SlideKey, SlideSettings>;
  /** réussite du module (F-147) : tous les quiz notés réussis, ou moyenne ; pré-test dont la réussite achève le module */
  success?: { kind: 'all' | 'average'; percent?: number; pretest?: SlideKey };
  completion: { kind: 'none' | 'slides'; count?: number; percent?: number };
  lms?: { standard: 'scorm12' | 'scorm2004' | 'xapi' | 'cmi5' | 'aicc'; activity?: string; onPass12?: 'passed' | 'completed'; onFail12?: 'failed' | 'incomplete' };
  linkTarget: '_self' | '_blank' | '_parent' | '_top';
  labels: Record<string, string>;
  /** vitesse de lecture au choix de l'apprenant (F-130) ; oui par défaut */ speed?: boolean;
  /** commentaires de la diapositive offerts à l'apprenant ; non par défaut */ notes?: boolean;
  /** miniatures dans le plan ; oui par défaut */ thumbs?: boolean;
  /** filigrane (F-144) */ mark?: { src: string; pos: 'tl' | 'tr' | 'bl' | 'br' | 'c'; opacity: number; alt: string; link?: string };
  /** fiches d'intervenants (F-061) */ speakers?: Record<string, Speaker>;
  /** documents et liens d'accompagnement (F-060) */ docs?: DocItem[];
  /** version à relire (F-214) : panneau de commentaires, gardés sur l'appareil puis exportés dans un fichier */ review?: { course: string };
  /** glossaire du cours (F-216) */ glossary?: { term: string; text: string }[];
  /** habillage (F-136) ; absent : celui d'origine, clair ou sombre selon le poste */ look?: Look;
  /** variables, états et conditions (F-200) */ logic?: LogicFile;
  /** parcours scénarisé : il décide où mène « Suivant » */ scenario?: ScenarioFile;
  music?: PublishedMusic[]; camera?: CameraView; captions?: Captions;
}

export const DEFAULT_KEYS: Record<KeyAction, string[]> = {
  nextStep: ['ArrowRight', 'PageDown'],
  prevStep: ['ArrowLeft', 'PageUp'],
  nextSlide: ['Shift+ArrowRight', 'Shift+PageDown'],
  prevSlide: ['Shift+ArrowLeft', 'Shift+PageUp'],
  playPause: ['k', 'Shift+Space'],
  replay: ['r'],
  toSlideEnd: ['e'],
  rewind: ['j'],
  forward: ['l'],
  first: ['Home'],
  last: ['End'],
  lastViewed: ['b'],
  volumeUp: ['ArrowUp'],
  volumeDown: ['ArrowDown'],
  outline: ['p'],
  notes: ['n'],
};

export function defaultConfig(partial: Partial<PlayerConfig> = {}): PlayerConfig {
  return {
    format: 'loriot.player', version: 1, projectId: 'dev', structureVersion: '0', lang: 'fr',
    navigation: 'free', stepNavigation: true, resume: 'prompt', stateOnReturn: 'final', autoStart: true, skin: 'full',
    progressSeek: true, keyboard: { singleKey: true }, slides: {}, completion: { kind: 'slides', percent: 100 },
    linkTarget: '_blank', labels: {}, ...partial,
  };
}
