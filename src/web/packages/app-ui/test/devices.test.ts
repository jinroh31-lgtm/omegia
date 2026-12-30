(globalThis as unknown as { document: unknown }).document = { documentElement: { lang: 'fr' }, addEventListener() {} }; (globalThis as unknown as { window: unknown }).window = globalThis;
import { describe as D, expect, it } from 'vitest';
const { tidy, shortName } = await import('../src/devices');
const d = (kind: string, deviceId: string, label: string) => ({ kind, deviceId, label });
D('appareils dits en clair', () => {
  it('le micro de Windows une seule fois, signalé ; filtre logiciel et mixage expliqués et placés après', () => {
    const l = tidy('audioinput', [d('audioinput', 'default', 'Par défaut - AI Noise-cancelling Input (ASUS Utility)'), d('audioinput', 'communications', 'Communications - Réseau de microphones (Realtek(R) Audio)'), d('audioinput', 'a', 'AI Noise-cancelling Input (ASUS Utility)'), d('audioinput', 'b', 'Microphone (Realtek(R) Audio)'), d('audioinput', 'c', 'Réseau de microphones (Realtek(R) Audio)'), d('audioinput', 'm', 'Mixage stéréo (Realtek(R) Audio)')]);
    expect(l.map(x => x.id)).toEqual(['b', 'c', 'a', 'm']); expect(l[2].auto).toBe(true); expect(l[2].warn).toMatch(/autre logiciel/); expect(l[3].warn).toMatch(/pas un micro/); expect(l[1].what).toMatch(/intégré/); expect(l[0].name).toBe('Microphone (Realtek)');
  });
  it('caméra infrarouge en dernier, caméra d’un logiciel signalée', () => { const l = tidy('videoinput', [d('videoinput', '1', 'USB2.0 IR UVC WebCam (0408:4035)'), d('videoinput', '2', 'Sony Camera (Imaging Edge)'), d('videoinput', '3', 'USB2.0 HD UVC WebCam (0408:4033)')]); expect(l.map(x => x.id)).toEqual(['3', '2', '1']); expect(l[2].warn).toMatch(/noire/); expect(l[1].warn).toMatch(/logiciel/); expect(shortName('USB2.0 HD UVC WebCam (0408:4033)')).toBe('USB2.0 HD UVC WebCam'); });
});
