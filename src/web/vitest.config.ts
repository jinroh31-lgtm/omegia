import { defineConfig } from 'vitest/config';
import { resolve } from 'path';
// Configuration partagée des tests unitaires TS (Dev A + Dev B).
export default defineConfig({
  resolve: { alias: {
    '@loriot/model-types': resolve(__dirname, 'packages/model-types/src/index.ts'),
    '@loriot/engine': resolve(__dirname, 'packages/engine/src/index.ts'),
    '@loriot/render': resolve(__dirname, 'packages/render/src/index.ts'),
    '@loriot/lms': resolve(__dirname, 'packages/lms/src/index.ts'),
    '@loriot/lms-sim': resolve(__dirname, 'packages/lms-sim/src/index.ts'),
    '@loriot/video': resolve(__dirname, 'packages/video/src/index.ts'),
    '@loriot/book': resolve(__dirname, 'packages/book/src/index.ts'),
    '@loriot/dialogue': resolve(__dirname, 'packages/dialogue/src/index.ts'),
    '@loriot/activity': resolve(__dirname, 'packages/activity/src/index.ts'),
    '@loriot/quiz': resolve(__dirname, 'packages/quiz/src/index.ts'),
    '@loriot/narration': resolve(__dirname, 'packages/narration/src/index.ts'),
    '@loriot/player': resolve(__dirname, 'packages/player/src/index.ts'),
  } },
  test: { include: ['packages/*/test/**/*.test.ts'] },
});
