import { Mat4, Vec3 } from '@astra/math';
import {
  clonePropValue,
  getComponentClass,
  propDefault,
  propFromJson,
  type ComponentClass,
  type PropertyDef,
} from './component';
import { EventBus } from './events';
import { createDefaultSceneSettings, type SceneSettings } from './scene-types';
import { Transform } from './transform';

export type Entity = number;

export interface WorldEvents {
  entityCreated: Entity;
  entityDestroyed: Entity;
  componentAdded: { entity: Entity; type: string };
  componentRemoved: { entity: Entity; type: string };
  hierarchyChanged: Entity;
  transformChanged: Entity;
  nameChanged: Entity;
  activeChanged: Entity;
  settingsChanged: void;
  cleared: void;
}

function coerce(def: PropertyDef, value: unknown): unknown {
  if (value === undefined) return propDefault(def);
  if (value === null) return null;
  switch (def.type) {
    case 'vec2':
    case 'vec3':
    case 'vec4':
    case 'quat':
    case 'euler':
    case 'color':
      if (Array.isArray(value)) return propFromJson(def, value);
      return value;
    default:
      return value;
  }
}

/**
 * The scene database. Entities are plain integer handles; components live in
 * per-type maps so queries and serialization stay predictable and debuggable.
 */
export class World {
  readonly events = new EventBus<WorldEvents>();
  settings: SceneSettings = createDefaultSceneSettings();
  name = 'Untitled Scene';

  private stores = new Map<string, Map<Entity, any>>();
  private entitiesSet = new Set<Entity>();
  private ordered: Entity[] = [];
  private names = new Map<Entity, string>();
  private parents = new Map<Entity, Entity | null>();
  private kids = new Map<Entity, Entity[]>();
  private activeFlags = new Map<Entity, boolean>();
  private nextEntity = 1;
  private rootCache: Entity[] | null = null;
  private idSeed = 1;

  get entityCount(): number {
    return this.entitiesSet.size;
  }

  clear(): void {
    this.stores.clear();
    this.entitiesSet.clear();
    this.ordered.length = 0;
    this.names.clear();
    this.parents.clear();
    this.kids.clear();
    this.activeFlags.clear();
    this.rootCache = null;
    this.nextEntity = 1;
    this.events.emit('cleared', undefined);
  }

  isAlive(e: Entity): boolean {
    return this.entitiesSet.has(e);
  }

  createEntity(name = 'Entity', parent: Entity | null = null): Entity {
    const entity = this.nextEntity++;
    this.entitiesSet.add(entity);
    this.ordered.push(entity);
    this.names.set(entity, name);
    this.parents.set(entity, null);
    this.kids.set(entity, []);
    const t = new Transform();
    this.store('Transform').set(entity, t);
    if (parent !== null && this.isAlive(parent)) {
      this.parents.set(entity, parent);
      this.kids.get(parent)!.push(entity);
      this.rootCache = null;
      this.events.emit('hierarchyChanged', parent);
    }
    this.events.emit('entityCreated', entity);
    return entity;
  }

  /** Create an entity with a stable, human readable name suffix. */
  createEntityUnique(base: string, parent: Entity | null = null): Entity {
    let name = base;
    let i = 1;
    const existing = new Set(Array.from(this.names.values()));
    while (existing.has(name)) name = `${base} (${i++})`;
    return this.createEntity(name, parent);
  }

  destroyEntity(entity: Entity): void {
    if (!this.isAlive(entity)) return;
    for (const child of [...(this.kids.get(entity) ?? [])]) this.destroyEntity(child);
    const parent = this.parents.get(entity) ?? null;
    if (parent !== null) {
      const siblings = this.kids.get(parent);
      if (siblings) {
        const i = siblings.indexOf(entity);
        if (i >= 0) siblings.splice(i, 1);
      }
    }
    for (const [type, store] of this.stores) {
      if (store.delete(entity)) {
        this.events.emit('componentRemoved', { entity, type });
      }
    }
    this.entitiesSet.delete(entity);
    const oi = this.ordered.indexOf(entity);
    if (oi >= 0) this.ordered.splice(oi, 1);
    this.names.delete(entity);
    this.parents.delete(entity);
    this.kids.delete(entity);
    this.activeFlags.delete(entity);
    this.rootCache = null;
    this.events.emit('entityDestroyed', entity);
    if (parent !== null) this.events.emit('hierarchyChanged', parent);
  }

  // ------------------------------------------------------------------ names

  getName(entity: Entity): string {
    return this.names.get(entity) ?? 'Entity';
  }

  rename(entity: Entity, name: string): void {
    if (!this.isAlive(entity)) return;
    this.names.set(entity, name);
    this.events.emit('nameChanged', entity);
  }

  findByName(name: string): Entity | null {
    for (const [e, n] of this.names) if (n === name) return e;
    return null;
  }

  getEntities(): Entity[] {
    return this.ordered;
  }

  // -------------------------------------------------------------- components

  private store(typeName: string): Map<Entity, any> {
    let s = this.stores.get(typeName);
    if (!s) {
      s = new Map();
      this.stores.set(typeName, s);
    }
    return s;
  }

  addComponent<T>(entity: Entity, cls: ComponentClass<T>, values?: Record<string, unknown>): T | null {
    if (!this.isAlive(entity)) return null;
    const instance = new cls() as any;
    const schema = cls.schema;
    if (values) {
      for (const key of Object.keys(values)) {
        const def = schema[key];
        instance[key] = def ? coerce(def, values[key]) : values[key];
      }
    }
    this.store(cls.typeName).set(entity, instance);
    this.events.emit('componentAdded', { entity, type: cls.typeName });
    return instance as T;
  }

  get<T>(entity: Entity, cls: ComponentClass<T>): T | undefined {
    return this.store(cls.typeName).get(entity) as T | undefined;
  }

  /** Fetch by raw type name, used by serialization and the inspector. */
  getRaw(entity: Entity, typeName: string): any {
    return this.stores.get(typeName)?.get(entity);
  }

  has<T>(entity: Entity, cls: ComponentClass<T>): boolean {
    return this.store(cls.typeName).has(entity);
  }

  hasType(entity: Entity, typeName: string): boolean {
    return this.stores.get(typeName)?.has(entity) ?? false;
  }

  removeComponent(entity: Entity, cls: ComponentClass<any> | string): boolean {
    const typeName = typeof cls === 'string' ? cls : cls.typeName;
    if (typeName === 'Transform') return false; // intrinsic
    const removed = this.store(typeName).delete(entity);
    if (removed) this.events.emit('componentRemoved', { entity, type: typeName });
    return removed;
  }

  getComponentTypes(entity: Entity): string[] {
    const out: string[] = [];
    for (const [type, store] of this.stores) if (store.has(entity)) out.push(type);
    return out;
  }

  getStore<T>(cls: ComponentClass<T>): Map<Entity, T> {
    return this.store(cls.typeName) as Map<Entity, T>;
  }

  getStoreByType(typeName: string): Map<Entity, any> {
    return this.store(typeName);
  }

  /** Entities that have every listed component. */
  query(...types: ComponentClass<any>[]): Entity[] {
    if (types.length === 0) return [...this.ordered];
    let smallest: Map<Entity, any> | null = null;
    for (const t of types) {
      const s = this.store(t.typeName);
      if (!smallest || s.size < smallest.size) smallest = s;
    }
    if (!smallest) return [];
    const out: Entity[] = [];
    outer: for (const e of smallest.keys()) {
      for (const t of types) {
        if (!this.store(t.typeName).has(e)) continue outer;
      }
      out.push(e);
    }
    // keep document order for stable UI / deterministic rendering
    out.sort((a, b) => a - b);
    return out;
  }

  getTransform(entity: Entity): Transform | undefined {
    return this.store('Transform').get(entity) as Transform | undefined;
  }

  // --------------------------------------------------------------- hierarchy

  getParent(entity: Entity): Entity | null {
    return this.parents.get(entity) ?? null;
  }

  getChildren(entity: Entity): Entity[] {
    return this.kids.get(entity) ?? [];
  }

  getRoots(): Entity[] {
    if (!this.rootCache) {
      this.rootCache = this.ordered.filter((e) => (this.parents.get(e) ?? null) === null);
    }
    return this.rootCache;
  }

  /** True when `maybeAncestor` is a parent (at any depth) of `entity`. */
  isAncestor(maybeAncestor: Entity, entity: Entity): boolean {
    let cur = this.parents.get(entity) ?? null;
    while (cur !== null) {
      if (cur === maybeAncestor) return true;
      cur = this.parents.get(cur) ?? null;
    }
    return false;
  }

  setParent(entity: Entity, parent: Entity | null, keepWorldPosition = true): boolean {
    if (!this.isAlive(entity)) return false;
    if (parent === entity) return false;
    if (parent !== null) {
      if (!this.isAlive(parent)) return false;
      if (this.isAncestor(entity, parent)) return false; // would create a cycle
    }
    const oldParent = this.parents.get(entity) ?? null;
    if (oldParent === parent) return true;

    const t = this.getTransform(entity);
    let oldWorld: Mat4 | null = null;
    if (t) {
      // make sure the world matrix is current before re-parenting
      if (t.worldDirty) {
        t.worldMatrix.copy(t.localMatrix);
      }
      oldWorld = t.worldMatrix.clone();
    }

    if (oldParent !== null) {
      const siblings = this.kids.get(oldParent);
      if (siblings) {
        const i = siblings.indexOf(entity);
        if (i >= 0) siblings.splice(i, 1);
      }
    }
    this.parents.set(entity, parent);
    if (parent !== null) this.kids.get(parent)!.push(entity);
    this.rootCache = null;

    if (t && oldWorld && keepWorldPosition) {
      if (parent !== null) {
        const parentT = this.getTransform(parent);
        if (parentT) {
          const inv = new Mat4().copy(parentT.worldMatrix).invert();
          const local = new Mat4().multiplyMatrices(inv, oldWorld);
          t.position.copy(local.getTranslation(new Vec3()));
          t.rotation.copy(local.getRotation());
          t.scale.copy(local.getScale());
          t.markDirty();
        }
      } else {
        t.position.copy(oldWorld.getTranslation(new Vec3()));
        t.rotation.copy(oldWorld.getRotation());
        t.scale.copy(oldWorld.getScale());
        t.markDirty();
      }
    }

    this.events.emit('hierarchyChanged', entity);
    if (parent !== null) this.events.emit('hierarchyChanged', parent);
    return true;
  }

  setActive(entity: Entity, active: boolean): void {
    if (!this.isAlive(entity)) return;
    this.activeFlags.set(entity, active);
    this.events.emit('activeChanged', entity);
  }

  isActiveSelf(entity: Entity): boolean {
    return this.activeFlags.get(entity) ?? true;
  }

  isActiveInHierarchy(entity: Entity): boolean {
    let cur: Entity | null = entity;
    while (cur !== null) {
      if (!this.isActiveSelf(cur)) return false;
      cur = this.parents.get(cur) ?? null;
    }
    return true;
  }

  // ----------------------------------------------------------------- cloning

  cloneEntity(entity: Entity, parent: Entity | null = this.getParent(entity), deep = true): Entity | null {
    if (!this.isAlive(entity)) return null;
    const copy = this.createEntity(`${this.getName(entity)} Copy`, parent);
    const t = this.getTransform(copy)!;
    const src = this.getTransform(entity);
    if (src) {
      t.position.copy(src.position);
      t.rotation.copy(src.rotation);
      t.scale.copy(src.scale);
      t.markDirty();
    }
    for (const type of this.getComponentTypes(entity)) {
      if (type === 'Transform') continue;
      const cls = getComponentClass(type);
      const source = this.getRaw(entity, type);
      if (!cls || !source) continue;
      const instance: any = new cls();
      for (const key of Object.keys(cls.schema)) {
        instance[key] = clonePropValue(source[key]);
      }
      // scripts keep an arbitrary props bag
      if (source.props && typeof source.props === 'object') {
        instance.props = JSON.parse(JSON.stringify(source.props));
      }
      this.store(type).set(copy, instance);
      this.events.emit('componentAdded', { entity: copy, type });
    }
    this.setActive(copy, this.isActiveSelf(entity));
    if (deep) {
      for (const child of this.getChildren(entity)) this.cloneEntity(child, copy, true);
    }
    return copy;
  }

  /** Deterministic id used by serialized references (currently just entity). */
  newId(): number {
    return this.idSeed++;
  }
}
