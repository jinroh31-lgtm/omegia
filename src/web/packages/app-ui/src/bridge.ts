// Pont page WebView2 ↔ application (window.chrome.webview). Aucune requête réseau ; messages JSON uniquement.
type Msg = Record<string, unknown>;
interface WebView { postMessage(m: unknown): void; addEventListener(t: 'message', f: (e: { data: unknown }) => void): void }
const wv = (window as unknown as { chrome?: { webview?: WebView } }).chrome?.webview;

export function send(m: Msg) { wv?.postMessage(m); }
export function onMessage(f: (m: Msg) => void) {
  wv?.addEventListener('message', e => f((typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as Msg));
  (window as unknown as { __receive?: (m: Msg) => void }).__receive = f;
}
// Raccourcis de l'outil interceptés avant ceux des champs (jury T-4 : les accélérateurs du navigateur sont désactivés côté WebView2).
export function undoRedoKeys(onUndo: () => void, onRedo: () => void) {
  document.addEventListener('keydown', e => {
    if (!e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); onUndo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); onRedo(); }
  }, true);
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
// Un écran redessiné rend le focus au même champ (même « data-k ») : la sélection et le curseur y sont remis aussi, sinon la frappe
// s'ajouterait à un texte que l'auteur venait de sélectionner pour le remplacer.
type Field = HTMLInputElement | HTMLTextAreaElement; let last: Field | null = null; const isField = (e: EventTarget | null): e is Field => e instanceof HTMLTextAreaElement || e instanceof HTMLInputElement;
document.addEventListener('focusin', e => {
  const t = e.target, p = last; last = isField(t) ? t : null; if (!last || !p || p === last || p.isConnected || !p.dataset.k || p.dataset.k !== last.dataset.k) return;
  try { if (p.selectionStart === null || p.selectionEnd === null) return; const all = p.selectionStart === 0 && p.selectionEnd === p.value.length && p.value !== ''; if (all) last.select(); else if (p.value === last.value) last.setSelectionRange(p.selectionStart, p.selectionEnd, p.selectionDirection ?? undefined); } catch { /* champ sans sélection (nombre, date) */ }
});
