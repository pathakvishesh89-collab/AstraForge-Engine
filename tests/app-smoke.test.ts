// @vitest-environment jsdom
/**
 * End-to-end smoke test: boots the real Engine + Editor against a stubbed WebGL2
 * context and a stubbed 2D canvas backend. This does not prove pixels are
 * correct, but it does execute scene loading, the render graph, the editor
 * layout and one full frame — catching API mismatches that typechecking misses.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Quat, Vec3 } from '@astra/math';
import { Logger, World, serializeScene } from '@astra/core';
import { CameraComponent, MeshRenderer, PointLight } from '@astra/renderer';
import { Editor } from '../apps/editor/src/editor';
import { buildTriangleGlb } from './helpers/glb';

type AnyGL = Record<string, any>;

function makeFakeGL(canvas: HTMLCanvasElement): AnyGL {
  const ids = new Map<string, number>();
  let next = 1;
  const id = (name: string): number => {
    if (!ids.has(name)) ids.set(name, next++);
    return ids.get(name)!;
  };
  const known = (name: string) => ids.get(name);

  const extFor = (name: string): AnyGL | null => {
    if (name === 'EXT_color_buffer_float' || name === 'OES_texture_float_linear') return {};
    if (name === 'EXT_texture_filter_anisotropic') {
      return { TEXTURE_MAX_ANISOTROPY_EXT: id('MAX_ANISOTROPY') };
    }
    if (name === 'WEBGL_debug_renderer_info') {
      return { UNMASKED_RENDERER_WEBGL: id('UNMASKED_RENDERER'), UNMASKED_VENDOR_WEBGL: id('UNMASKED_VENDOR') };
    }
    if (name === 'WEBGL_lose_context') return { loseContext: () => undefined };
    return null;
  };

  const methods: Record<string, (...args: any[]) => any> = {
    getExtension: (name: string) => extFor(name),
    getParameter: (p: number) => {
      const table: Array<[string, number | string]> = [
        ['MAX_TEXTURE_SIZE', 16384],
        ['MAX_CUBE_MAP_TEXTURE_SIZE', 16384],
        ['MAX_VERTEX_ATTRIBS', 16],
        ['MAX_SAMPLES', 4],
        ['MAX_VERTEX_UNIFORM_VECTORS', 4096],
        ['MAX_FRAGMENT_UNIFORM_VECTORS', 4096],
        ['MAX_TEXTURE_IMAGE_UNITS', 16],
        ['MAX_COMBINED_TEXTURE_IMAGE_UNITS', 32],
        ['VERSION', 'WebGL 2.0 (smoke)'],
        ['VENDOR', 'AstraForge'],
        ['RENDERER', 'Smoke GL'],
        ['SHADING_LANGUAGE_VERSION', 'WebGL GLSL ES 3.00 (smoke)'],
        ['UNMASKED_RENDERER', 'AstraForge Smoke GL'],
        ['UNMASKED_VENDOR', 'AstraForge'],
        ['MAX_ANISOTROPY', 16],
      ];
      for (const [name, value] of table) if (known(name) === p) return value;
      return 0;
    },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getUniformLocation: () => ({ location: true }),
    getAttribLocation: (program: unknown, name: string) =>
      name === 'aNormal' ? 1 : name === 'aUV' ? 2 : name === 'aColor' ? 3 : 0,
    checkFramebufferStatus: () => id('FRAMEBUFFER_COMPLETE'),
    createShader: () => ({ kind: 'shader' }),
    createProgram: () => ({ kind: 'program' }),
    createBuffer: () => ({ kind: 'buffer' }),
    createVertexArray: () => ({ kind: 'vao' }),
    createTexture: () => ({ kind: 'texture' }),
    createFramebuffer: () => ({ kind: 'framebuffer' }),
    createRenderbuffer: () => ({ kind: 'renderbuffer' }),
    isContextLost: () => false,
    getSupportedExtensions: () => [],
  };

  const target: AnyGL = { canvas, drawingBufferWidth: 1280, drawingBufferHeight: 720 };
  return new Proxy(target, {
    get(obj, prop) {
      if (typeof prop !== 'string') return Reflect.get(obj, prop);
      if (prop in obj) return obj[prop];
      if (prop in methods) return methods[prop];
      if (/^[A-Z][A-Z0-9_]*$/.test(prop)) return id(prop);
      return () => undefined;
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  });
}

function makeFake2D(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined };
  const target: AnyGL = {};
  return new Proxy(target, {
    get(obj, prop) {
      if (typeof prop !== 'string') return Reflect.get(obj, prop);
      if (prop in obj) return obj[prop];
      if (prop === 'createImageData') {
        return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      }
      if (prop === 'getImageData') {
        return (x: number, y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      }
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
      if (prop === 'measureText') return () => ({ width: 0 });
      return () => undefined;
    },
    set(obj, prop, value) {
      obj[prop as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function makeAutosaveBundle() {
  const world = new World();
  world.name = 'Smoke Scene';
  const camera = world.createEntity('Main Camera');
  const ct = world.getTransform(camera)!;
  ct.position.set(6, 4, 9);
  ct.rotation.copy(Quat.fromLookRotation(new Vec3(-6, -4, -9)));
  ct.markDirty();
  world.addComponent(camera, CameraComponent, { fov: 55, near: 0.1, far: 1000, primary: true });

  const cube = world.createEntity('Cube');
  const t = world.getTransform(cube)!;
  t.position.set(0, 0.5, 0);
  t.markDirty();
  world.addComponent(cube, MeshRenderer, { mesh: 'primitive:cube', material: 'default' });

  const light = world.createEntity('Key Light');
  world.getTransform(light)!.position.set(4, 6, 4);
  world.getTransform(light)!.markDirty();
  world.addComponent(light, PointLight, { intensity: 20, range: 20 });

  return { ...serializeScene(world), animations: [] };
}

beforeAll(() => {
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  (globalThis as any).requestAnimationFrame = () => 0;
  (globalThis as any).cancelAnimationFrame = () => undefined;

  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement, type: string) {
    if (type === '2d') return makeFake2D();
    if (type === 'webgl2') {
      const gl = makeFakeGL(this);
      (this as any).__gl = gl;
      return gl;
    }
    return null;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

describe('Application smoke test', () => {
  it('boots the editor, renders a frame and reacts to selection', () => {
    localStorage.setItem('astraforge.autosave.v2', JSON.stringify(makeAutosaveBundle()));
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);

    const canvas = document.createElement('canvas');
    const editor = new Editor(canvas);
    editor.mount(app);

    expect(app.querySelector('.topbar')).not.toBeNull();
    expect(editor.engine.world.name).toBe('Smoke Scene');

    // Run a full frame: render graph, HUD, queued panel refresh.
    editor.engine.tick(1 / 60);
    expect(editor.engine.renderer.stats.width).toBeGreaterThan(0);
    expect(app.querySelectorAll('.hierarchy-row').length).toBeGreaterThan(0);

    const cube = editor.engine.world.findByName('Cube');
    expect(cube).not.toBeNull();
    editor.select(cube);
    expect(editor.selection).toBe(cube);
    editor.refreshInspector();
    expect(editor.inspector.root.textContent).toContain('Mesh Renderer');

    // Exercise edit commands and undo.
    editor.createPrimitive('primitive:sphere');
    expect(editor.engine.world.entityCount).toBe(4);
    editor.undoAction();
    expect(editor.engine.world.entityCount).toBe(3);

    // Play/stop must restore the authored scene.
    editor.engine.play();
    editor.engine.tick(1 / 60);
    editor.engine.stop();
    expect(editor.engine.mode).toBe('edit');
    expect(editor.engine.world.findByName('Cube')).not.toBeNull();

    editor.dispose();
    app.remove();
    localStorage.clear();
  });

  it('loads the Foundry demo, runs its scripts and restores on stop', () => {
    localStorage.clear();
    const app = document.createElement('div');
    document.body.appendChild(app);
    const editor = new Editor(document.createElement('canvas'));
    editor.mount(app);

    expect(editor.engine.world.name).toBe('Astra Foundry');
    editor.engine.tick(1 / 60);
    const stats = editor.engine.renderer.stats;
    expect(stats.drawCalls + stats.shadowDrawCalls).toBeGreaterThan(0);
    expect(stats.triangles).toBeGreaterThan(0);

    const crane = editor.engine.world.findByName('Crane Arm');
    expect(crane).not.toBeNull();
    const craneBefore = editor.engine.world.getTransform(crane!)!.rotation.clone();

    Logger.instance.clear();
    editor.engine.play();
    for (let i = 0; i < 6; i++) editor.engine.tick(1 / 60);
    expect(editor.engine.mode).toBe('play');
    expect(editor.engine.physics.bodyCount).toBeGreaterThan(0);
    expect(editor.engine.renderer.stats.pointLights).toBeGreaterThan(0);

    // scripts actually animate the hierarchy, and none of them error
    const craneAfter = editor.engine.world.getTransform(crane!)!.rotation;
    expect(craneAfter.equals(craneBefore)).toBe(false);
    const scriptErrors = Logger.instance.entries.filter((e) => e.level === 'error' && e.channel === 'script');
    expect(scriptErrors.map((e) => e.message)).toEqual([]);

    editor.engine.stop();
    expect(editor.engine.mode).toBe('edit');
    expect(editor.engine.world.findByName('Energy Core')).not.toBeNull();
    expect(editor.hierarchy.root.querySelectorAll('.hierarchy-row').length).toBeGreaterThan(15);

    editor.dispose();
    app.remove();
    localStorage.clear();
  });

  it('imports a glTF model, registers its geometry and keeps it in the saved bundle', async () => {
    localStorage.clear();
    const app = document.createElement('div');
    document.body.appendChild(app);
    const editor = new Editor(document.createElement('canvas'));
    editor.mount(app);

    const before = editor.engine.world.entityCount;
    await editor.importModel({ name: 'fixture.glb', data: buildTriangleGlb() });

    expect(editor.engine.world.entityCount).toBeGreaterThan(before);
    expect(editor.engine.importedMeshIds()).toContain('gltf:fixture:mesh:0:0');
    expect(editor.engine.world.findByName('Triangle')).not.toBeNull();

    const bundle = editor.engine.getSceneBundle();
    expect(bundle.meshes.some((mesh) => mesh.id === 'gltf:fixture:mesh:0:0')).toBe(true);

    // A fresh engine loading the bundle must rebuild the imported geometry.
    editor.engine.loadSceneBundle(bundle);
    expect(editor.engine.hasImportedMesh('gltf:fixture:mesh:0:0')).toBe(true);
    expect(editor.engine.world.findByName('Triangle')).not.toBeNull();
    editor.engine.tick(1 / 60);
    expect(editor.engine.renderer.stats.width).toBeGreaterThan(0);

    editor.dispose();
    app.remove();
    localStorage.clear();
  });
});
