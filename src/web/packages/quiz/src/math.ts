// Formules entre $…$ (F-073, F-085) : sous-ensemble courant de la notation LaTeX rendu en MathML natif, lisible par les lecteurs d'écran.
const NS = 'http://www.w3.org/1998/Math/MathML';
const SYM: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω', times: '×', cdot: '·', div: '÷', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', in: '∈', cup: '∪', cap: '∩', forall: '∀', exists: '∃', partial: '∂', sum: '∑', prod: '∏', int: '∫', degree: '°', circ: '°', ldots: '…', percent: '%' };
const el = (t: string, ...c: (Node | string)[]) => { const e = document.createElementNS(NS, t); e.append(...c); return e; };
/** Lecture parlée de la formule, pour le nom accessible des réponses. */
export function mathText(s: string): string {
  const fr = typeof document === 'undefined' || !document.documentElement.lang.startsWith('en'), A = '\\{((?:[^{}]|\\{[^{}]*\\})*)\\}';
  for (let i = 0; i < 6; i++) s = s.replace(new RegExp('\\\\frac\\s*' + A + '\\s*' + A, 'g'), (_, a, b) => ` (${a}) ${fr ? 'sur' : 'over'} (${b}) `).replace(new RegExp('\\\\sqrt\\s*' + A, 'g'), (_, a) => ` ${fr ? 'racine carrée de' : 'square root of'} (${a}) `).replace(new RegExp('\\\\(?:text|mathrm|vec)\\s*' + A, 'g'), ' $1 ');
  s = s.replace(/\^\{([^{}]*)\}|\^(\S)/g, (_, a, b) => { const e = a ?? b; return e === '2' ? (fr ? ' au carré' : ' squared') : ` ${fr ? 'puissance' : 'to the power'} ${e}`; }).replace(/_\{([^{}]*)\}|_(\S)/g, (_, a, b) => ` ${fr ? 'indice' : 'sub'} ${a ?? b} `);
  return s.replace(/\\([A-Za-z]+)/g, (_, k) => ` ${SYM[k] ?? k} `).replace(/\((\w)\)/g, '$1').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim();
}
export function math(src: string): Element {
  let i = 0; const row = (stop?: string): Element => { const out: Element[] = []; while (i < src.length && src[i] !== stop) { const a = atom(); if (a) out.push(a); } i++; return out.length === 1 ? out[0] : el('mrow', ...out); };
  const arg = (): Element => { while (src[i] === ' ') i++; if (src[i] === '{') { i++; return row('}'); } return atom(false) ?? el('mrow'); };
  const base = (): Element | null => {
    const c = src[i]; if (c === ' ') { i++; return null; } if (c === '{') { i++; return row('}'); }
    const n = /^\d+(?:[.,]\d+)?/.exec(src.slice(i)); if (n) { i += n[0].length; return el('mn', n[0]); }
    if (c === '\\') { const m = /^\\([A-Za-z]+|.)/.exec(src.slice(i)); if (!m) { i++; return el('mo', '\\'); } i += m[0].length; const k = m[1];
      if (k === 'frac') return el('mfrac', arg(), arg()); if (k === 'sqrt') { if (src[i] === '[') { i++; const d = row(']'); return el('mroot', arg(), d); } return el('msqrt', arg()); } if (k === 'text' || k === 'mathrm') { const e = src.indexOf('}', i), t = src.slice(i + 1, e < 0 ? src.length : e); i = e < 0 ? src.length : e + 1; return el('mtext', t); } if (k === 'vec') { const e = el('mover', arg(), el('mo', '→')); return e; }
      const s = SYM[k]; return s ? el(/[α-ωΔΣΩ]/.test(s) && !['sum'].includes(k) ? 'mi' : 'mo', s) : el('mi', k); }
    i++; return /[A-Za-zÀ-ÿ]/.test(c) ? el('mi', c) : el('mo', c === '-' ? '−' : c === '*' ? '×' : c);
  };
  const atom = (scripts = true): Element | null => { const b = base(); if (!b || !scripts) return b; let sub: Element | null = null, sup: Element | null = null; for (;;) { if (src[i] === '_' && !sub) { i++; sub = arg(); } else if (src[i] === '^' && !sup) { i++; sup = arg(); } else break; } return sub && sup ? el('msubsup', b, sub, sup) : sub ? el('msub', b, sub) : sup ? el('msup', b, sup) : b; };
  const m = el('math', row()); m.setAttribute('role', 'math'); m.setAttribute('aria-label', mathText(src)); return m;
}
