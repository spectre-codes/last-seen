import { defineConfig } from 'vitest/config';

// GitHub Pages serves this repo from /last-seen/.
export default defineConfig({
  base: '/last-seen/',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  // Listed up front so the dev server never reloads the page halfway through a browser test.
  optimizeDeps: { include: ['three', 'three/addons/postprocessing/Pass.js', 'three/addons/loaders/GLTFLoader.js', 'astronomy-engine'] },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
