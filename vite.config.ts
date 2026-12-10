import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import type { Connect, Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { basePath, previewNoindex } from './src/shared/basePath';
import { counterBootTag } from './src/shared/counterBoot';

/** "/" in production, "/<repo>/" for previews (G-39, BASE_PATH from the deploy workflow). */
const BASE = basePath(process.env.BASE_PATH);

/** Firmware packages: local folder for dev/preview; in production the deploy workflow puts them into dist/fw. */
const FIRMWARE_DIR = resolve(process.env.FIRMWARE_DIR ?? '.firmware-out/legacy');

function serveFirmware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
    // the preview server may pass the URL with or without the base path
    const prefix = [`${BASE}fw/`, '/fw/'].find((p) => url.startsWith(p));
    if (!prefix) return next();
    const file = normalize(join(FIRMWARE_DIR, url.slice(prefix.length)));
    // 404 like GitHub Pages; falling through would hit the SPA fallback (index.html with 200)
    if (!file.startsWith(FIRMWARE_DIR) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      return void res.end('not found');
    }
    res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    createReadStream(file).pipe(res);
  };
}

/**
 * Serves <base>fw/ in dev/preview and writes /oldmethod.html as redirect to the start page (INS-14).
 * Old manifest and download paths are not kept (owner decision 2026-11-26, INS-22).
 */
function firmwarePlugin(): Plugin {
  return {
    name: 'wled-firmware',
    configureServer: (s) => void s.middlewares.use(serveFirmware()),
    configurePreviewServer: (s) => void s.middlewares.use(serveFirmware()),
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'oldmethod.html',
        source:
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>WLED Installer</title>' +
          '<meta http-equiv="refresh" content="0; url=./"><link rel="canonical" href="./">' +
          counterBootTag(BASE) + // forwards at once, so the visit is counted here (G-23)
          '</head>' +
          '<body><a href="./">WLED Installer</a></body></html>',
      });
    },
    closeBundle() {
      if (process.env.COPY_FIRMWARE === '1' && existsSync(FIRMWARE_DIR)) cpSync(FIRMWARE_DIR, 'dist/fw', { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), firmwarePlugin(), previewNoindex(BASE)],
  base: BASE,
  build: { target: 'es2022', sourcemap: true },
  css: {
    preprocessorOptions: { scss: { quietDeps: true, silenceDeprecations: ['import', 'global-builtin', 'color-functions', 'if-function'] } },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/unit/setup.ts'],
  },
});
