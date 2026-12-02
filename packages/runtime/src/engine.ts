import {
  log,
  serializeScene,
  deserializeScene,
  updateWorldTransforms,
  Profiler,
  Time,
  World,
  type Entity,
  type SceneData,
  Transform,
} from '@astra/core';
import {
  Camera,
  CameraComponent,
  FreeCamera,
  MaterialLibrary,
  MeshRenderer,
  PointLight,
  Renderer,
  type MeshData,
  type RenderOptions,
} from '@astra/renderer';
import { PhysicsWorld, RigidBody, BoxCollider } from '@astra/physics';
import { InputSystem } from '@astra/input';
import { AudioSystem, AudioSource } from '@astra/audio';
import { AnimationSystem, AnimationPlayer, type AnimationClipJson } from '@astra/animation';
import { ScriptComponent, ScriptHost, ScriptLibrary } from '@astra/scripting';
import {
  deserializeMeshData,
  serializeMeshData,
  type SerializedMeshData,
} from './mesh-bundle';

export type EngineMode = 'edit' | 'play' | 'paused';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  dpr?: number;
  materials?: MaterialLibrary;
  autoStart?: boolean;
}

export interface SpawnOptions {
  mesh?: string;
  material?: string;
  position?: [number, number, number] | { x: number; y: number; z: number };
  rotation?: [number, number, number];
  scale?: [number, number, number];
  parent?: Entity | null;
  physics?: 'none' | 'dynamic' | 'static';
  castShadow?: boolean;
}

/**
 * The runtime that stitches every subsystem into a game loop:
 * fixed-step physics, script lifecycle, animation, audio and rendering.
 */
export class Engine {
  readonly world = new World();
  readonly time = new Time();
  readonly profiler = new Profiler();
  readonly physics = new PhysicsWorld();
  readonly input = new InputSystem();
  readonly audio = new AudioSystem();
  readonly animation = new AnimationSystem();
  /** Imported geometry owned by this engine instance, keyed by asset id. */
  private readonly importedMeshes = new Map<string, MeshData>();
  readonly scriptLibrary = new ScriptLibrary();
  readonly scripts: ScriptHost;
  readonly editorCamera = new FreeCamera();
  readonly renderer: Renderer;

  mode: EngineMode = 'edit';
  renderOptions: RenderOptions = { showGrid: true, gridOpacity: 0.5, selection: null, gizmo: null };
  onFrame?: (dt: number) => void;
  onModeChanged?: (mode: EngineMode) => void;
  onSceneRestored?: () => void;

  private raf = 0;
  private last = 0;
  private running = false;
  private snapshot: SceneData | null = null;
  private sceneCamera = new Camera();
  private tmpAspect = 1;

  constructor(opts: EngineOptions) {
    this.renderer = new Renderer(opts.canvas, { dpr: opts.dpr, materials: opts.materials });
    this.scripts = new ScriptHost(
      this.world,
      {
        input: this.input,
        time: this.time,
        audio: this.audio,
        physics: this.physics,
        engine: this,
        spawn: (name, options) => this.spawn(name, options as SpawnOptions),
        destroy: (entity) => this.destroy(entity),
      },
      this.scriptLibrary,
    );
    this.input.attach();
    this.renderer.resize(opts.canvas.clientWidth || 1280, opts.canvas.clientHeight || 720);
    if (opts.autoStart !== false) this.start();
  }

  // ------------------------------------------------------------------- loop

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    log.info('Engine loop started', 'runtime');
  }

  stopLoop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private loop = (now: number): void => {
    if (!this.running) return;
    const rawDt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    try {
      this.tick(rawDt);
    } catch (err) {
      log.error(`Frame error: ${err instanceof Error ? err.message : String(err)}`, 'runtime', err instanceof Error ? err.stack : undefined);
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  tick(rawDt: number): void {
    this.profiler.beginFrame();
    this.profiler.begin('Simulation');
    this.input.beginFrame();

    const fixedSteps = this.time.tick(rawDt);

    if (this.mode === 'play') {
      this.profiler.begin('Physics');
      for (let i = 0; i < fixedSteps; i++) {
        this.physics.step(this.world, this.time.fixedDeltaTime);
        this.scripts.fixedUpdate(this.time.fixedDeltaTime);
      }
      this.profiler.end('Physics');

      this.profiler.begin('Scripts');
      this.animation.update(this.world, this.time.deltaTime);
      this.scripts.update(this.time.deltaTime);
      this.profiler.end('Scripts');
    }

    this.profiler.begin('Transforms');
    updateWorldTransforms(this.world);
    this.profiler.end('Transforms');
    this.profiler.end('Simulation');

    // camera selection: the scene camera wins during play, the editor camera otherwise
    const camera = this.mode === 'edit' || this.mode === 'paused'
      ? this.editorCamera.sync(this.currentAspect())
      : this.renderer.getSceneCamera(this.world, this.sceneCamera);

    this.profiler.begin('Render');
    this.renderer.render(this.world, camera, this.renderOptions);
    this.profiler.end('Render');

    const forward = camera.forward();
    const up = camera.up();
    this.audio.updateListener(camera.position, forward, up);

    this.profiler.endFrame(this.time.fps);
    this.onFrame?.(rawDt);
    this.input.endFrame();
  }

  /** Render a single frame without advancing simulation time (used while paused). */
  requestRedraw(): void {
    if (this.running) return;
    this.tick(0);
  }

  setMode(mode: EngineMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.onModeChanged?.(mode);
  }

  play(): void {
    if (this.mode !== 'edit') return;
    this.snapshot = serializeScene(this.world);
    this.physics.reset();
    this.time.reset();
    this.scripts.start();
    for (const entity of this.world.query(AudioSource)) {
      const src = this.world.get(entity, AudioSource)!;
      if (!src.playOnStart) continue;
      const t = this.world.getTransform(entity);
      this.audio.play(src.sound as any, {
        volume: src.volume,
        position: src.spatial ? t?.getWorldPosition() : undefined,
        bus: 'sfx',
      });
    }
    this.setMode('play');
    this.logToConsole('info', 'Play mode started');
  }

  pause(): void {
    if (this.mode !== 'play') return;
    this.setMode('paused');
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.setMode('play');
  }

  stop(): void {
    if (this.mode === 'edit') return;
    this.scripts.stop();
    this.physics.reset();
    this.animation.reset();
    if (this.snapshot) {
      deserializeScene(this.world, this.snapshot);
      this.snapshot = null;
      this.onSceneRestored?.();
    }
    this.time.reset();
    this.setMode('edit');
    this.logToConsole('info', 'Play mode stopped, scene restored');
  }

  /** Advance one fixed step while paused. */
  stepFrame(): void {
    if (this.mode !== 'paused') return;
    this.physics.step(this.world, this.time.fixedDeltaTime);
    this.scripts.fixedUpdate(this.time.fixedDeltaTime);
    this.animation.update(this.world, this.time.fixedDeltaTime);
    this.scripts.update(this.time.fixedDeltaTime);
    updateWorldTransforms(this.world);
    this.renderer.render(this.world, this.renderer.getSceneCamera(this.world, this.sceneCamera), this.renderOptions);
  }

  private currentAspect(): number {
    const w = this.renderer.viewportWidth;
    const h = this.renderer.viewportHeight;
    return w / Math.max(h, 1);
  }

  resize(width: number, height: number): void {
    this.renderer.resize(width, height);
    this.tmpAspect = width / Math.max(height, 1);
    this.editorCamera.sync(this.tmpAspect);
  }

  // ------------------------------------------------------------------ scene

  loadScene(data: SceneData | any): void {
    deserializeScene(this.world, data);
    this.physics.reset();
    this.animation.reset();
    if (Array.isArray((data as any)?.animations)) this.animation.loadJson((data as any).animations);
    this.renderer.materials.loadJson((data as any)?.materials);
    this.scriptLibrary.loadJson((data as any)?.scripts);
    this.scripts.stop();
    updateWorldTransforms(this.world);
  }

  getSceneData(): SceneData {
    return serializeScene(this.world);
  }

  /** Material/script/animation payload that makes a scene file self-contained. */
  getSceneBundle(): SceneData & {
    materials: unknown;
    scripts: unknown;
    animations: AnimationClipJson[];
    meshes: SerializedMeshData[];
  } {
    const data = serializeScene(this.world) as any;
    data.materials = this.renderer.materials.toJson();
    data.scripts = this.scriptLibrary.toJson();
    data.animations = this.animation.toJson();
    data.meshes = [...this.importedMeshes.entries()].map(([id, mesh]) => serializeMeshData(id, mesh));
    return data;
  }

  /**
   * Register geometry that is not a built-in primitive (an imported model) and
   * keep it inside the scene bundle so saving and reopening preserves it.
   */
  registerMesh(id: string, data: MeshData): void {
    this.importedMeshes.set(id, data);
    this.renderer.meshes.add(id, data);
  }

  hasImportedMesh(id: string): boolean {
    return this.importedMeshes.has(id);
  }

  importedMeshIds(): string[] {
    return [...this.importedMeshes.keys()];
  }

  private restoreBundleMeshes(meshes: SerializedMeshData[]): void {
    const keep = new Set(meshes.map((mesh) => mesh.id));
    for (const id of [...this.importedMeshes.keys()]) {
      if (keep.has(id)) continue;
      this.importedMeshes.delete(id);
      this.renderer.meshes.remove(id);
    }
    for (const json of meshes) {
      if (!json || typeof json.id !== 'string') continue;
      if (this.importedMeshes.has(json.id)) continue;
      try {
        this.registerMesh(json.id, deserializeMeshData(json));
      } catch (err) {
        log.warn(`Could not restore mesh "${json.id}": ${String(err)}`, 'runtime');
      }
    }
  }

  loadSceneBundle(data: any): void {
    if (Array.isArray(data?.meshes)) this.restoreBundleMeshes(data.meshes as SerializedMeshData[]);
    if (data?.materials) this.renderer.materials.loadJson(data.materials);
    if (data?.scripts) this.scriptLibrary.loadJson(data.scripts);
    if (data?.animations) this.animation.loadJson(data.animations);
    deserializeScene(this.world, data);
    this.physics.reset();
    this.animation.reset();
    updateWorldTransforms(this.world);
  }

  // --------------------------------------------------------------- gameplay

  spawn(name: string, options: SpawnOptions = {}): Entity {
    const parent = options.parent ?? null;
    const entity = this.world.createEntity(name, parent);
    const transform = this.world.getTransform(entity)!;
    const p = options.position ?? [0, 0, 0];
    if (Array.isArray(p)) transform.position.set(p[0], p[1], p[2]);
    else transform.position.set(p.x, p.y, p.z);
    if (options.rotation) transform.rotation.copy(QuatFromEuler(options.rotation));
    if (options.scale) transform.scale.set(options.scale[0], options.scale[1], options.scale[2]);
    transform.markDirty();

    this.world.addComponent(entity, MeshRenderer, {
      mesh: options.mesh ?? 'primitive:cube',
      material: options.material ?? 'default',
      castShadow: options.castShadow ?? true,
      receiveShadow: true,
      visible: true,
    });

    if (options.physics && options.physics !== 'none') {
      this.world.addComponent(entity, RigidBody, { type: options.physics });
      this.world.addComponent(entity, BoxCollider, {
        size: new Vec3(1, 1, 1),
      });
    }
    return entity;
  }

  destroy(entity: Entity): void {
    this.world.destroyEntity(entity);
  }

  /** Compile every script in the library and restart running instances. */
  reloadScripts(): void {
    this.scripts.reloadAll();
  }

  private logToConsole(level: 'info' | 'warn' | 'error', message: string): void {
    log[level](message, 'runtime');
  }

  dispose(): void {
    this.stopLoop();
    this.scripts.stop();
    this.input.detach();
    this.renderer.dispose();
    this.audio.dispose();
    void CameraComponent;
    void PointLight;
    void AnimationPlayer;
    void ScriptComponent;
    void Transform;
    void Profiler;
  }
}

import { Quat, Vec3 } from '@astra/math';

function QuatFromEuler(euler: [number, number, number]) {
  const q = new Quat();
  q.copy(Quat.fromEulerDegrees(euler[0], euler[1], euler[2]));
  return q;
}
