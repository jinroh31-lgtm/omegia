// Entrée du runtime publié : moteur + rendu (Dev A) + coquille (Dev B). IIFE ES2020.
import { LRT } from '@loriot/engine';
import { startPlayer } from './shell';
(window as unknown as { LRT: typeof LRT }).LRT = LRT;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void startPlayer());
else void startPlayer();
