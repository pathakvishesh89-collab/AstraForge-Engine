// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Profiler, Time, World, deserializeScene, log } from '@astra/core';
import { FreeCamera, MaterialLibrary } from '@astra/renderer';
import { PhysicsWorld } from '@astra/physics';
import { ScriptLibrary } from '@astra/scripting';
import { DEMO_SCRIPTS, createFoundryBundle } from '@astra/content';
import { HierarchyPanel } from '../apps/editor/src/ui/hierarchy';
import { InspectorPanel } from '../apps/editor/src/ui/inspector';
import { DockPanel } from '../apps/editor/src/ui/dock';
import { Viewport } from '../apps/editor/src/ui/viewport';
import type { Editor } from '../apps/editor/src/editor';

function makeEditorStub() {
  const world = new World();
  deserializeScene(world, createFoundryBundle());

  const scriptLibrary = new ScriptLibrary();
  for (const script of DEMO_SCRIPTS) scriptLibrary.add(script);

  const materials = new MaterialLibrary();
  const meshes = {
    ids: () => ['primitive:cube', 'primitive:sphere', 'primitive:torus'],
    get: () => ({ triangleCount: 12 }),
  };
  const textures = {
    list: () => [{ id: 'tex:panel', label: 'Panel', create: () => document.createElement('canvas') }],
  };
  const stats = {
    drawCalls: 10,
    shadowDrawCalls: 2,
    triangles: 1000,
    visibleObjects: 8,
    culledObjects: 1,
    pointLights: 2,
    spotLights: 1,
    width: 1280,
    height: 720,
  };

  const scriptDefaults: Record<string, { type: string; default: unknown }> = {
    speed: { type: 'number', default: 1.5 },
    tint: { type: 'color', default: '#ffa63d' },
  };

  const engine = {
    world,
    physics: new PhysicsWorld(),
    time: new Time(),
    profiler: new Profiler(),
    scriptLibrary,
    scripts: { getDefaults: () => scriptDefaults },
    renderer: { meshes, materials, textures, stats, gizmo: { hover: null, mode: 'translate' } },
    audio: { play: () => undefined, unlock: () => undefined },
    mode: 'edit',
    renderOptions: {},
  };

  const stub = {
    engine,
    selection: null as number | null,
    selectedMaterial: null as string | null,
    gizmoMode: 'translate',
    forceRedraw: () => undefined,
    touch: () => undefined,
    requestHierarchyRefresh: () => undefined,
    requestInspectorRefresh: () => undefined,
    refreshInspectorValues: () => undefined,
    refreshAssets: () => undefined,
    select: () => undefined,
    selectMaterial: () => undefined,
    selectTexture: () => undefined,
    commitProp: () => undefined,
    commitScriptProp: () => undefined,
    commitComponentChange: () => undefined,
    commitTransformComponent: () => undefined,
    commitTransformDrag: () => undefined,
    addComponent: () => undefined,
    removeComponent: () => undefined,
    renameEntity: () => undefined,
    setEntityActive: () => undefined,
    deleteSelection: () => undefined,
    duplicateSelection: () => undefined,
    reparent: () => undefined,
    createEntity: () => 0,
    createPrimitive: () => 0,
    createLight: () => 0,
    createCamera: () => 0,
    createPhysicsCube: () => 0,
    resetTransform: () => undefined,
    focusSelection: () => undefined,
    showEnvironment: () => undefined,
    openScriptEditor: () => undefined,
    attachScript: () => undefined,
    deleteScript: () => undefined,
    createScript: () => undefined,
    createMaterial: () => undefined,
    duplicateMaterial: () => undefined,
    deleteMaterial: () => undefined,
    assignMaterial: () => undefined,
    cycleScript: () => '',
    getScriptDefaults: () => scriptDefaults,
    getSelectedMaterial: () => (stub.selectedMaterial ? materials.get(stub.selectedMaterial) ?? null : null),
    getAssetOptions: () => [],
    getTextureOptions: () => textures.list().map((t) => ({ value: t.id, label: t.label })),
    newScene: () => undefined,
    loadDemo: () => undefined,
  } as unknown as Editor & { selection: number | null; selectedMaterial: string | null };

  return { stub, world, materials };
}

let stub: ReturnType<typeof makeEditorStub>['stub'];
let world: World;

beforeAll(() => {
  const made = makeEditorStub();
  stub = made.stub;
  world = made.world;
  // jsdom has no canvas backend; the profiler tolerates a null 2D context but
  // silencing the lookup keeps the test output clean.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe('Editor UI (jsdom)', () => {
  it('renders the hierarchy from the demo scene', () => {
    const panel = new HierarchyPanel(stub);
    panel.refresh();
    const rows = panel.root.querySelectorAll('.hierarchy-row');
    expect(rows.length).toBeGreaterThan(30);
    expect(panel.root.textContent).toContain('Energy Core');
  });

  it('renders the scene environment with no selection', () => {
    const panel = new InspectorPanel(stub);
    panel.refresh();
    const text = panel.root.textContent ?? '';
    expect(text).toContain('Sky & Sun');
    expect(text).toContain('Fog');
    expect(text).toContain('Shadows');
    expect(text).toContain('Post Processing');
    expect(panel.root.querySelectorAll('.prop-row').length).toBeGreaterThan(10);
  });

  it('renders an entity inspector with transform and components', () => {
    const entity = world.findByName('Energy Core');
    expect(entity).not.toBeNull();
    stub.selection = entity;
    const panel = new InspectorPanel(stub);
    panel.refresh();
    const text = panel.root.textContent ?? '';
    expect(panel.root.querySelector<HTMLInputElement>('.entity-name-input')!.value).toBe('Energy Core');
    expect(text).toContain('Point Light');
    expect(text).toContain('Audio Source');
    expect(text).toContain('Script');
    expect(panel.root.querySelectorAll('.num-input').length).toBeGreaterThanOrEqual(9);
    expect(panel.root.querySelector('.add-component')).not.toBeNull();
  });

  it('renders the material editor', () => {
    stub.selection = null;
    stub.selectedMaterial = 'metal';
    const panel = new InspectorPanel(stub);
    panel.refresh();
    const text = panel.root.textContent ?? '';
    expect(panel.root.querySelector<HTMLInputElement>('.entity-name-input')!.value).toBe('Brushed Steel');
    expect(text).toContain('Metallic');
    expect(text).toContain('Assign to Selection');
    stub.selectedMaterial = null;
  });

  it('renders asset cards and switches dock tabs', () => {
    log.info('ui smoke test', 'test');
    const dock = new DockPanel(stub);
    dock.root.querySelector('.assets-view');
    expect(dock.root.querySelectorAll('.asset-card').length).toBeGreaterThan(2);

    dock.setTab('console');
    expect(dock.root.querySelectorAll('.console-row').length).toBeGreaterThan(0);
    expect(dock.root.textContent).toContain('ui smoke test');

    dock.setTab('profiler');
    expect(dock.root.querySelectorAll('.counter').length).toBeGreaterThan(0);

    dock.setTab('assets');
    dock.refresh();
    expect(dock.root.querySelectorAll('.asset-card').length).toBeGreaterThan(0);
  });
});

describe('Editor UI wiring', () => {
  it('selects entities from hierarchy rows and toggles visibility', () => {
    const select = vi.fn();
    const setActive = vi.fn();
    (stub as any).select = select;
    (stub as any).setEntityActive = setActive;

    const panel = new HierarchyPanel(stub);
    panel.refresh();
    const firstRow = panel.root.querySelector<HTMLElement>('.hierarchy-row')!;
    firstRow.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(select).toHaveBeenCalled();
    const firstEntity = select.mock.calls[0][0];
    expect(world.isAlive(firstEntity)).toBe(true);

    const eye = firstRow.querySelector<HTMLButtonElement>('.tree-eye')!;
    eye.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(setActive).toHaveBeenCalledWith(firstEntity, false);
  });

  it('commits numeric property edits through the controller', () => {
    const commitTransform = vi.fn();
    (stub as any).commitTransformComponent = commitTransform;
    (stub as any).selection = world.findByName('Energy Core');

    const panel = new InspectorPanel(stub);
    panel.refresh();
    const input = panel.root.querySelector<HTMLInputElement>('.prop-row .num-input')!;
    expect(input).not.toBeNull();
    input.value = '3.5';
    input.dispatchEvent(new Event('blur'));
    expect(commitTransform).toHaveBeenCalled();
    expect(commitTransform.mock.calls[0][1]).toBe('position');

    const transform = world.getTransform((stub as any).selection)!;
    expect(transform.position.x).toBeCloseTo(3.5, 5);
  });

  it('opens materials from the asset browser', () => {
    const selectMaterial = vi.fn();
    (stub as any).selectMaterial = selectMaterial;
    const dock = new DockPanel(stub);
    dock.setTab('assets');
    const materialTab = Array.from(dock.root.querySelectorAll<HTMLButtonElement>('.chip')).find((c) => c.textContent?.includes('Materials'))!;
    materialTab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const card = dock.root.querySelector<HTMLElement>('.asset-card')!;
    expect(card).not.toBeNull();
    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selectMaterial).toHaveBeenCalled();
  });
});

describe('Viewport chrome', () => {
  it('builds the toolbar, HUD and play badge', () => {
    const engine = {
      ...stub.engine,
      editorCamera: new FreeCamera(),
      resize: () => undefined,
      renderer: {
        ...stub.engine.renderer,
        setDpr: () => undefined,
        computeEntityBounds: () => null,
        gizmo: {
          hover: null,
          mode: 'translate',
          hitTest: () => null,
          beginDrag: () => true,
          dragTo: () => null,
          endDrag: () => undefined,
        },
      },
    };
    const editor = {
      ...stub,
      engine,
      gizmoMode: 'translate',
      showGrid: true,
      setGizmoMode: () => undefined,
      toggleGrid: () => undefined,
      showEnvironment: () => undefined,
    };

    const canvas = document.createElement('canvas');
    const viewport = new Viewport(editor as any, canvas);
    expect(viewport.root.querySelectorAll('.tool-btn[data-mode]').length).toBe(3);
    expect(viewport.root.querySelectorAll('.hud-chip').length).toBe(6);

    viewport.updateHud();
    expect(viewport.root.textContent).toContain('60');
    expect(viewport.root.textContent).toContain('PLAYING');

    editor.gizmoMode = 'rotate';
    viewport.syncToolbar();
    const rotate = viewport.root.querySelector<HTMLElement>('.tool-btn[data-mode="rotate"]')!;
    expect(rotate.classList.contains('active')).toBe(true);

    viewport.update(0.016);
    viewport.dispose();
  });
});
