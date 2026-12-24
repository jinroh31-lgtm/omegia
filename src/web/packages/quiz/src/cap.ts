// Aspect des sous-titres (F-203) : réglé par l'auteur, ajustable par l'apprenant ; le même choix sert à la voix, aux questions, aux activités et aux vidéos.
export interface CapLook { size?: number; style?: 'dark' | 'light'; pos?: 'bottom' | 'top' }
export const CAP_KEY = 'eapsilon:son';
const FR = { open: 'Aspect des sous-titres', size: 'Taille', style: 'Fond', pos: 'Place', s1: 'Petite', s2: 'Normale', s3: 'Grande', s4: 'Très grande', dark: 'Sombre', light: 'Clair', bottom: 'En bas', top: 'En haut', back: 'Réglages du cours', try: 'Exemple de sous-titre' };
const EN: typeof FR = { open: 'Caption appearance', size: 'Size', style: 'Background', pos: 'Place', s1: 'Small', s2: 'Normal', s3: 'Large', s4: 'Very large', dark: 'Dark', light: 'Light', bottom: 'Bottom', top: 'Top', back: 'Course settings', try: 'Sample caption' };
const SIZES = [0.85, 1, 1.3, 1.6], T = (k: keyof typeof FR) => (document.documentElement.lang.startsWith('en') ? EN : FR)[k];
/** Dans l'aperçu de l'application, l'essai de l'auteur ne doit pas masquer ses réglages la fois suivante : rien n'est gardé. */
const kept = () => !(window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview;
type Stored = { cc?: boolean; music?: boolean; look?: CapLook };
export const readSound = (): Stored => { try { const o = JSON.parse(localStorage.getItem(CAP_KEY) ?? '{}') as Stored | null; return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
/** Réglages du son et des sous-titres rangés ensemble : chacun ne change que le sien. */
export function saveSound(p: Stored) { try { localStorage.setItem(CAP_KEY, JSON.stringify({ ...readSound(), ...p })); } catch { /* stockage indisponible */ } }
let author: CapLook = {}, own: CapLook | null = null, locked = false; const seen = new Set<() => void>();
/** Une valeur inattendue dans le stockage est ignorée. */
function clean(l: CapLook | undefined): CapLook { const o: CapLook = {}; if (!l || typeof l !== 'object') return o; if (typeof l.size === 'number' && l.size >= 0.5 && l.size <= 3) o.size = l.size; if (l.style === 'dark' || l.style === 'light') o.style = l.style; if (l.pos === 'bottom' || l.pos === 'top') o.pos = l.pos; return o; }
const mine = () => (own ??= kept() ? clean(readSound().look) : {});
export const capLook = (): Required<CapLook> => ({ size: 1, style: 'dark', pos: 'bottom', ...clean(author), ...(locked ? {} : mine()) });
/** Réglages du cours ; `lock` : cours en vidéo, où le choix d'un apprenant n'a pas sa place. */
export function capAuthor(l: CapLook | undefined, lock = false) { author = l ?? {}; locked = lock; tell(); }
export function capChoose(l: CapLook | null) { own = l ? { ...mine(), ...l } : {}; if (kept()) saveSound({ look: own }); tell(); }
export function onCap(f: () => void) { seen.add(f); f(); return () => { seen.delete(f); }; }
const tell = () => { for (const f of [...seen]) f(); };

let n = 0;
/** Bouton « Aa » : taille, fond et place, dans un petit panneau au-dessus de tout. */
export function capButton(cls: string, place = true): HTMLButtonElement {
  const b = document.createElement('button'), id = `cap-set-${++n}`; b.type = 'button'; b.className = cls; b.textContent = 'Aa'; b.title = T('open'); b.setAttribute('aria-label', T('open')); b.setAttribute('aria-expanded', 'false'); let p: HTMLElement | null = null, off: () => void = () => undefined;
  const close = (back = true) => { if (!p) return; off(); p.remove(); p = null; b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', out, true); window.removeEventListener('resize', shut); if (back && b.isConnected) b.focus(); }, shut = () => close(false);
  const out = (e: Event) => { if (p && !p.contains(e.target as Node) && !b.contains(e.target as Node)) close(false); };
  b.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); if (p) { close(); return; } p = panel(id, place, back => close(back)); (b.closest('.lp') ?? document.body).appendChild(p); b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-controls', id);
    // au premier plan, entier dans la fenêtre : au-dessus du bouton s'il y a la place, sinon dessous
    const s = p as HTMLElement & { showPopover?: () => void }; if (s.showPopover) { s.setAttribute('popover', 'manual'); s.showPopover(); } const set = () => { const r = b.getBoundingClientRect(), w = s.offsetWidth, h = s.offsetHeight, y = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    s.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`; s.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`; }; off = onCap(() => { fill(s); set(); }); s.querySelector('select')?.focus(); document.addEventListener('pointerdown', out, true); window.addEventListener('resize', shut); });
  // une diapositive quittée emporte le bouton : le panneau ne doit pas lui survivre
  new MutationObserver((_, o) => { if (!b.isConnected && b.dataset.was) { o.disconnect(); close(false); } else if (b.isConnected) b.dataset.was = '1'; }).observe(document.body, { childList: true, subtree: true });
  return b;
}
function panel(id: string, place: boolean, close: (back?: boolean) => void) {
  const shutFrom = () => close(false);
  const p = document.createElement('div'); p.id = id; p.className = 'cap-set'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', T('open')); p.addEventListener('click', e => e.stopPropagation()); p.addEventListener('focusout', e => { const to = (e as FocusEvent).relatedTarget as Node | null; if (to && !p.contains(to)) window.setTimeout(shutFrom, 0); }); p.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(); } });
  const row = (k: 'size' | 'style' | 'pos', l: [string, string][], set: (v: string) => void) => { const w = document.createElement('label'), s = document.createElement('select'); s.dataset.cap = k; for (const [v, t] of l) s.append(new Option(t, v)); s.addEventListener('change', () => set(s.value)); w.append(Object.assign(document.createElement('span'), { textContent: T(k) }), s); p.appendChild(w); };
  row('size', SIZES.map((v, i) => [String(v), T(`s${i + 1}` as 's1')]), v => capChoose({ size: Number(v) })); row('style', [['dark', T('dark')], ['light', T('light')]], v => capChoose({ style: v as 'dark' })); if (place) row('pos', [['bottom', T('bottom')], ['top', T('top')]], v => capChoose({ pos: v as 'top' }));
  const t = document.createElement('p'); t.className = 'cap-try'; t.appendChild(Object.assign(document.createElement('span'), { textContent: T('try') })); const r = document.createElement('button'); r.type = 'button'; r.className = 'cap-back'; r.textContent = T('back'); r.addEventListener('click', () => capChoose(null)); p.append(t, r); return p;
}
function fill(p: HTMLElement) { const l = capLook(); for (const s of Array.from(p.querySelectorAll('select'))) { const k = s.dataset.cap as keyof CapLook; s.value = k === 'size' ? String(SIZES.reduce((a, v) => (Math.abs(v - l.size) < Math.abs(a - l.size) ? v : a))) : l[k]; } const t = p.querySelector<HTMLElement>('.cap-try')!; t.dataset.cap = l.style; t.style.setProperty('--cap', String(l.size)); }
