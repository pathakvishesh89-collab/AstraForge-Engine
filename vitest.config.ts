import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

const pkg = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@astra/math': pkg('math'),
      '@astra/core': pkg('core'),
      '@astra/renderer': pkg('renderer'),
      '@astra/physics': pkg('physics'),
      '@astra/input': pkg('input'),
      '@astra/audio': pkg('audio'),
      '@astra/assets': pkg('assets'),
      '@astra/animation': pkg('animation'),
      '@astra/importer': pkg('importer'),
      '@astra/scripting': pkg('scripting'),
      '@astra/runtime': pkg('runtime'),
      '@astra/content': fileURLToPath(new URL('./content/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
