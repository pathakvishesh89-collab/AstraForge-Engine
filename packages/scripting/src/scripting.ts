import { Color, Quat, Vec3, clamp, lerp, makeRng } from '@astra/math';
import {
  defineComponent,
  log,
  type Entity,
  type Time,
  type Transform,
  type World,
} from '@astra/core';
import type { AudioSystem } from '@astra/audio';
import type { InputSystem } from '@astra/input';
import type { PhysicsWorld } from '@astra/physics';

export interface ScriptAsset {
  id: string;
  name: string;
  source: string;
  description?: string;
}

export class ScriptLibrary {
  private scripts = new Map<string, ScriptAsset>();

  add(asset: ScriptAsset): ScriptAsset {
    this.scripts.set(asset.id, asset);
    return asset;
  }

  get(id: string | undefined): ScriptAsset | undefined {
    return id ? this.scripts.get(id) : undefined;
  }

  has(id: string): boolean {
    return this.scripts.has(id);
  }

  list(): ScriptAsset[] {
    return [...this.scripts.values()];
  }

  remove(id: string): boolean {
    return this.scripts.delete(id);
  }

  toJson(): ScriptAsset[] {
    return this.list();
  }

  loadJson(list: ScriptAsset[] | undefined): void {
    if (!Array.isArray(list)) return;
    for (const s of list) {
      if (s && typeof s.id === 'string' && typeof s.source === 'string') this.add(s);
    }
  }
}

export interface ScriptComponentData {
  script: string;
  props: Record<string, unknown>;
  enabled: boolean;
}

export const ScriptComponent = defineComponent<ScriptComponentData>(
  'ScriptComponent',
  {
    script: { type: 'asset', assetType: 'script', default: '', label: 'Script' },
    enabled: { type: 'boolean', default: true, label: 'Enabled' },
  },
  { label: 'Script' },
);

export interface ScriptEnvironment {
  input: InputSystem;
  time: Time;
  audio: AudioSystem;
  physics: PhysicsWorld;
  engine: unknown;
  spawn?: (name: string, options?: Record<string, unknown>) => Entity;
  destroy?: (entity: Entity) => void;
}

export interface ScriptContext {
  entity: Entity;
  world: World;
  transform: Transform;
  props: Record<string, any>;
  input: InputSystem;
  time: Time;
  audio: AudioSystem;
  physics: PhysicsWorld;
  engine: unknown;
  log: typeof log;
  find: (name: string) => Entity | null;
  spawn: (name: string, options?: Record<string, unknown>) => Entity | null;
  destroy: (entity: Entity) => void;
  random: () => number;
  [key: string]: any;
}

type ScriptHandlers = {
  defaults?: Record<string, unknown>;
  onStart?: (ctx: ScriptContext) => void;
  onUpdate?: (dt: number, ctx: ScriptContext) => void;
  onFixedUpdate?: (dt: number, ctx: ScriptContext) => void;
  onDestroy?: (ctx: ScriptContext) => void;
};

interface CompiledScript {
  id: string;
  defaults: Record<string, unknown>;
  handlers: ScriptHandlers;
  error?: string;
}

interface Instance {
  entity: Entity;
  scriptId: string;
  ctx: ScriptContext;
  compiled: CompiledScript;
  started: boolean;
  broken: boolean;
}

/** Infer inspector property definitions from a script's `defaults` object. */
export function propsFromDefaults(defaults: Record<string, unknown>): Record<string, { type: string; default: unknown }> {
  const out: Record<string, { type: string; default: unknown }> = {};
  for (const [key, value] of Object.entries(defaults ?? {})) {
    if (typeof value === 'number') out[key] = { type: 'number', default: value };
    else if (typeof value === 'boolean') out[key] = { type: 'boolean', default: value };
    else if (typeof value === 'string') {
      out[key] = { type: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? 'color' : 'string', default: value };
    } else if (Array.isArray(value) && value.length === 3) out[key] = { type: 'vec3', default: value };
    else if (Array.isArray(value) && value.length === 4) out[key] = { type: 'vec4', default: value };
  }
  return out;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Compiles user JavaScript into lifecycle handlers and binds them to entities.
 * Scripts are plain JS: declare `defaults` and export `onStart` / `onUpdate` /
 * `onFixedUpdate` / `onDestroy` functions.
 */
export class ScriptHost {
  private compiled = new Map<string, CompiledScript>();
  private instances = new Map<Entity, Instance>();
  library: ScriptLibrary;

  constructor(
    private readonly world: World,
    private readonly env: ScriptEnvironment,
    library?: ScriptLibrary,
  ) {
    this.library = library ?? new ScriptLibrary();
  }

  compile(asset: ScriptAsset): CompiledScript {
    const cached = this.compiled.get(asset.id);
    if (cached) return cached;
    let compiled: CompiledScript;
    try {
      const factory = new Function(
        'Ast',
        `"use strict";
${asset.source}
return {
  defaults: (typeof defaults !== 'undefined') ? defaults : {},
  onStart: (typeof onStart === 'function') ? onStart : undefined,
  onUpdate: (typeof onUpdate === 'function') ? onUpdate : undefined,
  onFixedUpdate: (typeof onFixedUpdate === 'function') ? onFixedUpdate : undefined,
  onDestroy: (typeof onDestroy === 'function') ? onDestroy : undefined,
};`,
      );
      const handlers = factory({
        Vec3,
        Quat,
        Color,
        clamp,
        lerp,
        random: makeRng((Date.now() & 0xffff) + 17),
      }) as ScriptHandlers;
      compiled = {
        id: asset.id,
        defaults: handlers.defaults && typeof handlers.defaults === 'object' ? handlers.defaults : {},
        handlers,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.error(`Script "${asset.name}" failed to compile: ${message}`, 'script');
      compiled = { id: asset.id, defaults: {}, handlers: {}, error: message };
    }
    this.compiled.set(asset.id, compiled);
    return compiled;
  }

  private buildContext(entity: Entity, compiled: CompiledScript, props: Record<string, any>): ScriptContext | null {
    const transform = this.world.getTransform(entity);
    if (!transform) return null;
    const ctx: ScriptContext = {
      entity,
      world: this.world,
      transform,
      props,
      input: this.env.input,
      time: this.env.time,
      audio: this.env.audio,
      physics: this.env.physics,
      engine: this.env.engine,
      log,
      find: (name: string) => this.world.findByName(name),
      spawn: (name, options) => this.env.spawn?.(name, options) ?? null,
      destroy: (e) => this.env.destroy?.(e),
      random: makeRng(entity * 7919 + 13),
    };
    // expose props as properties for ergonomic scripts: ctx.speed
    for (const key of Object.keys(props)) {
      if (!IDENTIFIER.test(key)) continue;
      Object.defineProperty(ctx, key, {
        get: () => props[key],
        set: (v) => {
          props[key] = v;
        },
        enumerable: true,
        configurable: true,
      });
    }
    return ctx;
  }

  start(): void {
    for (const entity of this.world.query(ScriptComponent)) this.createInstance(entity);
  }

  private createInstance(entity: Entity): Instance | null {
    const component = this.world.get(entity, ScriptComponent);
    if (!component || !component.enabled || !component.script) return null;
    const asset = this.library.get(component.script);
    if (!asset) return null;
    const compiled = this.compile(asset);
    if (compiled.error) return null;
    const existing = this.instances.get(entity);
    if (existing) this.destroyInstance(entity);

    const props = { ...compiled.defaults, ...(component.props ?? {}) };
    component.props = props;
    const ctx = this.buildContext(entity, compiled, props);
    if (!ctx) return null;
    const instance: Instance = { entity, scriptId: asset.id, ctx, compiled, started: false, broken: false };
    this.instances.set(entity, instance);
    if (compiled.handlers.onStart) {
      try {
        compiled.handlers.onStart(ctx);
      } catch (err) {
        this.fail(instance, 'onStart', err);
      }
    }
    instance.started = true;
    return instance;
  }

  private fail(instance: Instance, phase: string, err: unknown): void {
    const message = err instanceof Error ? `${err.message}` : String(err);
    const detail = err instanceof Error ? err.stack : undefined;
    log.error(`Script "${instance.scriptId}" ${phase} error: ${message}`, 'script', detail);
    instance.broken = true;
  }

  private destroyInstance(entity: Entity): void {
    const instance = this.instances.get(entity);
    if (!instance) return;
    if (!instance.broken && instance.compiled.handlers.onDestroy) {
      try {
        instance.compiled.handlers.onDestroy(instance.ctx);
      } catch (err) {
        this.fail(instance, 'onDestroy', err);
      }
    }
    this.instances.delete(entity);
  }

  update(dt: number): void {
    for (const entity of this.world.query(ScriptComponent)) {
      const component = this.world.get(entity, ScriptComponent)!;
      const instance = this.instances.get(entity);
      if (!component.enabled || !component.script) {
        if (instance) this.destroyInstance(entity);
        continue;
      }
      if (!instance || instance.scriptId !== component.script) {
        if (instance) this.destroyInstance(entity);
        this.createInstance(entity);
        continue;
      }
      if (instance.broken) continue;
      const handler = instance.compiled.handlers.onUpdate;
      if (!handler) continue;
      try {
        handler(dt, instance.ctx);
      } catch (err) {
        this.fail(instance, 'onUpdate', err);
      }
    }

    for (const entity of [...this.instances.keys()]) {
      if (!this.world.isAlive(entity) || !this.world.has(entity, ScriptComponent)) this.destroyInstance(entity);
    }
  }

  fixedUpdate(dt: number): void {
    for (const instance of this.instances.values()) {
      if (instance.broken) continue;
      const handler = instance.compiled.handlers.onFixedUpdate;
      if (!handler) continue;
      try {
        handler(dt, instance.ctx);
      } catch (err) {
        this.fail(instance, 'onFixedUpdate', err);
      }
    }
  }

  /** Recompile a script and restart all of its instances (hot reload). */
  reload(scriptId: string): void {
    this.compiled.delete(scriptId);
    for (const [entity, instance] of [...this.instances.entries()]) {
      if (instance.scriptId === scriptId) {
        this.destroyInstance(entity);
        this.createInstance(entity);
      }
    }
  }

  reloadAll(): void {
    this.compiled.clear();
    const entities = [...this.instances.keys()];
    for (const entity of entities) this.destroyInstance(entity);
    for (const entity of entities) this.createInstance(entity);
  }

  stop(): void {
    for (const entity of [...this.instances.keys()]) this.destroyInstance(entity);
    this.instances.clear();
  }

  /** Defaults declared by a script, used to build its inspector. */
  getDefaults(scriptId: string): Record<string, unknown> | undefined {
    const asset = this.library.get(scriptId);
    if (!asset) return undefined;
    const compiled = this.compile(asset);
    if (compiled.error) return undefined;
    return compiled.defaults;
  }

  errorsFor(scriptId: string): string | undefined {
    return this.compiled.get(scriptId)?.error;
  }
}
