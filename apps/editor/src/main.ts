import './styles.css';
import { log } from '@astra/core';
import { Editor } from './editor';
import { h } from './ui/dom';

const boot = document.getElementById('boot');
const app = document.getElementById('app');

function showFatal(title: string, detail: string): void {
  if (!boot) {
    document.body.textContent = `${title}\n\n${detail}`;
    return;
  }
  boot.classList.remove('hide');
  boot.innerHTML = '';
  boot.append(
    h('div', { class: 'boot-title', style: { fontSize: '18px', letterSpacing: '0.18em' }, text: 'ASTRAFORGE' }),
    h('div', { class: 'boot-sub', text: title }),
    h('pre', { class: 'boot-error', text: detail }),
  );
}

function hideBoot(): void {
  boot?.classList.add('hide');
}

function supportsWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

function start(): void {
  if (!app) throw new Error('#app root element is missing');

  if (!supportsWebGL2()) {
    showFatal(
      'WebGL2 unavailable',
      'AstraForge renders with WebGL2. Enable hardware acceleration or open the editor in a recent Chrome, Edge, Firefox or Safari build.',
    );
    return;
  }

  const canvas = h('canvas', { class: 'viewport-canvas' }) as HTMLCanvasElement;

  let editor: Editor;
  try {
    editor = new Editor(canvas);
  } catch (err) {
    log.error(`Editor failed to start: ${String(err)}`, 'boot');
    showFatal('Could not start the engine', err instanceof Error ? `${err.message}\n\n${err.stack ?? ''}` : String(err));
    return;
  }

  try {
    editor.mount(app);
  } catch (err) {
    showFatal('Could not mount the editor', err instanceof Error ? `${err.message}\n\n${err.stack ?? ''}` : String(err));
    return;
  }

  requestAnimationFrame(() => requestAnimationFrame(() => hideBoot()));

  window.addEventListener('error', (event) => {
    log.error(event.message || 'Unhandled error', 'window', event.error?.stack);
  });
  window.addEventListener('unhandledrejection', (event) => {
    log.error(`Unhandled rejection: ${String(event.reason)}`, 'window');
  });
  window.addEventListener('beforeunload', () => {
    editor.saveScene();
  });

  // Debug handle for the console and for automated smoke checks.
  (window as unknown as { astraforge: Editor }).astraforge = editor;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
