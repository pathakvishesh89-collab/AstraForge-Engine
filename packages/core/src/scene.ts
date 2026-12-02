import { getComponentClass, propFromJson, propToJson, type ComponentClass } from './component';
import { log } from './log';
import { settingsFromJson, settingsToJson, type SceneSettings } from './scene-types';
import type { Entity, World } from './world';

export interface SerializedComponent {
  type: string;
  /** Schema values keyed by property name. */
  properties?: Record<string, unknown>;
  /** ScriptComponent's free-form props bag. */
  props?: Record<string, unknown>;
  /** Legacy flat payloads keep their values at the top level. */
  [key: string]: unknown;
}

export interface SerializedEntity {
  id: number;
  name: string;
  parent: number | null;
  active: boolean;
  transform: { position: number[]; rotation: number[]; scale: number[] };
  components: SerializedComponent[];
}

export interface SceneData {
  format: 'astraforge.scene';
  version: number;
  name: string;
  settings: Record<string, unknown>;
  entities: SerializedEntity[];
}

export const SCENE_FORMAT = 'astraforge.scene';
export const SCENE_VERSION = 1;

const TRANSFORM_KEYS = new Set(['position', 'rotation', 'scale']);

export function serializeScene(world: World): SceneData {
  const entities: SerializedEntity[] = [];
  for (const entity of world.getEntities()) {
    const t = world.getTransform(entity);
    const components: SerializedComponent[] = [];
    for (const type of world.getComponentTypes(entity)) {
      if (type === 'Transform') continue;
      const cls = getComponentClass(type);
      const inst = world.getRaw(entity, type);
      if (!cls || !inst) continue;
      const data: SerializedComponent = { type };
      const properties: Record<string, unknown> = {};
      for (const key of Object.keys(cls.schema)) {
        const def = cls.schema[key];
        if (def.hidden) continue;
        properties[key] = propToJson(def, inst[key]);
      }
      data.properties = properties;
      if (inst.props && typeof inst.props === 'object') data.props = JSON.parse(JSON.stringify(inst.props));
      components.push(data);
    }
    entities.push({
      id: entity,
      name: world.getName(entity),
      parent: world.getParent(entity),
      active: world.isActiveSelf(entity),
      transform: {
        position: t ? [t.position.x, t.position.y, t.position.z] : [0, 0, 0],
        rotation: t ? [t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w] : [0, 0, 0, 1],
        scale: t ? [t.scale.x, t.scale.y, t.scale.z] : [1, 1, 1],
      },
      components,
    });
  }
  return {
    format: SCENE_FORMAT,
    version: SCENE_VERSION,
    name: world.name,
    settings: settingsToJson(world.settings),
    entities,
  };
}

export interface DeserializeResult {
  idMap: Map<number, Entity>;
  errors: string[];
}

export function deserializeScene(world: World, data: SceneData | any): DeserializeResult {
  const errors: string[] = [];
  const idMap = new Map<number, Entity>();
  if (!data || typeof data !== 'object') {
    return { idMap, errors: ['Scene data is not an object'] };
  }
  if (data.format !== undefined && data.format !== SCENE_FORMAT) {
    errors.push(`Unknown scene format "${String(data.format)}"`);
  }

  world.clear();
  world.name = typeof data.name === 'string' ? data.name : 'Untitled Scene';
  world.settings = settingsFromJson(data.settings) as SceneSettings;

  const entities: SerializedEntity[] = Array.isArray(data.entities) ? data.entities : [];
  const pending = [...entities];

  // First pass: create entities, then a second pass to attach parents, which
  // makes the loader tolerant of arbitrary ordering in hand-edited files.
  for (const e of pending) {
    if (typeof e?.id !== 'number') {
      errors.push('Skipped entity without numeric id');
      continue;
    }
    const ent = world.createEntity(typeof e.name === 'string' ? e.name : 'Entity');
    idMap.set(e.id, ent);
  }

  for (const e of pending) {
    const ent = idMap.get(e.id);
    if (ent === undefined) continue;
    const parent = typeof e.parent === 'number' ? idMap.get(e.parent) ?? null : null;
    if (parent !== null) world.setParent(ent, parent, false);
    world.setActive(ent, e.active !== false);

    const t = world.getTransform(ent);
    if (t && e.transform) {
      const p = e.transform.position ?? [0, 0, 0];
      const r = e.transform.rotation ?? [0, 0, 0, 1];
      const s = e.transform.scale ?? [1, 1, 1];
      t.position.set(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0);
      t.rotation.set(r[0] ?? 0, r[1] ?? 0, r[2] ?? 0, r[3] ?? 1).normalize();
      t.scale.set(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1);
      t.markDirty();
    }

    for (const comp of e.components ?? []) {
      if (!comp || typeof comp.type !== 'string') continue;
      if (comp.type === 'Transform') continue;
      const cls = getComponentClass(comp.type) as ComponentClass<any> | undefined;
      if (!cls) {
        errors.push(`Unknown component type "${comp.type}" on "${world.getName(ent)}"`);
        continue;
      }
      // Format v1.1+ nests values under `properties` so a component property
      // literally named "type" (e.g. RigidBody.type) cannot clobber the tag.
      const source: Record<string, unknown> =
        comp.properties && typeof comp.properties === 'object' ? comp.properties : comp;
      const values: Record<string, unknown> = {};
      for (const key of Object.keys(cls.schema)) {
        if (!(key in source)) continue;
        values[key] = propFromJson(cls.schema[key], source[key]);
      }
      let inst: any = world.getRaw(ent, comp.type);
      if (inst) {
        Object.assign(inst, values);
      } else {
        inst = world.addComponent(ent, cls, values);
      }
      if (inst && (comp as any).props && typeof (comp as any).props === 'object') {
        inst.props = JSON.parse(JSON.stringify((comp as any).props));
      }
    }
  }

  for (const err of errors) log.warn(err, 'scene');
  return { idMap, errors };
}

/** Return every entity rooted at `info.root`, useful for prefab-ish duplication. */
export function collectSubtree(world: World, root: Entity): SerializedEntity[] {
  const data = serializeScene(world);
  const keep = new Set<number>();
  const walk = (e: Entity) => {
    keep.add(e);
    for (const c of world.getChildren(e)) walk(c);
  };
  walk(root);
  return data.entities.filter((e) => keep.has(e.id));
}

