import { AABB, Color, Quat, Vec3, clamp } from '@astra/math';
import {
  clonePropValue,
  createDefaultSceneSettings,
  getComponentClass,
  log,
  propFromJson,
  serializeScene,
  type Entity,
  type SceneData,
} from '@astra/core';
import {
  CameraComponent,
  Material,
  MeshRenderer,
  PointLight,
  SpotLight,
  type GizmoMode,
} from '@astra/renderer';
import { BoxCollider, RigidBody } from '@astra/physics';
import { ScriptComponent } from '@astra/scripting';
import { Engine, type EngineMode } from '@astra/runtime';
import { createFoundryBundle } from '@astra/content';
import { parseGltf, type ImportedModel, type ImportedNode, type ImportedTexture } from '@astra/importer';
import { AnimationPlayer } from '@astra/animation';
import { h, icon, clear } from './ui/dom';
import {
  confirmDialog,
  contextMenu,
  modal,
  textField,
  toast,
  type MenuItem,
} from './ui/widgets';
import { Viewport } from './ui/viewport';
import { HierarchyPanel } from './ui/hierarchy';
import { InspectorPanel } from './ui/inspector';
import { DockPanel } from './ui/dock';
import { ENGINE_VERSION } from './version';
import type { AstraDesktopBridge } from './desktop';

export interface Command {
  label: string;
  undo: () => void;
  redo: () => void;
}

export class UndoStack {
  private commands: Command[] = [];
  private index = 0;
  onChange: (() => void) | null = null;

  get canUndo(): boolean {
    return this.index > 0;
  }
  get canRedo(): boolean {
    return this.index < this.commands.length;
  }
  get undoLabel(): string {
    return this.canUndo ? this.commands[this.index - 1].label : '';
  }
  get redoLabel(): string {
    return this.canRedo ? this.commands[this.index].label : '';
  }

  push(command: Command): void {
    this.commands.length = this.index;
    this.commands.push(command);
    if (this.commands.length > 120) this.commands.shift();
    this.index = this.commands.length;
    this.onChange?.();
  }

  undo(): boolean {
    if (!this.canUndo) return false;
    this.index--;
    this.commands[this.index].undo();
    this.onChange?.();
    return true;
  }

  redo(): boolean {
    if (!this.canRedo) return false;
    this.commands[this.index].redo();
    this.index++;
    this.onChange?.();
    return true;
  }

  clear(): void {
    this.commands = [];
    this.index = 0;
    this.onChange?.();
  }
}

const AUTOSAVE_KEY = 'astraforge.autosave.v2';

export class Editor {
  readonly engine: Engine;
  readonly undo = new UndoStack();
  readonly viewport: Viewport;
  readonly hierarchy: HierarchyPanel;
  readonly inspector: InspectorPanel;
  readonly dock: DockPanel;

  selection: Entity | null = null;
  selectedMaterial: string | null = null;
  gizmoMode: GizmoMode = 'translate';
  showGrid = true;
  snapEnabled = false;
  autoSaveEnabled = true;

  private root: HTMLElement | null = null;
  private topbar!: HTMLElement;
  private workspace!: HTMLElement;
  private statusbar!: HTMLElement;
  private sceneNameEl!: HTMLElement;
  private dirtyDot!: HTMLElement;
  private statusSelection!: HTMLElement;
  private statusEntities!: HTMLElement;
  private statusRenderer!: HTMLElement;
  private statusAutosave!: HTMLElement;
  private playButton!: HTMLButtonElement;
  private pauseButton!: HTMLButtonElement;
  private stopButton!: HTMLButtonElement;
  private fpsChip!: HTMLElement;
  private frame = 0;
  private pendingHierarchy = false;
  private pendingInspector = false;
  private dirty = false;
  private saveTimer: number | null = null;
  private lastMode: EngineMode = 'edit';
  private disposed = false;
  private readonly desktop: AstraDesktopBridge | undefined =
    typeof window !== 'undefined' ? window.astraDesktop : undefined;
  private disposeDesktopMenu: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine({ canvas, autoStart: false });
    this.viewport = new Viewport(this, canvas);
    this.hierarchy = new HierarchyPanel(this);
    this.inspector = new InspectorPanel(this);
    this.dock = new DockPanel(this);

    this.buildLayout();
    this.bindWorldEvents();
    this.bindKeyboard();
    this.bindDesktopBridge();
    this.bindModelDrop();
    this.undo.onChange = () => this.updateStatus();
    this.engine.onFrame = (dt) => this.onFrame(dt);
    this.engine.onSceneRestored = () => {
      this.selection = null;
      this.selectedMaterial = null;
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
    };

    this.restoreOrLoadDemo();
    this.viewport.syncToolbar();
    this.engine.start();
    this.updateStatus();
    log.info('AstraForge editor ready', 'editor');
  }

  // ------------------------------------------------------------------ layout

  private buildLayout(): void {
    this.sceneNameEl = h('span', { class: 'scene-name-label', text: 'Untitled' });
    this.dirtyDot = h('span', { class: 'dirty-dot', title: 'Unsaved changes' });
    this.fpsChip = h('span', { class: 'fps-chip', text: '60 FPS' });
    this.statusSelection = h('span', { class: 'status-item', text: 'Nothing selected' });
    this.statusEntities = h('span', { class: 'status-item', text: '0 entities' });
    this.statusRenderer = h('span', { class: 'status-item', text: 'WebGL2' });
    this.statusAutosave = h('span', { class: 'status-item', text: 'Autosave on' });

    this.playButton = h('button', {
      class: 'play-btn',
      title: 'Play (Ctrl+P)',
      on: { click: () => this.togglePlay() },
    }, icon('play', 14), h('span', { text: 'Play' })) as HTMLButtonElement;
    this.pauseButton = h('button', {
      class: 'icon-btn transport-btn',
      title: 'Pause',
      on: { click: () => this.togglePause() },
    }, icon('pause', 14)) as HTMLButtonElement;
    this.stopButton = h('button', {
      class: 'icon-btn transport-btn',
      title: 'Stop',
      on: { click: () => this.stopPlay() },
    }, icon('stop', 14)) as HTMLButtonElement;

    this.topbar = h(
      'header',
      { class: 'topbar' },
      h(
        'div',
        { class: 'brand' },
        h('div', { class: 'brand-mark' }, h('span')),
        h('div', { class: 'brand-text' }, h('strong', { text: 'ASTRAFORGE' }), h('span', { text: 'ENGINE' })),
      ),
      h(
        'nav',
        { class: 'menubar' },
        this.menuButton('File', this.fileMenu()),
        this.menuButton('Edit', this.editMenu()),
        this.menuButton('Entity', this.entityMenu()),
        this.menuButton('View', this.viewMenu()),
        this.menuButton('Help', this.helpMenu()),
      ),
      h('div', { class: 'topbar-center' }, this.sceneNameEl, this.dirtyDot),
      h(
        'div',
        { class: 'topbar-right' },
        this.fpsChip,
        h('span', { class: 'topbar-divider' }),
        h('div', { class: 'transport' }, this.playButton, this.pauseButton, this.stopButton),
      ),
    );

    this.workspace = h(
      'div',
      { class: 'workspace' },
      this.hierarchy.root,
      h('div', { class: 'viewport-column' }, this.viewport.root),
      this.inspector.root,
    );

    this.statusbar = h(
      'footer',
      { class: 'statusbar' },
      this.statusSelection,
      h('span', { class: 'status-sep' }),
      this.statusEntities,
      h('span', { class: 'status-sep' }),
      this.statusRenderer,
      h('span', { class: 'status-grow' }),
      h('span', { class: 'status-item', text: 'Ctrl+S save · F1 shortcuts' }),
      h('span', { class: 'status-sep' }),
      this.statusAutosave,
    );
  }

  private menuButton(label: string, items: MenuItem[]): HTMLElement {
    const btn = h(
      'button',
      {
        class: 'menu-button',
        text: label,
        on: {
          click: (e) => {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            contextMenu(items, rect.left, rect.bottom + 4);
          },
        },
      },
      h('span', { text: label }),
    );
    return btn;
  }

  mount(root: HTMLElement): void {
    this.root = root;
    clear(root);
    root.appendChild(this.topbar);
    root.appendChild(this.workspace);
    root.appendChild(this.dock.root);
    root.appendChild(this.statusbar);
    requestAnimationFrame(() => {
      this.viewport.update(0.016);
      this.engine.resize(this.viewport.root.clientWidth, this.viewport.root.clientHeight);
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
    });
  }

  // ----------------------------------------------------------------- menus

  private fileMenu(): MenuItem[] {
    return [
      { label: 'New Scene', icon: 'folder', shortcut: 'Ctrl+N', onClick: () => this.newScene() },
      { label: 'Open Scene…', icon: 'upload', shortcut: 'Ctrl+O', onClick: () => this.openSceneDialog() },
      { label: 'Import Model… (glTF / GLB)', icon: 'cube', shortcut: 'Ctrl+I', onClick: () => this.importModelDialog() },
      { label: 'Save Scene', icon: 'save', shortcut: 'Ctrl+S', onClick: () => this.saveScene() },
      { label: 'Export Scene (.json)', icon: 'download', onClick: () => this.exportScene() },
      { separator: true },
      { label: 'Load Foundry Demo', icon: 'sparkle', onClick: () => this.loadDemo() },
      { separator: true },
      {
        label: 'Autosave',
        icon: 'settings',
        shortcut: this.autoSaveEnabled ? 'ON' : 'OFF',
        onClick: () => {
          this.autoSaveEnabled = !this.autoSaveEnabled;
          this.statusAutosave.textContent = this.autoSaveEnabled ? 'Autosave on' : 'Autosave off';
          toast(`Autosave ${this.autoSaveEnabled ? 'enabled' : 'disabled'}`);
        },
      },
      { label: 'Clear Autosave', icon: 'trash', danger: true, onClick: () => {
        localStorage.removeItem(AUTOSAVE_KEY);
        toast('Autosave cleared', 'success');
      } },
    ];
  }

  private editMenu(): MenuItem[] {
    return [
      { label: this.undo.canUndo ? `Undo ${this.undo.undoLabel}` : 'Undo', icon: 'undo', shortcut: 'Ctrl+Z', disabled: !this.undo.canUndo, onClick: () => this.undoAction() },
      { label: this.undo.canRedo ? `Redo ${this.undo.redoLabel}` : 'Redo', icon: 'redo', shortcut: 'Ctrl+Y', disabled: !this.undo.canRedo, onClick: () => this.redoAction() },
      { separator: true },
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', disabled: this.selection === null, onClick: () => this.duplicateSelection() },
      { label: 'Delete', icon: 'trash', shortcut: 'Del', danger: true, disabled: this.selection === null, onClick: () => this.deleteSelection() },
      { separator: true },
      { label: 'Reset Transform', icon: 'rotate', disabled: this.selection === null, onClick: () => this.selection !== null && this.resetTransform(this.selection) },
    ];
  }

  private entityMenu(): MenuItem[] {
    return [
      { label: 'Create Empty', icon: 'plus', onClick: () => this.createEntity('Entity') },
      {
        label: 'Create Primitive',
        icon: 'cube',
        submenu: [
          { label: 'Cube', onClick: () => this.createPrimitive('primitive:cube') },
          { label: 'Sphere', onClick: () => this.createPrimitive('primitive:sphere') },
          { label: 'Cylinder', onClick: () => this.createPrimitive('primitive:cylinder') },
          { label: 'Cone', onClick: () => this.createPrimitive('primitive:cone') },
          { label: 'Capsule', onClick: () => this.createPrimitive('primitive:capsule') },
          { label: 'Torus', onClick: () => this.createPrimitive('primitive:torus') },
          { label: 'Plane', onClick: () => this.createPrimitive('primitive:plane') },
        ],
      },
      { label: 'Physics Cube', icon: 'physics', onClick: () => this.createPhysicsCube() },
      { separator: true },
      { label: 'Camera', icon: 'camera', onClick: () => this.createCamera() },
      { label: 'Point Light', icon: 'light', onClick: () => this.createLight('point') },
      { label: 'Spot Light', icon: 'light', onClick: () => this.createLight('spot') },
      { separator: true },
      { label: 'Add Script…', icon: 'script', disabled: this.selection === null, onClick: () => this.openScriptPicker() },
    ];
  }

  private viewMenu(): MenuItem[] {
    return [
      { label: `${this.showGrid ? '✓ ' : ''}Show Grid`, icon: 'grid', shortcut: 'G', onClick: () => this.toggleGrid() },
      { label: `${this.snapEnabled ? '✓ ' : ''}Snap While Dragging`, icon: 'move', onClick: () => {
        this.snapEnabled = !this.snapEnabled;
        toast(`Snapping ${this.snapEnabled ? 'enabled' : 'disabled'}`);
      } },
      { separator: true },
      { label: 'Translate Gizmo', icon: 'move', shortcut: 'W', onClick: () => this.setGizmoMode('translate') },
      { label: 'Rotate Gizmo', icon: 'rotate', shortcut: 'E', onClick: () => this.setGizmoMode('rotate') },
      { label: 'Scale Gizmo', icon: 'scale', shortcut: 'R', onClick: () => this.setGizmoMode('scale') },
      { separator: true },
      { label: 'Focus Selection', icon: 'search', shortcut: 'F', onClick: () => this.focusSelection() },
      { label: 'Scene Environment', icon: 'sun', onClick: () => this.showEnvironment() },
      { separator: true },
      { label: 'Reset Camera', icon: 'camera', onClick: () => this.resetCamera() },
      ...(['edit', 'play'] as EngineMode[]).map((mode) => ({
        label: `${this.engine.mode === mode ? '✓ ' : ''}${mode === 'edit' ? 'Editing' : 'Playing'} Mode`,
        onClick: () => (mode === 'play' ? this.engine.play() : this.engine.stop()),
      })),
    ];
  }

  private helpMenu(): MenuItem[] {
    return [
      { label: 'Keyboard Shortcuts', icon: 'script', shortcut: 'F1', onClick: () => this.showShortcuts() },
      { label: 'Scripting API', icon: 'script', onClick: () => this.showScriptingDocs() },
      { label: 'About AstraForge', icon: 'sparkle', onClick: () => this.showAbout() },
    ];
  }

  // --------------------------------------------------------------- engine IO

  private restoreOrLoadDemo(): void {
    let restored = false;
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.entities) && data.entities.length > 0) {
          this.engine.loadSceneBundle(data);
          restored = true;
          toast('Restored your last session', 'success');
        }
      }
    } catch (err) {
      log.warn(`Could not restore autosave: ${String(err)}`, 'editor');
    }
    if (!restored) this.loadDemo(false);
    this.engine.world.events.on('cleared', () => {
      this.selection = null;
      this.selectedMaterial = null;
    });
  }

  loadDemo(announce = true): void {
    const bundle = createFoundryBundle();
    this.engine.loadSceneBundle(bundle);
    this.afterSceneLoad();
    if (announce) toast('Loaded “Astra Foundry” demo scene', 'success');
    this.markClean();
  }

  newScene(): void {
    const engine = this.engine;
    const world = engine.world;
    engine.scripts.stop();
    engine.physics.reset();
    world.clear();
    world.name = 'New Scene';
    world.settings = createDefaultSceneSettings();
    const camera = world.createEntity('Main Camera');
    const ct = world.getTransform(camera)!;
    ct.position.set(6, 4, 9);
    ct.rotation.copy(Quat.fromLookRotation(new Vec3(-6, -4, -9)));
    world.addComponent(camera, CameraComponent, { fov: 55, near: 0.1, far: 1500, primary: true });

    const ground = world.createEntity('Ground');
    const gt = world.getTransform(ground)!;
    gt.scale.set(40, 1, 40);
    world.addComponent(ground, MeshRenderer, { mesh: 'primitive:plane', material: 'deck' });
    world.addComponent(ground, RigidBody, { type: 'static' });

    const cube = this.spawnPrimitiveEntity('Cube', 'primitive:cube', null);
    const t = world.getTransform(cube)!;
    t.position.set(0, 1, 0);
    t.markDirty();

    this.selection = camera;
    this.selectedMaterial = null;
    this.undo.clear();
    this.afterSceneLoad();
    this.markClean();
    toast('New scene created');
  }

  private afterSceneLoad(): void {
    this.selection = this.selection !== null && this.engine.world.isAlive(this.selection) ? this.selection : null;
    this.selectedMaterial = null;
    this.engine.editorCamera.position.set(13.5, 8.4, 15.5);
    this.engine.editorCamera.lookAt(new Vec3(0.2, 2.6, 0));
    this.engine.editorCamera.sync(this.viewport.root.clientWidth / Math.max(1, this.viewport.root.clientHeight));
    this.undo.clear();
    this.requestHierarchyRefresh();
    this.requestInspectorRefresh();
    this.dock.refresh();
  }

  saveScene(): void {
    this.persistNow();
    if (this.desktop) {
      void this.saveSceneToFile(false);
      return;
    }
    toast('Scene saved to autosave', 'success');
  }

  private async saveSceneToFile(forceDialog: boolean): Promise<void> {
    const desktop = this.desktop;
    if (!desktop) return;
    const data = this.engine.getSceneBundle();
    const slug = data.name.replace(/[^a-z0-9-_]+/gi, '_') || 'scene';
    try {
      const result = await desktop.saveScene({
        text: JSON.stringify(data, null, 2),
        suggestedName: `${slug}.scene.json`,
        forceDialog,
      });
      if (result.saved) {
        this.markClean();
        toast(`Saved ${result.name ?? 'scene'}`, 'success');
      } else if (result.error) {
        toast(`Could not save scene: ${result.error}`, 'error', 5000);
      }
    } catch (err) {
      toast(`Could not save scene: ${err instanceof Error ? err.message : String(err)}`, 'error', 5000);
    }
  }

  private persistNow(): void {
    if (!this.autoSaveEnabled) return;
    try {
      const data = this.engine.getSceneBundle();
      let json = JSON.stringify(data);
      // Browser storage is ~5 MB. Imported geometry can be far larger, so the
      // autosave keeps the scene graph and drops the mesh payload when needed;
      // "Save Scene As" / "Export" always write the complete bundle.
      if (json.length > 4_000_000 && Array.isArray(data.meshes) && data.meshes.length > 0) {
        json = JSON.stringify({ ...data, meshes: [] });
        log.warn('Autosave skipped imported geometry (too large for browser storage) — use File → Save Scene As', 'editor');
      }
      localStorage.setItem(AUTOSAVE_KEY, json);
      this.markClean();
      this.statusAutosave.textContent = `Autosaved ${new Date().toLocaleTimeString(undefined, { hour12: false })}`;
    } catch (err) {
      log.error(`Autosave failed: ${String(err)}`, 'editor');
    }
  }

  scheduleAutosave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 700);
  }

  private exportScene(): void {
    if (this.desktop) {
      void this.saveSceneToFile(true);
      return;
    }
    const data = this.engine.getSceneBundle();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.name.replace(/[^a-z0-9-_]+/gi, '_') || 'scene'}.astra.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Scene exported', 'success');
  }

  private openSceneDialog(): void {
    if (this.desktop) {
      void this.openSceneFromDesktop();
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      this.loadSceneText(await file.text(), file.name);
    });
    input.click();
  }

  private async openSceneFromDesktop(): Promise<void> {
    const desktop = this.desktop;
    if (!desktop) return;
    try {
      const file = await desktop.openScene();
      if (!file) return;
      if (file.error) throw new Error(file.error);
      this.loadSceneText(file.text, file.name);
    } catch (err) {
      toast(`Could not open scene: ${err instanceof Error ? err.message : String(err)}`, 'error', 5000);
    }
  }

  private loadSceneText(text: string, name: string): void {
    try {
      const data = JSON.parse(text) as SceneData;
      if (!Array.isArray(data.entities)) throw new Error('Not an AstraForge scene');
      this.engine.loadSceneBundle(data);
      this.afterSceneLoad();
      toast(`Opened ${name}`, 'success');
    } catch (err) {
      toast(`Could not open scene: ${err instanceof Error ? err.message : String(err)}`, 'error', 5000);
    }
  }

  // ------------------------------------------------------------------ import

  /** Native dialog in the desktop build, an <input type=file> in the browser. */
  importModelDialog(): void {
    const desktop = this.desktop;
    if (desktop) {
      void (async () => {
        try {
          const file = await desktop.importModel();
          if (!file) return;
          if (file.error) throw new Error(file.error);
          await this.importModel({ name: file.name, data: base64ToArrayBuffer(file.base64) });
        } catch (err) {
          toast(`Import failed: ${describeError(err)}`, 'error', 6000);
        }
      })();
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.glb,.gltf,model/gltf-binary,model/gltf+json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const data = isTextModel(file.name) ? await file.text() : await file.arrayBuffer();
      await this.importModel({ name: file.name, data });
    });
    input.click();
  }

  /** Import a parsed glTF/GLB payload into the current scene. */
  async importModel(file: { name: string; data: ArrayBuffer | string }): Promise<void> {
    const engine = this.engine;
    try {
      const model: ImportedModel = parseGltf(file.data, { name: file.name });
      if (model.meshes.length === 0) {
        toast(`"${file.name}" has no triangle geometry to import`, 'error', 6000);
        return;
      }
      const before = engine.getSceneBundle();

      for (const warning of model.warnings) log.warn(`${file.name}: ${warning}`, 'import');
      engine.renderer.materials.loadJson(model.materials as never);
      for (const texture of model.textures) await this.registerImportedTexture(texture);
      for (const mesh of model.meshes) engine.registerMesh(mesh.id, mesh.data);
      if (model.animations.length > 0) engine.animation.loadJson(model.animations.map((a) => a.clip));

      const clipsByNode = new Map<number, string[]>();
      for (const animation of model.animations) {
        const list = clipsByNode.get(animation.nodeIndex) ?? [];
        list.push(animation.clip.id);
        clipsByNode.set(animation.nodeIndex, list);
      }

      const root = engine.world.createEntity(model.name);
      for (const node of model.nodes) this.buildImportedNode(model, node, root, clipsByNode, engine.world);

      this.frameImportedModel(model);
      const after = engine.getSceneBundle();
      this.undo.push({
        label: `Import ${model.name}`,
        undo: () => this.restoreBundle(before),
        redo: () => this.restoreBundle(after),
      });

      this.afterSceneLoad();
      this.select(root);
      this.touch();
      toast(
        `Imported ${model.name}: ${model.stats.meshes} mesh(es), ${model.stats.triangles.toLocaleString()} tris, ${model.stats.materials} material(s)` +
          (model.stats.animations > 0 ? `, ${model.stats.animations} clip(s)` : ''),
        'success',
        4500,
      );
      if (model.stats.skinnedNodes > 0) {
        toast('Skinned nodes were imported as static meshes — skeletal animation is not supported yet', 'info', 6000);
      }
    } catch (err) {
      const message = describeError(err);
      log.error(`Import of "${file.name}" failed: ${message}`, 'import');
      toast(`Import failed: ${message}`, 'error', 6500);
    }
  }

  private buildImportedNode(
    model: ImportedModel,
    node: ImportedNode,
    parent: Entity,
    clipsByNode: Map<number, string[]>,
    world: typeof this.engine.world,
  ): void {
    const entity = world.createEntity(node.name, parent);
    const transform = world.getTransform(entity);
    if (transform) {
      transform.position.set(node.position[0], node.position[1], node.position[2]);
      transform.rotation.set(node.rotation[0], node.rotation[1], node.rotation[2], node.rotation[3]);
      transform.scale.set(node.scale[0], node.scale[1], node.scale[2]);
      transform.markDirty();
    }
    for (const meshId of node.meshIds) {
      const mesh = model.meshes.find((m) => m.id === meshId);
      if (!mesh) continue;
      const child = world.createEntity(mesh.name, entity);
      world.addComponent(child, MeshRenderer, { mesh: mesh.id, material: mesh.materialId });
    }
    const clips = clipsByNode.get(node.index);
    if (clips && clips.length > 0) {
      world.addComponent(entity, AnimationPlayer, { clip: clips[0], playing: true, loop: true, speed: 1 });
    }
    for (const child of node.children) this.buildImportedNode(model, child, entity, clipsByNode, world);
  }

  private restoreBundle(bundle: Parameters<typeof this.engine.loadSceneBundle>[0]): void {
    this.engine.loadSceneBundle(bundle);
    this.afterSceneLoad();
  }

  private async registerImportedTexture(texture: ImportedTexture): Promise<void> {
    if (typeof createImageBitmap !== 'function') return;
    try {
      const blob = new Blob([texture.bytes.slice()], { type: texture.mimeType });
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      this.engine.renderer.textures.addCanvas(texture.id, canvas, texture.srgb);
    } catch (err) {
      log.warn(`Texture "${texture.name}" could not be decoded: ${describeError(err)}`, 'import');
    }
  }

  /** Point the editor camera at the imported geometry's bounds. */
  private frameImportedModel(model: ImportedModel): void {
    const bounds = new AABB();
    bounds.makeEmpty();
    let found = false;
    for (const mesh of model.meshes) {
      bounds.expandByBox(mesh.data.bounds);
      found = true;
    }
    const camera = this.engine.editorCamera;
    const ratio = this.viewport.root.clientWidth / Math.max(1, this.viewport.root.clientHeight);
    if (!found || !Number.isFinite(bounds.min.x)) {
      camera.sync(ratio);
      return;
    }
    const center = bounds.getCenter(new Vec3());
    const radius = Math.max(bounds.getSize(new Vec3()).length() * 0.6, 1.5);
    camera.position.set(center.x + radius * 1.7, center.y + radius * 1.15, center.z + radius * 1.7);
    camera.lookAt(center);
    camera.sync(ratio);
  }

  private bindModelDrop(): void {
    const target = this.viewport.root;
    const accepts = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    target.addEventListener('dragover', (event) => {
      if (!accepts(event)) return;
      event.preventDefault();
      target.classList.add('drop-target');
    });
    target.addEventListener('dragleave', () => target.classList.remove('drop-target'));
    target.addEventListener('drop', (event) => {
      if (!accepts(event)) return;
      event.preventDefault();
      target.classList.remove('drop-target');
      const file = event.dataTransfer?.files?.[0];
      if (!file) return;
      if (!/\.(glb|gltf)$/i.test(file.name)) {
        toast('Drop a .glb or .gltf model file', 'error', 4000);
        return;
      }
      void (async () => {
        const data = isTextModel(file.name) ? await file.text() : await file.arrayBuffer();
        await this.importModel({ name: file.name, data });
      })();
    });
  }

  // ------------------------------------------------------------- desktop host

  private bindDesktopBridge(): void {
    if (!this.desktop) return;
    this.disposeDesktopMenu = this.desktop.onMenu((action) => this.handleDesktopAction(action));
  }

  private handleDesktopAction(action: string): void {
    switch (action) {
      case 'new-scene': this.newScene(); break;
      case 'open-scene': this.openSceneDialog(); break;
      case 'import-model': this.importModelDialog(); break;
      case 'save-scene': this.saveScene(); break;
      case 'save-scene-as': void this.saveSceneToFile(true); break;
      case 'export-scene': this.exportScene(); break;
      case 'load-demo': this.loadDemo(); break;
      case 'undo': this.undoAction(); break;
      case 'redo': this.redoAction(); break;
      case 'duplicate': this.duplicateSelection(); break;
      case 'delete': this.deleteSelection(); break;
      case 'play-toggle': this.togglePlay(); break;
      case 'stop': this.stopPlay(); break;
      case 'focus': this.focusSelection(); break;
      case 'environment': this.showEnvironment(); break;
      case 'shortcuts': this.showShortcuts(); break;
      case 'scripting-docs': this.showScriptingDocs(); break;
      case 'about': this.showAbout(); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ state

  touch(): void {
    this.dirty = true;
    this.dirtyDot.classList.add('visible');
    this.engine.renderer.gizmo.hover = null;
    this.scheduleAutosave();
  }

  private markClean(): void {
    this.dirty = false;
    this.dirtyDot.classList.remove('visible');
  }

  select(entity: Entity | null): void {
    if (entity !== null && !this.engine.world.isAlive(entity)) entity = null;
    if (this.selection === entity && this.selectedMaterial === null) return;
    this.selection = entity;
    this.selectedMaterial = null;
    this.engine.renderer.gizmo.hover = null;
    this.requestHierarchyRefresh();
    this.requestInspectorRefresh();
    this.updateStatus();
    this.engine.audio.play('click', { volume: 0.08 });
  }

  selectMaterial(id: string | null): void {
    this.selectedMaterial = id;
    this.selection = id ? null : this.selection;
    this.requestInspectorRefresh();
  }

  selectTexture(id: string): void {
    const entry = this.engine.renderer.textures.list().find((t) => t.id === id);
    if (!entry) return;
    const canvas = entry.create();
    canvas.className = 'texture-preview';
    modal({
      title: entry.label,
      subtitle: id,
      content: h('div', { class: 'texture-modal' }, canvas, h('p', { class: 'hint', text: 'Procedurally generated at runtime. Assign it from a material’s texture slot.' })),
      width: 520,
      actions: [
        h('button', {
          class: 'btn btn-primary',
          text: 'Copy ID',
          on: {
            click: async () => {
              try {
                await navigator.clipboard.writeText(id);
                toast('Texture id copied', 'success');
              } catch {
                toast(id);
              }
            },
          },
        }),
      ],
    });
  }

  forceRedraw(): void {
    this.engine.renderOptions.selection = this.engine.mode === 'edit' ? this.selection : null;
  }

  requestHierarchyRefresh(): void {
    this.pendingHierarchy = true;
  }

  requestInspectorRefresh(): void {
    this.pendingInspector = true;
  }

  refreshHierarchy(): void {
    this.hierarchy.refresh();
  }

  refreshInspector(): void {
    this.inspector.refresh();
  }

  refreshInspectorValues(): void {
    this.inspector.refreshValues();
  }

  refreshAssets(): void {
    this.dock.refresh();
  }

  private refreshAllPanels(): void {
    this.pendingHierarchy = false;
    this.pendingInspector = false;
    this.hierarchy.refresh();
    this.inspector.refresh();
    this.dock.refresh();
  }

  private bindWorldEvents(): void {
    const events = this.engine.world.events;
    const structural = () => {
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
      this.updateStatus();
    };
    events.on('entityCreated', structural);
    events.on('entityDestroyed', structural);
    events.on('componentAdded', structural);
    events.on('componentRemoved', structural);
    events.on('hierarchyChanged', () => this.requestHierarchyRefresh());
    events.on('nameChanged', () => this.requestHierarchyRefresh());
    events.on('activeChanged', () => {
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
      this.forceRedraw();
    });
  }

  private onFrame(dt: number): void {
    if (this.disposed) return;
    this.frame++;
    this.viewport.update(dt);
    this.engine.renderOptions.selection = this.engine.mode === 'edit' ? this.selection : null;
    this.engine.renderOptions.showGrid = this.showGrid && this.engine.mode === 'edit';
    this.engine.renderOptions.gridOpacity = 0.5;
    this.engine.renderOptions.gizmo =
      this.engine.mode === 'edit' && this.selection !== null
        ? { mode: this.gizmoMode, hover: this.engine.renderer.gizmo.hover }
        : null;

    if (this.engine.mode !== this.lastMode) {
      this.lastMode = this.engine.mode;
      this.updateTransport();
      this.engine.renderer.gizmo.hover = null;
    }

    if (this.frame % 5 === 0) {
      this.viewport.updateHud();
      this.dock.updateLive();
      this.fpsChip.textContent = `${this.engine.time.fps.toFixed(0)} FPS`;
      this.fpsChip.classList.toggle('low', this.engine.time.fps < 30);
    }
    if (this.pendingHierarchy || this.pendingInspector) {
      if (this.pendingHierarchy) this.hierarchy.refresh();
      if (this.pendingInspector) this.inspector.refresh();
      this.pendingHierarchy = false;
      this.pendingInspector = false;
    }
  }

  private updateStatus(): void {
    if (!this.statusSelection) return;
    const world = this.engine.world;
    if (this.selection !== null && world.isAlive(this.selection)) {
      this.statusSelection.textContent = `${world.getName(this.selection)} · #${this.selection}`;
    } else if (this.selectedMaterial) {
      this.statusSelection.textContent = `Material · ${this.selectedMaterial}`;
    } else {
      this.statusSelection.textContent = 'Nothing selected';
    }
    this.statusEntities.textContent = `${world.entityCount} entities`;
    const caps = this.engine.renderer.device.caps;
    this.statusRenderer.textContent = caps.renderer.length > 46 ? `${caps.renderer.slice(0, 46)}…` : caps.renderer;
    this.statusRenderer.title = `${caps.vendor} — ${caps.renderer}\n${caps.shaderVersion}`;
    this.sceneNameEl.textContent = world.name;
    document.title = `${world.name} — AstraForge`;
    this.updateTransport();
  }

  private updateTransport(): void {
    if (!this.playButton) return;
    const mode = this.engine.mode;
    this.playButton.classList.toggle('playing', mode !== 'edit');
    const label = this.playButton.querySelector('span');
    if (label) label.textContent = mode === 'play' ? 'Pause' : mode === 'paused' ? 'Resume' : 'Play';
    const iconEl = this.playButton.querySelector('svg');
    if (iconEl) iconEl.replaceWith(icon(mode === 'play' ? 'pause' : 'play', 14));
    this.pauseButton.disabled = mode !== 'play';
    this.stopButton.disabled = mode === 'edit';
    this.topbar.classList.toggle('is-playing', mode !== 'edit');
  }

  private togglePlay(): void {
    if (this.engine.mode === 'edit') {
      this.engine.audio.unlock();
      this.engine.play();
      this.selection = null;
      this.selectedMaterial = null;
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
      toast('Playing — WASD to fly the beacon', 'info');
    } else if (this.engine.mode === 'play') {
      this.engine.pause();
    } else {
      this.engine.resume();
    }
    this.updateTransport();
  }

  private togglePause(): void {
    if (this.engine.mode === 'play') this.engine.pause();
    else if (this.engine.mode === 'paused') this.engine.resume();
    this.updateTransport();
  }

  private stopPlay(): void {
    this.engine.stop();
    this.updateTransport();
    this.requestHierarchyRefresh();
    this.requestInspectorRefresh();
  }

  // ------------------------------------------------------------- shortcuts

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        this.saveScene();
        return;
      }
      if (mod && e.code === 'KeyN') {
        e.preventDefault();
        this.newScene();
        return;
      }
      if (mod && e.code === 'KeyO') {
        e.preventDefault();
        this.openSceneDialog();
        return;
      }
      if (mod && e.code === 'KeyI') {
        e.preventDefault();
        this.importModelDialog();
        return;
      }
      if (mod && e.code === 'KeyD' && !typing) {
        e.preventDefault();
        this.duplicateSelection();
        return;
      }
      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) this.redoAction();
        else this.undoAction();
        return;
      }
      if (mod && e.code === 'KeyY') {
        e.preventDefault();
        this.redoAction();
        return;
      }
      if (mod && e.code === 'KeyP') {
        e.preventDefault();
        this.togglePlay();
        return;
      }
      if (typing) return;
      if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.selection !== null) {
          e.preventDefault();
          this.deleteSelection();
        }
        return;
      }
      if (e.code === 'F1') {
        e.preventDefault();
        this.showShortcuts();
        return;
      }
      if (e.code === 'Escape') {
        this.select(null);
        return;
      }
      if (e.code === 'KeyF') {
        this.focusSelection();
        return;
      }
      if (e.code === 'KeyG') {
        this.toggleGrid();
        return;
      }
      if (e.code === 'F2') {
        this.renameSelected();
        return;
      }
      if (e.code === 'Digit1') this.setGizmoMode('translate');
      else if (e.code === 'Digit2') this.setGizmoMode('rotate');
      else if (e.code === 'Digit3') this.setGizmoMode('scale');
    });
  }

  undoAction(): void {
    if (this.undo.undo()) {
      this.engine.audio.play('click', { volume: 0.06 });
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
      toast(`Undo: ${this.undo.redoLabel}`, 'info', 1400);
      this.touch();
    }
  }

  redoAction(): void {
    if (this.undo.redo()) {
      this.engine.audio.play('click', { volume: 0.06 });
      this.requestHierarchyRefresh();
      this.requestInspectorRefresh();
      toast(`Redo: ${this.undo.undoLabel}`, 'info', 1400);
      this.touch();
    }
  }

  pushCommand(command: Command): void {
    this.undo.push(command);
    this.touch();
    this.updateStatus();
  }

  // ------------------------------------------------------------ entity ops

  private cameraFocus(): Vec3 {
    const cam = this.engine.editorCamera;
    return cam.position.clone().addScaled(cam.camera.forward(), 10).set(cam.position.x + cam.camera.forward().x * 10, 0, cam.position.z + cam.camera.forward().z * 10);
  }

  /** Runs `spawn`, selects the result and registers a fully reversible create command. */
  private pushCreated(label: string, spawn: () => Entity): Entity {
    let current = spawn();
    this.select(current);
    this.pushCommand({
      label,
      undo: () => {
        this.engine.world.destroyEntity(current);
        this.select(null);
      },
      redo: () => {
        current = spawn();
        this.select(current);
      },
    });
    return current;
  }

  createEntity(name = 'Entity', parent: Entity | null = null): Entity {
    return this.pushCreated(`Create ${name}`, () => {
      const entity = this.engine.world.createEntityUnique(name, parent);
      const transform = this.engine.world.getTransform(entity)!;
      const focus = this.cameraFocus();
      transform.position.set(focus.x, 0, focus.z);
      transform.markDirty();
      return entity;
    });
  }

  private spawnPrimitiveEntity(name: string, mesh: string, parent: Entity | null, position?: Vec3): Entity {
    const world = this.engine.world;
    const entity = world.createEntityUnique(name, parent);
    const transform = world.getTransform(entity)!;
    if (position) transform.position.copy(position);
    else {
      const focus = this.cameraFocus();
      transform.position.set(focus.x, mesh === 'primitive:plane' ? 0 : 0.6, focus.z);
    }
    transform.markDirty();
    world.addComponent(entity, MeshRenderer, {
      mesh,
      material: mesh === 'primitive:plane' ? 'deck' : 'metal',
      castShadow: true,
      receiveShadow: true,
      visible: true,
    });
    return entity;
  }

  createPrimitive(mesh: string, parent: Entity | null = null): Entity {
    const labels: Record<string, string> = {
      'primitive:cube': 'Cube',
      'primitive:sphere': 'Sphere',
      'primitive:plane': 'Plane',
      'primitive:cylinder': 'Cylinder',
      'primitive:cone': 'Cone',
      'primitive:capsule': 'Capsule',
      'primitive:torus': 'Torus',
      'primitive:quad': 'Quad',
    };
    return this.pushCreated(`Create ${labels[mesh] ?? 'Mesh'}`, () =>
      this.spawnPrimitiveEntity(labels[mesh] ?? 'Mesh', mesh, parent),
    );
  }

  createPhysicsCube(parent: Entity | null = null): Entity {
    return this.pushCreated('Create Physics Cube', () => {
      const entity = this.spawnPrimitiveEntity('Physics Cube', 'primitive:cube', parent);
      const world = this.engine.world;
      const transform = world.getTransform(entity)!;
      transform.position.y = 4;
      transform.markDirty();
      world.addComponent(entity, RigidBody, { type: 'dynamic', mass: 1.4, friction: 0.55, restitution: 0.2 });
      world.addComponent(entity, BoxCollider, { size: new Vec3(1, 1, 1) });
      return entity;
    });
  }

  createCamera(parent: Entity | null = null): Entity {
    const world = this.engine.world;
    return this.pushCreated('Create Camera', () => {
      const entity = world.createEntityUnique('Camera', parent);
      const transform = world.getTransform(entity)!;
      transform.position.copy(this.engine.editorCamera.position);
      transform.rotation.copy(Quat.fromEuler(this.engine.editorCamera.pitch, this.engine.editorCamera.yaw, 0));
      transform.markDirty();
      world.addComponent(entity, CameraComponent, { fov: 55, near: 0.1, far: 1500, primary: true });
      return entity;
    });
  }

  createLight(kind: 'point' | 'spot' = 'point', parent: Entity | null = null): Entity {
    const world = this.engine.world;
    return this.pushCreated(`Create ${kind === 'point' ? 'Point' : 'Spot'} Light`, () => {
      const entity = world.createEntityUnique(kind === 'point' ? 'Point Light' : 'Spot Light', parent);
      const transform = world.getTransform(entity)!;
      const focus = this.cameraFocus();
      transform.position.set(focus.x, kind === 'point' ? 3.5 : 4.5, focus.z);
      if (kind === 'spot') transform.rotation.copy(Quat.fromEulerDegrees(-90, 0, 0));
      transform.markDirty();
      if (kind === 'point') {
        world.addComponent(entity, PointLight, { color: Color.fromSrgbHex('#ffd2a1'), intensity: 26, range: 14, enabled: true });
      } else {
        world.addComponent(entity, SpotLight, {
          color: Color.fromSrgbHex('#ffe0b0'),
          intensity: 75,
          range: 28,
          innerAngle: 16,
          outerAngle: 30,
          enabled: true,
        });
      }
      return entity;
    });
  }

  deleteSelection(): void {
    const entity = this.selection;
    if (entity === null) return;
    const world = this.engine.world;
    const parent = world.getParent(entity);
    const bundle = this.serializeSubtree(entity);
    const name = world.getName(entity);
    let current: Entity | null = entity;
    world.destroyEntity(entity);
    this.select(null);
    this.pushCommand({
      label: `Delete ${name}`,
      undo: () => {
        current = this.insertSubtree(bundle, parent);
        if (current !== null) this.select(current);
      },
      redo: () => {
        if (current !== null && world.isAlive(current)) world.destroyEntity(current);
        current = null;
        this.select(null);
      },
    });
  }

  duplicateSelection(): void {
    const entity = this.selection;
    if (entity === null) return;
    const world = this.engine.world;
    const makeCopy = (): Entity | null => {
      const copy = world.cloneEntity(entity, world.getParent(entity));
      const t = copy !== null ? world.getTransform(copy) : undefined;
      if (copy !== null && t) {
        t.position.x += 1;
        t.position.z += 1;
        t.markDirty();
      }
      return copy;
    };
    let copy = makeCopy();
    if (copy === null) return;
    this.select(copy);
    this.pushCommand({
      label: `Duplicate ${world.getName(entity)}`,
      undo: () => {
        if (copy !== null) world.destroyEntity(copy);
        this.select(null);
      },
      redo: () => {
        copy = makeCopy();
        if (copy !== null) this.select(copy);
      },
    });
  }

  renameEntity(entity: Entity, name: string): void {
    const before = this.engine.world.getName(entity);
    if (before === name) return;
    this.engine.world.rename(entity, name);
    this.pushCommand({
      label: 'Rename Entity',
      undo: () => {
        this.engine.world.rename(entity, before);
        this.requestHierarchyRefresh();
      },
      redo: () => {
        this.engine.world.rename(entity, name);
        this.requestHierarchyRefresh();
      },
    });
  }

  renameSelected(): void {
    if (this.selection === null) return;
    const current = this.engine.world.getName(this.selection);
    let value = current;
    const field = textField({
      value: current,
      onChange: (v) => (value = v),
    });
    const dlg = modal({
      title: 'Rename Entity',
      width: 380,
      content: h('div', { class: 'dialog-form' }, field.root),
      actions: [
        h('button', { class: 'btn btn-ghost', text: 'Cancel', on: { click: () => dlg.close() } }),
        h('button', {
          class: 'btn btn-primary',
          text: 'Rename',
          on: {
            click: () => {
              if (value.trim()) this.renameEntity(this.selection!, value.trim());
              dlg.close();
            },
          },
        }),
      ],
    });
    setTimeout(() => {
      const input = field.root.querySelector<HTMLInputElement>('input');
      input?.focus();
      input?.select();
    }, 30);
  }

  setEntityActive(entity: Entity, active: boolean): void {
    this.engine.world.setActive(entity, active);
    this.pushCommand({
      label: active ? 'Show Entity' : 'Hide Entity',
      undo: () => this.engine.world.setActive(entity, !active),
      redo: () => this.engine.world.setActive(entity, active),
    });
  }

  reparent(entity: Entity, parent: Entity | null): void {
    const world = this.engine.world;
    const before = { parent: world.getParent(entity) };
    const t = world.getTransform(entity);
    if (!t) return;
    const beforeLocal = { position: t.position.clone(), rotation: t.rotation.clone(), scale: t.scale.clone() };
    if (!world.setParent(entity, parent, true)) return;
    const afterLocal = { position: t.position.clone(), rotation: t.rotation.clone(), scale: t.scale.clone() };
    this.pushCommand({
      label: 'Reparent Entity',
      undo: () => {
        world.setParent(entity, before.parent, false);
        t.position.copy(beforeLocal.position);
        t.rotation.copy(beforeLocal.rotation);
        t.scale.copy(beforeLocal.scale);
        t.markDirty();
        this.requestHierarchyRefresh();
      },
      redo: () => {
        world.setParent(entity, parent, false);
        t.position.copy(afterLocal.position);
        t.rotation.copy(afterLocal.rotation);
        t.scale.copy(afterLocal.scale);
        t.markDirty();
        this.requestHierarchyRefresh();
      },
    });
  }

  resetTransform(entity: Entity): void {
    const t = this.engine.world.getTransform(entity);
    if (!t) return;
    const before = { position: t.position.clone(), rotation: t.rotation.clone(), scale: t.scale.clone() };
    t.position.set(0, 0, 0);
    t.rotation.set(0, 0, 0, 1);
    t.scale.set(1, 1, 1);
    t.markDirty();
    this.pushCommand({
      label: 'Reset Transform',
      undo: () => {
        t.position.copy(before.position);
        t.rotation.copy(before.rotation);
        t.scale.copy(before.scale);
        t.markDirty();
        this.refreshInspectorValues();
      },
      redo: () => {
        t.position.set(0, 0, 0);
        t.rotation.set(0, 0, 0, 1);
        t.scale.set(1, 1, 1);
        t.markDirty();
        this.refreshInspectorValues();
      },
    });
    this.refreshInspectorValues();
  }

  // ----------------------------------------------------- hierarchy snippets

  private serializeSubtree(entity: Entity): SceneData {
    const world = this.engine.world;
    const data = serializeScene(world);
    const keep = new Set<number>();
    const walk = (e: Entity) => {
      keep.add(e);
      for (const child of world.getChildren(e)) walk(child);
    };
    walk(entity);
    return { ...data, entities: data.entities.filter((e) => keep.has(e.id)) };
  }

  private insertSubtree(data: SceneData, parent: Entity | null): Entity | null {
    const world = this.engine.world;
    const idMap = new Map<number, Entity>();
    const ordered = [...data.entities];
    for (const entry of ordered) {
      const entity = world.createEntity(entry.name);
      idMap.set(entry.id, entity);
      const t = world.getTransform(entity);
      if (t) {
        t.position.set(entry.transform.position[0], entry.transform.position[1], entry.transform.position[2]);
        t.rotation.set(entry.transform.rotation[0], entry.transform.rotation[1], entry.transform.rotation[2], entry.transform.rotation[3]);
        t.scale.set(entry.transform.scale[0], entry.transform.scale[1], entry.transform.scale[2]);
        t.markDirty();
      }
      world.setActive(entity, entry.active);
    }
    for (const entry of ordered) {
      const entity = idMap.get(entry.id)!;
      if (entry.parent !== null && idMap.has(entry.parent)) world.setParent(entity, idMap.get(entry.parent)!, false);
      else if (parent !== null) world.setParent(entity, parent, false);
      for (const comp of entry.components) {
        const cls = getComponentClass(comp.type);
        if (!cls) continue;
        const source = (comp.properties ?? comp) as Record<string, unknown>;
        const values: Record<string, unknown> = {};
        for (const key of Object.keys(cls.schema)) {
          if (!(key in source)) continue;
          values[key] = propFromJson(cls.schema[key], source[key]);
        }
        const inst = world.addComponent(entity, cls, values);
        if (inst && comp.props) (inst as any).props = clonePropValue(comp.props);
      }
    }
    const rootEntry = ordered.find((e) => e.parent === null) ?? ordered[0];
    const restored = rootEntry ? idMap.get(rootEntry.id) ?? null : null;
    this.requestHierarchyRefresh();
    this.requestInspectorRefresh();
    return restored;
  }

  // -------------------------------------------------------- component ops

  addComponent(entity: Entity, typeName: string): void {
    const cls = getComponentClass(typeName);
    if (!cls) return;
    const instance = this.engine.world.addComponent(entity, cls);
    if (!instance) return;
    this.pushCommand({
      label: `Add ${typeName}`,
      undo: () => this.engine.world.removeComponent(entity, typeName),
      redo: () => this.engine.world.addComponent(entity, cls),
    });
    this.requestInspectorRefresh();
    this.engine.audio.play('click', { volume: 0.05 });
  }

  removeComponent(entity: Entity, typeName: string): void {
    const world = this.engine.world;
    const instance = world.getRaw(entity, typeName);
    if (!instance) return;
    const snapshot = JSON.parse(JSON.stringify(instance));
    world.removeComponent(entity, typeName);
    this.pushCommand({
      label: `Remove ${typeName}`,
      undo: () => {
        const cls = getComponentClass(typeName);
        if (!cls) return;
        const values: Record<string, any> = {};
        for (const key of Object.keys(cls.schema)) {
          const def = cls.schema[key];
          const json = snapshot[key];
          if (json === undefined || json === null) continue;
          if (def.type === 'vec3' || def.type === 'euler') values[key] = new Vec3(json[0], json[1], json[2]);
          else if (def.type === 'color') values[key] = new Color(json[0], json[1], json[2], json[3] ?? 1);
          else if (def.type === 'quat') values[key] = new Quat(json[0], json[1], json[2], json[3]);
          else values[key] = json;
        }
        world.addComponent(entity, cls, values);
        this.requestInspectorRefresh();
      },
      redo: () => world.removeComponent(entity, typeName),
    });
    this.requestInspectorRefresh();
  }

  commitComponentChange(entity: Entity, typeName: string): void {
    void entity;
    void typeName;
    this.touch();
    this.requestInspectorRefresh();
  }

  private setPropValue(entity: Entity, typeName: string, key: string, value: any): void {
    const instance = this.engine.world.getRaw(entity, typeName);
    if (!instance) return;
    const current = instance[key];
    if (current && typeof current.copy === 'function' && value && typeof value === 'object') {
      current.copy(value);
    } else {
      instance[key] = value;
    }
    this.forceRedraw();
  }

  commitProp(entity: Entity, typeName: string, key: string, before: unknown): void {
    const instance = this.engine.world.getRaw(entity, typeName);
    if (!instance) return;
    const after = clonePropValue(instance[key]);
    const beforeCopy = clonePropValue(before);
    this.pushCommand({
      label: `Edit ${typeName}.${key}`,
      undo: () => {
        this.setPropValue(entity, typeName, key, beforeCopy);
        this.refreshInspectorValues();
      },
      redo: () => {
        this.setPropValue(entity, typeName, key, after);
        this.refreshInspectorValues();
      },
    });
    this.touch();
  }

  commitScriptProp(entity: Entity, key: string, before: unknown): void {
    const instance = this.engine.world.getRaw(entity, 'ScriptComponent');
    if (!instance) return;
    instance.props = instance.props ?? {};
    const after = clonePropValue(instance.props[key]);
    const beforeCopy = clonePropValue(before);
    this.pushCommand({
      label: `Edit script.${key}`,
      undo: () => {
        instance.props[key] = beforeCopy;
        this.refreshInspectorValues();
      },
      redo: () => {
        instance.props[key] = after;
        this.refreshInspectorValues();
      },
    });
    this.touch();
  }

  commitTransformComponent(entity: Entity, kind: 'position' | 'rotation' | 'scale'): void {
    void entity;
    void kind;
    this.touch();
  }

  commitTransformDrag(entity: Entity, before: { position: Vec3; rotation: Quat; scale: Vec3 }): void {
    const t = this.engine.world.getTransform(entity);
    if (!t) return;
    const after = { position: t.position.clone(), rotation: t.rotation.clone(), scale: t.scale.clone() };
    if (before.position.equals(after.position) && before.rotation.equals(after.rotation) && before.scale.equals(after.scale)) {
      return;
    }
    this.pushCommand({
      label: 'Move / Rotate / Scale',
      undo: () => {
        t.position.copy(before.position);
        t.rotation.copy(before.rotation);
        t.scale.copy(before.scale);
        t.markDirty();
        this.refreshInspectorValues();
      },
      redo: () => {
        t.position.copy(after.position);
        t.rotation.copy(after.rotation);
        t.scale.copy(after.scale);
        t.markDirty();
        this.refreshInspectorValues();
      },
    });
  }

  // ------------------------------------------------------------- materials

  getSelectedMaterial(): Material | null {
    if (!this.selectedMaterial) return null;
    return this.engine.renderer.materials.get(this.selectedMaterial);
  }

  getTextureOptions(): { value: string; label: string }[] {
    return this.engine.renderer.textures.list().map((t) => ({ value: t.id, label: t.label }));
  }

  getAssetOptions(kind: string): { value: string; label: string }[] {
    if (kind === 'mesh') return this.engine.renderer.meshes.ids().map((id) => ({ value: id, label: id.replace('primitive:', '') }));
    if (kind === 'material') return this.engine.renderer.materials.list().map((m) => ({ value: m.id, label: m.name }));
    if (kind === 'script') return this.engine.scriptLibrary.list().map((s) => ({ value: s.id, label: s.name }));
    if (kind === 'texture') return this.getTextureOptions();
    return [];
  }

  createMaterial(): void {
    let index = 1;
    while (this.engine.renderer.materials.has(`material-${index}`)) index++;
    const material = new Material(`material-${index}`, `Material ${index}`);
    material.albedo = Color.fromSrgbHex('#b8c0cc');
    material.roughness = 0.5;
    this.engine.renderer.materials.add(material);
    this.selectMaterial(material.id);
    this.dock.refresh();
    this.touch();
    toast(`Created ${material.name}`, 'success');
  }

  duplicateMaterial(id: string): void {
    const source = this.engine.renderer.materials.get(id);
    let index = 1;
    while (this.engine.renderer.materials.has(`${id}-${index}`)) index++;
    const copy = source.clone();
    copy.id = `${id}-${index}`;
    copy.name = `${source.name} ${index}`;
    this.engine.renderer.materials.add(copy);
    this.selectMaterial(copy.id);
    this.dock.refresh();
    this.touch();
  }

  async deleteMaterial(id: string): Promise<void> {
    if (id === 'default') {
      toast('The default material cannot be deleted', 'warn');
      return;
    }
    const material = this.engine.renderer.materials.get(id);
    const ok = await confirmDialog('Delete Material', `Delete “${material.name}”? Entities using it fall back to the default material.`, 'Delete');
    if (!ok) return;
    this.engine.renderer.materials.remove(id);
    if (this.selectedMaterial === id) this.selectedMaterial = null;
    this.dock.refresh();
    this.requestInspectorRefresh();
    this.touch();
  }

  assignMaterial(materialId: string): void {
    const entity = this.selection;
    if (entity === null) {
      toast('Select an entity first', 'warn');
      return;
    }
    const world = this.engine.world;
    if (!world.hasType(entity, 'MeshRenderer')) {
      toast('Selected entity has no Mesh Renderer', 'warn');
      return;
    }
    const renderer = world.getRaw(entity, 'MeshRenderer');
    const before = renderer.material;
    renderer.material = materialId;
    this.pushCommand({
      label: 'Assign Material',
      undo: () => {
        renderer.material = before;
      },
      redo: () => {
        renderer.material = materialId;
      },
    });
    this.refreshInspectorValues();
    toast(`Assigned ${this.engine.renderer.materials.get(materialId)?.name ?? materialId}`, 'success', 1600);
  }

  selectPrimitive(id: string): void {
    void id;
  }

  // --------------------------------------------------------------- scripts

  getScriptDefaults(scriptId: string): Record<string, { type: string; default: unknown }> | undefined {
    const defaults = this.engine.scripts.getDefaults(scriptId);
    if (!defaults) return undefined;
    return wrapScriptDefaults(defaults);
  }

  cycleScript(current: string): string {
    const list = this.engine.scriptLibrary.list();
    if (list.length === 0) return current;
    const index = list.findIndex((s) => s.id === current);
    return list[(index + 1) % list.length].id;
  }

  attachScript(scriptId: string): void {
    const entity = this.selection;
    if (entity === null) {
      toast('Select an entity to attach a script', 'warn');
      return;
    }
    const world = this.engine.world;
    if (world.hasType(entity, 'ScriptComponent')) {
      const comp = world.getRaw(entity, 'ScriptComponent');
      comp.script = scriptId;
      comp.props = {};
    } else {
      world.addComponent(entity, ScriptComponent, { script: scriptId, enabled: true });
    }
    this.requestInspectorRefresh();
    this.touch();
    toast(`Attached ${this.engine.scriptLibrary.get(scriptId)?.name ?? scriptId}`, 'success', 1600);
  }

  openScriptPicker(): void {
    const items = this.engine.scriptLibrary.list().map((script) => ({
      label: script.name,
      icon: 'script',
      onClick: () => this.attachScript(script.id),
    }));
    if (items.length === 0) {
      toast('No scripts available', 'warn');
      return;
    }
    const rect = document.querySelector('.inspector-panel')?.getBoundingClientRect();
    contextMenu(items, rect?.left ?? 300, rect?.top ?? 120);
  }

  openScriptEditor(scriptId: string): void {
    const asset = this.engine.scriptLibrary.get(scriptId);
    if (!asset) {
      toast('Script not found', 'error');
      return;
    }
    let value = asset.source;
    const status = h('div', { class: 'script-status', text: 'Plain JavaScript · compiled at runtime' });
    const area = h('textarea', { class: 'code-editor', spellcheck: false, rows: 22 }) as HTMLTextAreaElement;
    area.value = asset.source;
    area.addEventListener('input', () => (value = area.value));
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = area.selectionStart;
        area.value = `${area.value.slice(0, start)}  ${area.value.slice(area.selectionEnd)}`;
        area.selectionStart = area.selectionEnd = start + 2;
        value = area.value;
      }
      e.stopPropagation();
    });

    const content = h(
      'div',
      { class: 'script-editor' },
      h('div', { class: 'script-editor-head' },
        h('span', { class: 'script-id', text: asset.id }),
        h('span', { class: 'script-docs', text: 'defaults={} · onStart(ctx) · onUpdate(dt, ctx) · onFixedUpdate · onDestroy' }),
      ),
      area,
      status,
    );

    const dlg = modal({
      title: `Script — ${asset.name}`,
      subtitle: 'ctx exposes entity, world, transform, props, input, time, audio, physics, find(), spawn(), destroy()',
      content,
      width: 860,
      actions: [
        h('button', { class: 'btn btn-ghost', text: 'Cancel', on: { click: () => dlg.close() } }),
        h('button', {
          class: 'btn btn-ghost',
          text: 'Save',
          on: {
            click: () => {
              asset.source = value;
              this.engine.scripts.reload(asset.id);
              this.dock.refresh();
              this.touch();
              status.textContent = 'Saved. Running instances reloaded.';
              status.className = 'script-status ok';
              toast('Script saved and reloaded', 'success', 1800);
            },
          },
        }),
        h('button', {
          class: 'btn btn-primary',
          text: 'Save & Close',
          on: {
            click: () => {
              asset.source = value;
              this.engine.scripts.reload(asset.id);
              this.dock.refresh();
              this.touch();
              dlg.close();
              toast(`${asset.name} saved`, 'success', 1600);
            },
          },
        }),
      ],
    });
  }

  createScript(): void {
    let index = 1;
    while (this.engine.scriptLibrary.has(`script:custom-${index}`)) index++;
    const id = `script:custom-${index}`;
    const source = `// ${id}
const defaults = {
  speed: 1.0,
};

function onStart(ctx) {
  ctx.log.info('Hello from ' + ctx.entity, 'script');
}

function onUpdate(dt, ctx) {
  ctx.transform.rotation.multiply(
    Ast.Quat.fromAxisAngle(new Ast.Vec3(0, 1, 0), ctx.speed * dt)
  );
  ctx.transform.markDirty();
}
`;
    this.engine.scriptLibrary.add({ id, name: `Custom Script ${index}`, source, description: '' });
    this.dock.refresh();
    this.touch();
    this.openScriptEditor(id);
  }

  deleteScript(id: string): void {
    this.engine.scriptLibrary.remove(id);
    this.dock.refresh();
    this.touch();
    toast('Script deleted', 'info');
  }

  // ------------------------------------------------------------------- view

  setGizmoMode(mode: GizmoMode): void {
    this.gizmoMode = mode;
    this.engine.renderer.gizmo.mode = mode;
    this.viewport.syncToolbar();
    this.forceRedraw();
  }

  toggleGrid(): void {
    this.showGrid = !this.showGrid;
    this.viewport.syncToolbar();
    this.forceRedraw();
    toast(`Grid ${this.showGrid ? 'on' : 'off'}`, 'info', 1200);
  }

  focusSelection(): void {
    this.viewport.focusSelection();
  }

  resetCamera(): void {
    const cam = this.engine.editorCamera;
    cam.position.set(13.5, 8.4, 15.5);
    cam.lookAt(new Vec3(0.2, 2.6, 0));
    cam.speed = 9;
    this.forceRedraw();
    toast('Camera reset', 'info', 1200);
  }

  showEnvironment(): void {
    this.selection = null;
    this.selectedMaterial = null;
    this.inspector.scrollToEnvironment();
    this.requestInspectorRefresh();
    this.updateStatus();
  }

  // ------------------------------------------------------------------ modals

  showShortcuts(): void {
    const rows: Array<[string, string]> = [
      ['Orbit camera', 'Alt + LMB / MMB'],
      ['Look around', 'RMB (pointer lock)'],
      ['Fly', 'W A S D · Q E · Shift'],
      ['Dolly / zoom', 'Mouse wheel'],
      ['Focus selection', 'F'],
      ['Select / deselect', 'LMB / Esc'],
      ['Translate / rotate / scale', '1 / 2 / 3'],
      ['Snap while dragging', 'Hold Ctrl'],
      ['Undo / redo', 'Ctrl+Z / Ctrl+Y'],
      ['Duplicate', 'Ctrl+D'],
      ['Delete', 'Del'],
      ['Save / new / open', 'Ctrl+S / Ctrl+N / Ctrl+O'],
      ['Play / pause', 'Ctrl+P'],
      ['Toggle grid', 'G'],
      ['Rename', 'F2'],
      ['Help', 'F1'],
    ];
    const content = h('div', { class: 'shortcut-grid' }, ...rows.map(([action, keys]) => h('div', { class: 'shortcut-row' }, h('span', { text: action }), h('kbd', null, keys))));
    modal({ title: 'Keyboard Shortcuts', content, width: 560 });
  }

  showScriptingDocs(): void {
    const content = h('div', { class: 'docs-body' });
    content.innerHTML = `
      <p>A script is plain JavaScript, compiled at runtime and attached to an entity.
      Declare <code>defaults</code> to expose inspector properties, then export any of the lifecycle functions.</p>
      <pre class="docs-code">const defaults = { speed: 2.0, color: '#ff9d3c' };

function onStart(ctx) {
  ctx.log.info('spawned', 'script');
}

function onUpdate(dt, ctx) {
  ctx.transform.rotation.multiply(
    Ast.Quat.fromAxisAngle(new Ast.Vec3(0, 1, 0), ctx.speed * dt)
  );
  ctx.transform.markDirty();
}</pre>
      <h3>Context</h3>
      <ul>
        <li><code>ctx.entity</code>, <code>ctx.world</code>, <code>ctx.transform</code></li>
        <li><code>ctx.input</code> — <code>action('forward')</code>, <code>axis('left','right')</code>, <code>isKeyPressed('Space')</code></li>
        <li><code>ctx.time</code> — <code>deltaTime</code>, <code>elapsed</code>, <code>fps</code>, <code>fixedDeltaTime</code></li>
        <li><code>ctx.physics</code> — <code>raycast(origin, dir)</code>, <code>applyImpulse(entity, impulse)</code></li>
        <li><code>ctx.audio</code> — <code>play('thud', { position, volume })</code></li>
        <li><code>ctx.find(name)</code>, <code>ctx.spawn(name, opts)</code>, <code>ctx.destroy(entity)</code></li>
        <li><code>ctx.props</code> or the property directly on <code>ctx</code> (e.g. <code>ctx.speed</code>)</li>
      </ul>
      <h3>Globals</h3>
      <p><code>Ast</code> exposes <code>Vec3</code>, <code>Quat</code>, <code>Color</code>, <code>clamp</code>, <code>lerp</code> and <code>random</code>.</p>
    `;
    modal({ title: 'Scripting API', content, width: 720 });
  }

  showAbout(): void {
    const caps = this.engine.renderer.device.caps;
    const content = h(
      'div',
      { class: 'about-body' },
      h('img', { class: 'about-logo', src: './branding/astraforge-emblem.png', alt: 'AstraForge Engine' }),
      h('h2', { text: 'AstraForge Engine' }),
      h('p', { class: 'muted', text: 'Realtime 3D engine and editor built from scratch in TypeScript + WebGL2.' }),
      h('div', { class: 'about-grid' },
        h('span', { text: 'Version' }), h('strong', { text: ENGINE_VERSION }),
        h('span', { text: 'Runtime' }), h('strong', { text: this.desktop ? 'Desktop (Electron)' : 'Browser' }),
        h('span', { text: 'Renderer' }), h('strong', { text: caps.renderer }),
        h('span', { text: 'Vendor' }), h('strong', { text: caps.vendor }),
        h('span', { text: 'GLSL' }), h('strong', { text: caps.shaderVersion }),
        h('span', { text: 'Max texture' }), h('strong', { text: `${caps.maxTextureSize}px` }),
        h('span', { text: 'HDR targets' }), h('strong', { text: caps.floatRenderTargets ? 'RGBA16F' : 'LDR fallback' }),
        h('span', { text: 'Packages' }), h('strong', { text: 'math · core · renderer · physics · input · audio · animation · scripting · runtime · editor' }),
      ),
    );
    modal({ title: 'About', content, width: 560 });
  }

  // ------------------------------------------------------------------- frame

  dispose(): void {
    this.disposed = true;
    this.disposeDesktopMenu?.();
    this.disposeDesktopMenu = null;
    this.engine.dispose();
  }
}

function isTextModel(name: string): boolean {
  return name.toLowerCase().endsWith('.gltf');
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

// Small helper kept local so the inspector contract stays narrow.
function wrapScriptDefaults(defaults: Record<string, unknown>): Record<string, { type: string; default: unknown }> {
  const out: Record<string, { type: string; default: unknown }> = {};
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'number') out[key] = { type: 'number', default: value };
    else if (typeof value === 'boolean') out[key] = { type: 'boolean', default: value };
    else if (typeof value === 'string') out[key] = { type: value.startsWith('#') ? 'color' : 'string', default: value };
    else if (Array.isArray(value) && value.length === 3) out[key] = { type: 'vec3', default: value };
  }
  return out;
}
