// Variables, états d'objets et conditions (F-200). Facultatif : sans `cfg.logic`, rien de ce fichier n'agit.
// `Logic` est pur (testé sans navigateur) ; `LogicView` relie la diapositive affichée aux règles.
import type { RenderedNode } from '@loriot/render';

export type VarType = 'text' | 'number' | 'bool';
export type Value = string | number | boolean;
export interface LVar { id: string; name: string; type: VarType; init: Value }
export type Op = 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge' | 'has' | 'empty' | 'filled';
/** `v` : identifiant d'une variable, « seen:<diapositive> » (vue), « quiz:<diapositive> » (réussi) ou « score:<diapositive> » (note sur 100). */
export interface Cond { v: string; op: Op; val?: Value }
export type Act =
  | { do: 'set'; v: string; val: Value } | { do: 'add'; v: string; val: Value } | { do: 'toggle'; v: string }
  | { do: 'go'; to: string } | { do: 'show' | 'hide'; obj: string } | { do: 'state'; obj: string; val: string } | { do: 'say'; val: string };
export type RuleEvent = 'click' | 'hover' | 'enter' | 'end' | 'next' | 'change';
export interface Rule { id: string; on: RuleEvent; slide?: string; obj?: string; v?: string; any?: boolean; if?: Cond[]; do: Act[]; else?: Act[]; once?: boolean }
export interface Aspect { fill?: string; line?: string; color?: string; op?: number; scale?: number }
export interface LogicFile { on: boolean; vars: LVar[]; states: Record<string, Record<string, Aspect>>; rules: Rule[] }
/** Conservé pour la reprise : valeurs modifiées, objets montrés, masqués ou dans un état, règles « une seule fois » déjà jouées. */
export interface LogicSaved { v?: Record<string, Value>; o?: Record<string, ObjState>; f?: string[] }
export interface ObjState { h?: 0 | 1; s?: string; seen?: 1 }

/** Prédéfinis, alignés sur l'interaction du web et de WAI-ARIA ; tout autre nom est un état de l'auteur. */
export const STATES = ['hover', 'focus', 'pressed', 'selected', 'visited', 'disabled'] as const;
const LIMIT = 200;

export function num(v: Value): number { if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; const n = Number(v.replace(/[\s\u202f\u00a0]/g, '').replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) ? n : NaN; }
export function truth(v: Value): boolean { return typeof v === 'string' ? /^(true|vrai|oui|yes|1)$/i.test(v.trim()) : !!v; }
export function cast(v: Value, t: VarType): Value { if (t === 'number') { const n = num(v); return Number.isFinite(n) ? n : 0; } return t === 'bool' ? truth(v) : String(v); }
export const DEFAULTS: Record<VarType, Value> = { text: '', number: 0, bool: false };

export interface LogicHost { lang: string; yes: string; no: string; seen(slide: string): boolean; passed(slide: string): boolean; score?(slide: string): number; changed(kind: 'vars' | 'objects'): void; say(t: string): void }

export class Logic {
  readonly values = new Map<string, Value>();
  readonly objects = new Map<string, ObjState>();
  private fired = new Set<string>(); private spent = 0;
  /** Règles arrêtées parce qu'elles se relançaient sans fin. */
  looped = false;
  constructor(readonly file: LogicFile, private host: LogicHost, saved?: LogicSaved) {
    for (const v of file.vars) this.values.set(v.id, cast(saved?.v?.[v.id] ?? v.init ?? DEFAULTS[v.type], v.type));
    for (const [k, o] of Object.entries(saved?.o ?? {})) this.objects.set(k, { ...o });
    for (const f of saved?.f ?? []) this.fired.add(f);
  }
  saved(): LogicSaved | undefined {
    const v: Record<string, Value> = {}; for (const x of this.file.vars) if (this.values.get(x.id) !== cast(x.init ?? DEFAULTS[x.type], x.type)) v[x.id] = this.values.get(x.id)!;
    const o = Object.fromEntries([...this.objects].filter(([, s]) => s.h !== undefined || s.s || s.seen)), r: LogicSaved = { ...(Object.keys(v).length ? { v } : {}), ...(Object.keys(o).length ? { o } : {}), ...(this.fired.size ? { f: [...this.fired] } : {}) };
    return Object.keys(r).length ? r : undefined;
  }

  show(v: Value): string { return typeof v === 'number' ? new Intl.NumberFormat(this.host.lang, { maximumFractionDigits: 6 }).format(v) : typeof v === 'boolean' ? (v ? this.host.yes : this.host.no) : v; }
  private byName(n: string) { const k = n.trim().toLowerCase(); return this.file.vars.find(v => v.name.trim().toLowerCase() === k); }
  /** « {{nom}} » remplacé par la valeur ; un nom inconnu reste tel quel. */
  fill(s: string): string { return s.includes('{{') ? s.replace(/\{\{([^{}]+)\}\}/g, (m, n: string) => { const v = this.byName(n); return v ? this.show(this.values.get(v.id)!) : m; }) : s; }
  /** Valeur d'une action : une seule variable citée garde sa valeur exacte, sans mise en forme. */
  private value(x: Value): Value { if (typeof x !== 'string') return x; const m = /^\s*\{\{([^{}]+)\}\}\s*$/.exec(x), v = m && this.byName(m[1]); return v ? this.values.get(v.id)! : this.fill(x); }

  test(c: Cond): boolean {
    if (c.v.startsWith('seen:') || c.v.startsWith('quiz:')) { const k = c.v.slice(5), r = c.v[0] === 's' ? this.host.seen(k) : this.host.passed(k); return r === ((c.op === 'eq') === truth(c.val ?? true)); }
    const score = c.v.startsWith('score:'), d = score ? { type: 'number' as VarType } : this.file.vars.find(v => v.id === c.v); if (!d) return false; const a = score ? this.host.score?.(c.v.slice(6)) ?? 0 : this.values.get(c.v)!;
    if (c.op === 'empty' || c.op === 'filled') return (String(a).trim() === '') === (c.op === 'empty');
    const b = this.value(c.val ?? DEFAULTS[d.type]);
    if (d.type === 'bool') return (a === truth(b)) === (c.op !== 'ne');
    if (d.type === 'number') { const x = a as number, y = num(b); switch (c.op) { case 'eq': return Math.abs(x - y) < 1e-9; case 'ne': return !(Math.abs(x - y) < 1e-9); case 'lt': return x < y - 1e-9; case 'le': return x <= y + 1e-9; case 'gt': return x > y + 1e-9; case 'ge': return x >= y - 1e-9; default: return false; } }
    const s = String(a).trim().toLocaleLowerCase(this.host.lang), t = String(b).trim().toLocaleLowerCase(this.host.lang);
    if (c.op === 'has') return t !== '' && s.includes(t); if (c.op === 'eq') return s === t; if (c.op === 'ne') return s !== t;
    const x = num(s), y = num(t); return Number.isFinite(x) && Number.isFinite(y) && (c.op === 'lt' ? x < y : c.op === 'le' ? x <= y : c.op === 'gt' ? x > y : x >= y);
  }
  check(l: Cond[], any?: boolean) { return !l.length || (any ? l.some(c => this.test(c)) : l.every(c => this.test(c))); }
  private passes(r: Rule) { return this.check(r.if ?? [], r.any); }
  /** Actions d'un bloc du parcours ; renvoie la destination demandée par une règle qu'elles déclenchent. */
  apply(l: Act[]): string | null { return this.play([{ id: '', on: 'enter', do: l }], []); }

  /** Un geste de l'apprenant remet le compteur à zéro ; sans lui, les règles qui s'enchaînent finissent par s'arrêter. */
  fresh() { this.spent = 0; this.looped = false; }
  /** Joue les règles d'un événement, puis celles que les changements de variables déclenchent. Renvoie la destination demandée, s'il y en a une. */
  fire(on: RuleEvent, at: { slide?: string; obj?: string }): string | null { return this.play(this.file.rules.filter(r => r.on === on && (on === 'click' || on === 'hover' ? r.obj === at.obj : r.slide === at.slide)), []); }
  private play(list: Rule[], dirty: string[]): string | null {
    let to: string | null = null, objs = false; const touched = new Set<string>(dirty);
    const run = (r: Rule) => {
      if (this.looped || (r.once && this.fired.has(r.id))) return; const ok = this.passes(r), acts = ok ? r.do : r.else ?? []; if (!acts.length) return; if (r.once && ok) this.fired.add(r.id);
      for (const a of acts) {
        if (++this.spent > LIMIT) { this.looped = true; return; }
        switch (a.do) {
          case 'set': case 'add': case 'toggle': {
            const d = this.file.vars.find(v => v.id === a.v); if (!d) break; const old = this.values.get(d.id)!; let n: Value;
            if (a.do === 'toggle') n = !truth(old); else if (a.do === 'add') { const k = num(this.value(a.val)); n = d.type === 'number' ? Math.round(((old as number) + (Number.isFinite(k) ? k : 0)) * 1e9) / 1e9 : String(old) + String(this.value(a.val)); } else n = this.value(a.val);
            n = cast(n, d.type); if (n !== old) { this.values.set(d.id, n); dirty.push(d.id); touched.add(d.id); } break;
          }
          case 'go': to = a.to; this.spent += 9; break;
          case 'show': case 'hide': { const o = this.obj(a.obj); o.h = a.do === 'hide' ? 1 : 0; objs = true; break; }
          case 'state': { const o = this.obj(a.obj); if (a.val) o.s = a.val; else { delete o.s; delete o.seen; } objs = true; break; }
          case 'say': this.host.say(this.fill(a.val)); break;
        }
      }
    };
    for (const r of list) run(r);
    while (dirty.length && !this.looped) { const v = dirty.shift()!; for (const r of this.file.rules) if (r.on === 'change' && r.v === v) run(r); }
    if (touched.size) this.host.changed('vars'); if (objs) this.host.changed('objects');
    return to;
  }
  obj(id: string): ObjState { let o = this.objects.get(id); if (!o) this.objects.set(id, o = {}); return o; }
  /** Champs du formulaire apprenant : une variable du même nom en reçoit la valeur. */
  absorb(fields: Record<string, string>): string | null {
    const got: string[] = []; for (const v of this.file.vars) { const f = fields[v.name.trim().toLowerCase()]; if (f === undefined) continue; const n = cast(f, v.type); if (n !== this.values.get(v.id)) { this.values.set(v.id, n); got.push(v.id); } }
    return got.length ? this.play([], got) : null;
  }

  /** Aspect courant : du moins prioritaire au plus prioritaire, chaque état complète le précédent. */
  look(id: string, ui: { hover?: boolean; focus?: boolean; pressed?: boolean }): Aspect | null {
    const st = this.file.states[id]; if (!st) return null; const o = this.objects.get(id) ?? {}, on: string[] = []; if (o.seen && o.s !== 'disabled') on.push('visited'); if (o.s) on.push(o.s);
    if (o.s !== 'disabled') { if (ui.focus) on.push('focus'); if (ui.hover) on.push('hover'); if (ui.pressed) on.push('pressed'); }
    return Object.assign({}, ...on.map(n => st[n] ?? {})) as Aspect;
  }
}

// ------------------------------------------------------------------ diapositive affichée
type Slot = { node: Text; src: string; line: HTMLElement | null };
interface Bound { rn: RenderedNode; hit: HTMLElement | null; ui: { hover?: boolean; focus?: boolean; pressed?: boolean }; hidden: boolean }

/** Relie une diapositive rendue aux règles : objets cliquables au clavier aussi, états, textes avec variables. */
export class LogicView {
  private bound = new Map<string, Bound>(); private texts: { slots: Slot[]; full: string }[] = [];
  constructor(private logic: Logic, private nodes: Map<string, RenderedNode>, private run: (on: 'click' | 'hover', obj: string) => boolean) {
    const act = new Set(logic.file.rules.filter(r => (r.on === 'click' || r.on === 'hover') && r.obj).map(r => r.obj!)), moved = new Set<string>([...Object.keys(logic.file.states), ...logic.file.rules.flatMap(r => [...r.do, ...(r.else ?? [])]).flatMap(a => ('obj' in a ? [a.obj] : []))]);
    for (const [id, rn] of nodes) { if (act.has(id) || moved.has(id)) this.bind(id, rn, act.has(id)); this.read(rn); }
    this.refresh();
  }
  private bind(id: string, rn: RenderedNode, active: boolean) {
    const b: Bound = { rn, hit: null, ui: {}, hidden: rn.outer.hidden }; this.bound.set(id, b); if (!active) return;
    let hit = rn.c.querySelector<HTMLElement>(':scope > .lrt-hit') ?? (rn.c.classList.contains('lrt-trigger') ? rn.c : null);
    if (!hit) { hit = document.createElement('button'); (hit as HTMLButtonElement).type = 'button'; hit.className = 'lrt-hit'; rn.c.appendChild(hit); }
    if (!hit.getAttribute('aria-label')) hit.setAttribute('aria-label', rn.node.altText || (rn.text?.root.textContent ?? '').replace(/\s+/g, ' ').trim() || rn.node.name);
    rn.outer.classList.add('is-int'); b.hit = hit; const set = (k: 'hover' | 'focus' | 'pressed', v: boolean) => { if (!!b.ui[k] === v) return; b.ui[k] = v; this.paint(id); };
    // en capture : la règle passe d'abord ; si elle change de diapositive, l'action posée dans PowerPoint ne s'ajoute pas
    const press = (ev: Event) => { const o = this.logic.objects.get(id), stop = () => { ev.stopImmediatePropagation(); ev.preventDefault(); }; if (o?.s === 'disabled') { stop(); return; } if (this.logic.file.states[id]?.visited) this.logic.obj(id).seen = 1; const left = this.run('click', id); this.paint(id); if (left) stop(); };
    rn.c.addEventListener('click', press, true);
    rn.c.addEventListener('click', ev => ev.stopPropagation());
    if (hit === rn.c) rn.c.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && !ev.defaultPrevented) press(ev); }, true);
    rn.c.addEventListener('pointerenter', ev => { if (ev.pointerType === 'touch') return; set('hover', true); if (this.logic.objects.get(id)?.s !== 'disabled') this.run('hover', id); }); rn.c.addEventListener('pointerleave', () => { set('hover', false); set('pressed', false); });
    rn.c.addEventListener('focusin', () => { set('focus', hit!.matches(':focus-visible')); if (!b.ui.hover && b.ui.focus && this.logic.objects.get(id)?.s !== 'disabled') this.run('hover', id); }); rn.c.addEventListener('focusout', () => set('focus', false)); rn.c.addEventListener('pointerdown', () => set('pressed', true)); rn.c.addEventListener('pointerup', () => set('pressed', false));
  }
  /** Un « {{nom}} » peut être réparti sur plusieurs fragments (correcteur, lettres animées) : le paragraphe est lu en entier. */
  private read(rn: RenderedNode) {
    for (const p of rn.paragraphs.length ? rn.paragraphs : rn.node.kind === 'table' ? Array.from(rn.c.querySelectorAll<HTMLElement>('td,th')) : []) {
      if (!p.textContent?.includes('{{')) continue; const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), slots: Slot[] = []; for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement!.classList.contains('lb')) slots.push({ node: n as Text, src: n.nodeValue ?? '', line: n.parentElement!.closest<HTMLElement>('.ll') });
      // l'espace ajouté en fin de ligne mesurée ne fait pas partie du texte
      this.texts.push({ slots, full: slots.map(s => s.src).join('') });
      for (const l of new Set(slots.map(s => s.line))) if (l) { const a = p.closest('.lt') ? alignOf(rn, p) : 'left'; if (a !== 'left') { const x = parseFloat(l.style.left) || 0, wd = parseFloat(l.style.width) || 0; l.style.width = 'max-content'; l.style.left = `${a === 'ctr' ? x + wd / 2 : x + wd}px`; l.style.translate = a === 'ctr' ? '-50% 0' : '-100% 0'; } }
    }
  }
  private write() {
    for (const { slots, full } of this.texts) {
      const out = slots.map(() => ''), start: number[] = []; let at = 0; for (const s of slots) { start.push(at); at += s.src.length; } const slot = (i: number) => { let k = 0; while (k + 1 < start.length && start[k + 1] <= i) k++; return k; };
      let i = 0; for (const m of full.matchAll(/\{\{([^{}]+)\}\}/g)) { for (; i < m.index!; i++) out[slot(i)] += full[i]; out[slot(i)] += this.logic.fill(m[0].replace(/\s+/g, ' ')); i = m.index! + m[0].length; } for (; i < full.length; i++) out[slot(i)] += full[i];
      slots.forEach((s, k) => { if (s.node.nodeValue !== out[k]) s.node.nodeValue = out[k]; });
    }
  }
  refresh() { this.write(); for (const id of this.bound.keys()) this.paint(id); }
  private paint(id: string) {
    const b = this.bound.get(id)!, o = this.logic.objects.get(id), k = this.logic.look(id, b.ui) ?? {}, rn = b.rn; rn.outer.hidden = o?.h === undefined ? b.hidden : o.h === 1; rn.outer.dataset.state = o?.s ?? '';
    const css = (e: Element, p: string, v: string | undefined) => { const s = (e as HTMLElement | SVGElement).style; let m = this.keep.get(e); if (!m) this.keep.set(e, m = {}); if (!(p in m)) m[p] = s.getPropertyValue(p); if (v === undefined) { if (m[p]) s.setProperty(p, m[p]); else s.removeProperty(p); } else s.setProperty(p, v); };
    for (const e of rn.fillEls) css(e, 'fill', k.fill); for (const e of rn.strokeEls) css(e, 'stroke', k.line); for (const e of rn.textRuns) css(e, 'color', k.color); css(rn.c, 'opacity', k.op === undefined ? undefined : String(Math.max(0, Math.min(100, k.op)) / 100)); css(rn.c, 'scale', k.scale === undefined ? undefined : String(Math.max(10, Math.min(300, k.scale)) / 100));
    if (b.hit) { const off = o?.s === 'disabled', sel = this.logic.file.states[id]?.selected || o?.s === 'selected'; if (off) b.hit.setAttribute('aria-disabled', 'true'); else b.hit.removeAttribute('aria-disabled'); if (sel) b.hit.setAttribute('aria-pressed', String(o?.s === 'selected')); else b.hit.removeAttribute('aria-pressed'); b.hit.style.cursor = off ? 'default' : ''; }
  }
  private keep = new Map<Element, Record<string, string>>();
}
function alignOf(rn: RenderedNode, p: HTMLElement) { const a = rn.text?.body.paragraphs[Number(p.dataset.p)]?.align; return a === 'ctr' ? 'ctr' : a === 'r' ? 'r' : 'left'; }
