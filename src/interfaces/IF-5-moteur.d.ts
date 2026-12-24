// IF-5 — API moteur ↔ coquille (propriétaire : Dev A) — GELÉE v1 (21/12/2026).
// Implémentation : src/web/packages/engine/src/{engine,player}.ts. La coquille (@loriot/player, Dev B) n'utilise que ceci.
import type { CoursePayload, SlidePayload, Action } from '../web/packages/model-types/src/index';

export type EngineEvent =
  | { type: 'stepChanged'; step: number; steps: number }
  | { type: 'slideEnded'; reason: 'click' | 'auto' }
  | { type: 'triggerFired'; sequence: string; object: string }
  | { type: 'mediaBlocked'; object: string }
  | { type: 'sound'; effect: string; media?: string; builtin?: string; t: number }
  | { type: 'mediaCommand'; object: string; cmd: string; t: number };

export interface Clock { now(): number }
export declare class RealClock implements Clock { now(): number }
export declare class VirtualClock implements Clock { t: number; now(): number }

export interface SlidePlayerApi {
  readonly time: number; readonly step: number; readonly stepCount: number; readonly root: HTMLElement;
  readonly diagnostics: string[];
  seek(ms: number): void;
  next(): boolean;           // étape suivante ; faux (+ slideEnded) si plus d'étape
  prev(): boolean;           // étape précédente, états finaux appliqués (I-28/I-29)
  restore(step: number, triggers?: string[]): void;   // retour sur une diapositive (F-023, I-15)
  state(): { step: number; triggers: string[]; t: number };
  trigger(objectId: string, seqId?: string): boolean;
}
export declare class Engine {
  constructor(host: HTMLElement, opt: { assetUrl(id: string): string; labels?: Record<string, string>; clock?: Clock; dataBase?: string; seedKey?: string });
  on(listener: (e: EngineEvent) => void): () => void;
  course(): Promise<CoursePayload>;
  /** transition : la diapositive précédente joue la partie « départ » de la transition de la nouvelle */
  load(slideKey: string, opts?: { transition?: boolean }): Promise<SlidePlayerApi>;
  readonly current: SlidePlayerApi | null;
  play(): void; pause(): void; seek(ms: number): void; step(d: 1 | -1): boolean; setRate(r: number): void;
}
/** Les objets à action émettent sur la racine de diapositive : CustomEvent('lrt-action', { detail: { action: Action, node: string } }). */
export type ActionEventDetail = { action: Action; node: string };
export declare const LRT: { put(key: string, json: string): void; get<T>(key: string, base?: string): Promise<T> };
export type { SlidePayload };
