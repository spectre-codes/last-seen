import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** `SEALED_LOCAL=1 npm run dev`: read the sealed rounds from the copy next to this repo. The page says so. Never in a build. */
const local = (on: boolean): Plugin => ({
  name: 'sealed-local', apply: 'serve',
  configureServer(server) {
    if (!on) return;
    server.middlewares.use('/last-seen/sealed-local/', (req, res) => {
      const path = (req.url ?? '').split('?')[0];
      if (!/^\/data\/(index|(rounds|scores)\/[\w-]+)\.json$/.test(path)) { res.statusCode = 404; res.end(); return; }
      readFile(new URL(`../last-seen-sealed${path}`, import.meta.url)).then((b) => { res.setHeader('content-type', 'application/json'); res.end(b); }, () => { res.statusCode = 404; res.end(); });
    });
  },
});

// GitHub Pages serves this repo from /last-seen/.
export default defineConfig(({ command }) => {
  const on = command === 'serve' && !!process.env.SEALED_LOCAL && !process.env.VITEST;
  return {
    base: '/last-seen/',
    ...(on && { cacheDir: 'node_modules/.vite-sealed' }),
    define: { __SEALED_LOCAL__: String(on), __FILM__: String(existsSync(new URL('public/film.mp4', import.meta.url))) },
    plugins: [local(on)],
    build: { target: 'es2022', chunkSizeWarningLimit: 900 },
    // Listed up front so the dev server never reloads the page halfway through a browser test.
    optimizeDeps: { include: ['three', 'three/addons/postprocessing/Pass.js', 'three/addons/loaders/GLTFLoader.js', 'astronomy-engine', 'geomagnetism'] },
    test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
  };
});
