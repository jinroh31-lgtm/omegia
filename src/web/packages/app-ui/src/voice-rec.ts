// Enregistrement de la voix (F-087, F-098) : commun aux éditeurs de quiz et d'activité.
import { el } from './bridge';
import { L } from './quiz-labels';
import { last, route } from './devices';
const btn = (text: string, fn: () => void, cls = '') => { const b = el('button', { type: 'button', class: cls }, text); b.addEventListener('click', fn); return b; };
export function recordVoice(app: HTMLElement, keep: (wavBase64: string) => void) {
  const d = el('div', { class: 'qe-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rec' }), back = document.activeElement as HTMLElement | null, st = el('p', { role: 'status' }, L('recHelp')), au = el('audio', { controls: '' }), go = btn(L('recStart'), () => void toggleRec(), 'primary'), ok = btn(L('recKeep'), () => { keep(b64); close(); }), row = el('div', { class: 'qe-row' }); let b64 = '', stop: (() => void) | null = null; app.inert = true; ok.disabled = true; au.hidden = true; void route(au);
  const close = () => { stop?.(); d.remove(); app.inert = false; back?.focus(); };
  const toggleRec = async () => {
    if (stop) { stop(); stop = null; return; } let stream: MediaStream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: await last('audioinput').then(id => (id ? { deviceId: { exact: id } } : true)) }); } catch { st.textContent = L('recNo'); return; }
    const chunks: Blob[] = [], r = new MediaRecorder(stream), t0 = Date.now(), tick = window.setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); st.textContent = L('recOn', { t: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }); if (s >= 600) stop?.(); }, 250); r.ondataavailable = e => chunks.push(e.data);
    r.onstop = async () => { window.clearInterval(tick); stream.getTracks().forEach(t => t.stop()); go.textContent = L('recAgain'); const wav = await toWav(await new Blob(chunks).arrayBuffer()); b64 = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res((fr.result as string).split(',')[1]); fr.readAsDataURL(wav); }); au.src = 'data:audio/wav;base64,' + b64; au.hidden = false; ok.disabled = false; st.textContent = L('recDone'); ok.focus(); }; r.start(); go.textContent = L('recStop'); stop = () => { if (r.state !== 'inactive') r.stop(); };
  };
  row.append(btn(L('cancel'), close), go, ok); d.append(el('h2', { id: 'rec' }, L('record')), st, au, row); d.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }); document.body.appendChild(d); go.focus();
}
/** WAV mono 24 kHz 16 bits : lu par tous les navigateurs, sans codec à fournir. */
export async function toWav(buf: ArrayBuffer): Promise<Blob> {
  const src = await new AudioContext().decodeAudioData(buf), R = 24000, off = new OfflineAudioContext(1, Math.max(1, Math.ceil(src.duration * R)), R), n = off.createBufferSource(); n.buffer = src; n.connect(off.destination); n.start(); const x = (await off.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, R, true); v.setUint32(28, R * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true); x.forEach((k, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, k)) * 32767, true)); return new Blob([v], { type: 'audio/wav' });
}

