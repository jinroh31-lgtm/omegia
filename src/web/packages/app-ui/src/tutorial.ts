// Cours d'accueil : un module fait avec Omegia, ouvert au démarrage tant que l'auteur ne l'a pas fini ou décoché.
import { onMessage, send } from './bridge';
const again = document.getElementById('again') as HTMLInputElement, frame = document.getElementById('course') as HTMLIFrameElement; let done = false, touched = false;
again.addEventListener('change', () => { touched = true; send({ type: 'again', on: again.checked }); });
document.getElementById('close')!.addEventListener('click', () => send({ type: 'close' })); document.getElementById('help')!.addEventListener('click', () => send({ type: 'help' }));
/** Dernière diapositive atteinte : le cours ne s'ouvrira plus de lui-même, sauf si l'auteur l'a demandé. */
window.setInterval(() => {
  if (done) return; const p = (frame.contentWindow as unknown as { OmegiaPlayer?: { nav: { current: number }; course: { slides: unknown[] } } } | null)?.OmegiaPlayer; if (!p || p.nav.current < p.course.slides.length - 1) return;
  done = true; if (!touched) { again.checked = false; send({ type: 'again', on: false }); }
}, 700);
onMessage(m => { if (m.type === 'init') again.checked = !!m.again; });
send({ type: 'ready' });
