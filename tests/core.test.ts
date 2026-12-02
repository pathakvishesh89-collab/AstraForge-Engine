import { describe, expect, it } from 'vitest';
import { Vec3 } from '@astra/math';
import {
  Transform,
  World,
  clonePropValue,
  createDefaultSceneSettings,
  defineComponent,
  getComponentClass,
  allComponentClasses,
  updateWorldTransforms,
} from '@astra/core';

const Dummy = defineComponent<{ amount: number; offset: Vec3; data: number[] }>(
  'TestDummyComponent',
  {
    amount: { type: 'number', default: 3, min: 0, max: 10, step: 0.5 },
    offset: { type: 'vec3', default: [1, 2, 3] },
    data: { type: 'string', default: 'x' },
  },
  { label: 'Dummy' },
);

describe('World', () => {
  it('creates unique entity names', () => {
    const world = new World();
    const a = world.createEntityUnique('Node');
    const b = world.createEntityUnique('Node');
    expect(world.getName(a)).not.toBe(world.getName(b));
    expect(world.entityCount).toBe(2);
  });

  it('reparents while preserving world position', () => {
    const world = new World();
    const parent = world.createEntity('Parent');
    world.getTransform(parent)!.setPosition(10, 0, 0);

    const child = world.createEntity('Child');
    world.getTransform(child)!.setPosition(2, 0, 0);
    updateWorldTransforms(world);

    world.setParent(child, parent, true);
    updateWorldTransforms(world);

    const worldPos = world.getTransform(child)!.getWorldPosition();
    expect(worldPos.x).toBeCloseTo(2, 5);
    expect(world.getTransform(child)!.position.x).toBeCloseTo(-8, 5);
  });

  it('destroys descendants with the parent', () => {
    const world = new World();
    const root = world.createEntity('Root');
    const child = world.createEntity('Child', root);
    const grandchild = world.createEntity('Grandchild', child);
    world.destroyEntity(root);
    expect(world.entityCount).toBe(0);
    expect(world.isAlive(child)).toBe(false);
    expect(world.isAlive(grandchild)).toBe(false);
  });

  it('deep clones entities with independent component values', () => {
    const world = new World();
    const source = world.createEntity('Source');
    world.getTransform(source)!.setPosition(4, 1, -2);
    world.addComponent(source, Dummy, { amount: 7, offset: new Vec3(4, 5, 6) });
    world.createEntity('Source Child', source);

    const copy = world.cloneEntity(source)!;
    expect(copy).not.toBe(source);
    expect(world.getName(copy)).toContain('Copy');
    expect(world.getChildren(copy).length).toBe(1);

    const copyDummy = world.get(copy, Dummy)!;
    expect(copyDummy.amount).toBe(7);
    expect(copyDummy.offset.toArray()).toEqual([4, 5, 6]);

    // mutating the clone must not echo back into the original
    copyDummy.offset.set(0, 0, 0);
    expect(world.get(source, Dummy)!.offset.toArray()).toEqual([4, 5, 6]);
  });

  it('marks activity through the hierarchy', () => {
    const world = new World();
    const root = world.createEntity('Root');
    const child = world.createEntity('Child', root);
    expect(world.isActiveInHierarchy(child)).toBe(true);
    world.setActive(root, false);
    expect(world.isActiveInHierarchy(child)).toBe(false);
    expect(world.isActiveSelf(child)).toBe(true);
  });

  it('fills component defaults for omitted properties', () => {
    const world = new World();
    const e = world.createEntity('Dummy');
    const inst = world.addComponent(e, Dummy, { amount: 99 })!;
    expect(inst.amount).toBe(99); // explicit values win, the inspector clamps
    expect(inst.offset.toArray()).toEqual([1, 2, 3]);
    expect(world.getComponentTypes(e)).toContain('TestDummyComponent');
    expect(world.removeComponent(e, 'TestDummyComponent')).toBe(true);
    expect(world.hasType(e, 'TestDummyComponent')).toBe(false);
  });

  it('registers component classes globally', () => {
    expect(getComponentClass('TestDummyComponent')).toBe(Dummy);
    expect(allComponentClasses(true).length).toBeGreaterThanOrEqual(2);
    expect(getComponentClass('Transform')).toBe(Transform);
  });

  it('ships sensible default scene settings', () => {
    const settings = createDefaultSceneSettings();
    expect(settings.gravity.y).toBeLessThan(0);
    expect(settings.fog.enabled).toBeTypeOf('boolean');
    expect(settings.post.exposure).toBeGreaterThan(0);
    expect(settings.sky.sunIntensity).toBeGreaterThan(0);
  });

  it('clones prop values without sharing references', () => {
    const v = new Vec3(1, 2, 3);
    const copy = clonePropValue(v) as Vec3;
    expect(copy).not.toBe(v);
    expect(copy.toArray()).toEqual([1, 2, 3]);
    const arr = [1, 2, 3];
    expect(clonePropValue(arr)).not.toBe(arr);
  });

  it('finds entities by name', () => {
    const world = new World();
    const e = world.createEntityUnique('Target');
    expect(world.findByName(world.getName(e))).toBe(e);
    expect(world.findByName('missing')).toBeNull();
  });
});
