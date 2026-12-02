#!/usr/bin/env node
/**
 * Bundles the TypeScript demo scene with esbuild and writes the serialised
 * scene bundle to samples/astra-foundry.scene.json.
 *
 * The output is a normal scene file: open it from the editor, diff it in review,
 * or use it as a fixture in tests. Run with `npm run content`.
 */
import { build } from 'esbuild';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = (name) => join(root, 'packages', name, 'src', 'index.ts');

const alias = {
  '@astra/math': pkg('math'),
  '@astra/core': pkg('core'),
  '@astra/renderer': pkg('renderer'),
  '@astra/physics': pkg('physics'),
  '@astra/input': pkg('input'),
  '@astra/audio': pkg('audio'),
  '@astra/animation': pkg('animation'),
  '@astra/scripting': pkg('scripting'),
  '@astra/runtime': pkg('runtime'),
  '@astra/content': join(root, 'content', 'src', 'index.ts'),
};

const tempDir = join(root, 'node_modules', '.astra-content');
const outfile = join(tempDir, 'foundry.mjs');

await mkdir(tempDir, { recursive: true });

try {
  await build({
    entryPoints: [join(root, 'content', 'src', 'index.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    sourcemap: false,
    logLevel: 'warning',
    alias,
  });

  const mod = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
  if (typeof mod.createFoundryBundle !== 'function') {
    throw new Error('content bundle does not export createFoundryBundle()');
  }

  const bundle = mod.createFoundryBundle();
  const json = `${JSON.stringify(bundle, null, 2)}\n`;
  const target = join(root, 'samples', 'astra-foundry.scene.json');
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, json, 'utf8');

  const components = bundle.entities.reduce((sum, e) => sum + e.components.length, 0);
  const scripts = bundle.scripts.length;
  const materials = bundle.materials.length;
  const animations = bundle.animations.length;
  console.log(`AstraForge content export`);
  console.log(`  scene      ${bundle.name}`);
  console.log(`  entities   ${bundle.entities.length} (${components} components)`);
  console.log(`  materials  ${materials}`);
  console.log(`  scripts    ${scripts}`);
  console.log(`  animations ${animations}`);
  console.log(`  bytes      ${json.length.toLocaleString()}`);
  console.log(`  output     ${target}`);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
