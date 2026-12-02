import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const pkg = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  // Relative asset URLs so the built editor also runs from file:// inside Electron.
  base: './',
  root: fileURLToPath(new URL('./apps/editor', import.meta.url)),
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // The sandbox preview proxies the dev server through a wildcard host.
    allowedHosts: true,
    hmr: { clientPort: 443, protocol: 'wss' },
  },
  resolve: {
    alias: {
      '@astra/math': pkg('math'),
      '@astra/core': pkg('core'),
      '@astra/renderer': pkg('renderer'),
      '@astra/physics': pkg('physics'),
      '@astra/input': pkg('input'),
      '@astra/audio': pkg('audio'),
      '@astra/animation': pkg('animation'),
      '@astra/importer': pkg('importer'),
      '@astra/scripting': pkg('scripting'),
      '@astra/runtime': pkg('runtime'),
      '@astra/content': fileURLToPath(new URL('./content/src/index.ts', import.meta.url)),
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    sourcemap: 'hidden',
    chunkSizeWarningLimit: 1500,
  },
});
