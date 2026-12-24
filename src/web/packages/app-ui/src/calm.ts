// Un clic arrive là où il a commencé : tant que le bouton de la souris (ou le doigt) est appuyé, ce qui ferait bouger la page attend.
let down = false; const later = new Map<string, () => void>();
const flush = () => { down = false; for (const [k, f] of [...later]) { later.delete(k); f(); } };
if (typeof window !== 'undefined') { window.addEventListener('pointerdown', () => { down = true; }, true); for (const e of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(e, () => { if (down) setTimeout(flush); }, true); }
/** Exécute tout de suite, ou juste après le clic en cours ; une seule attente par clé. */
export const calm = (key: string, f: () => void) => { if (down) later.set(key, f); else f(); };
