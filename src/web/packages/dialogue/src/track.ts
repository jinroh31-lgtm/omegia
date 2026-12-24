import { plain } from '@loriot/quiz';
import { sceneOf } from './graph';
import type { DialogueFile, Step } from './types';
/** Choix de l'apprenant transmis à la plateforme (F-095, F-146), dans l'ordre. */
export const choices = (f: DialogueFile, path: Step[], prefix: string) => path.map((p, i) => { const s = sceneOf(f, p.s)!, r = s.replies.find(x => x.id === p.r)!; return { id: `${prefix}_${i + 1}_${s.id}`, type: 'choice' as const, response: [plain(r.text)], result: 'neutral' as const, weighting: 0, latencyMs: p.ms, description: plain(s.line || s.aside || s.title) }; });
