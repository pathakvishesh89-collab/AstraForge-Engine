import { describe, expect, it } from 'vitest';
import { Vec3 } from '@astra/math';
import { World } from '@astra/core';
import { BoxCollider, PhysicsWorld, RigidBody, SphereCollider } from '@astra/physics';

function makeScene() {
  const world = new World();
  const physics = new PhysicsWorld();

  const ground = world.createEntity('Ground');
  const gt = world.getTransform(ground)!;
  gt.position.set(0, -0.5, 0);
  gt.markDirty();
  world.addComponent(ground, RigidBody, { type: 'static' });
  world.addComponent(ground, BoxCollider, { size: new Vec3(40, 1, 40) });

  return { world, physics, ground };
}

function fall(world: World, physics: PhysicsWorld, steps: number, dt = 1 / 60): void {
  for (let i = 0; i < steps; i++) physics.step(world, dt);
}

describe('PhysicsWorld', () => {
  it('rests a dynamic box on a static floor', () => {
    const { world, physics } = makeScene();
    const box = world.createEntity('Box');
    const t = world.getTransform(box)!;
    t.position.set(0, 5, 0);
    t.markDirty();
    world.addComponent(box, RigidBody, { type: 'dynamic', mass: 2 });
    world.addComponent(box, BoxCollider, { size: new Vec3(1, 1, 1) });

    fall(world, physics, 240);

    expect(Number.isFinite(t.position.y)).toBe(true);
    expect(t.position.y).toBeGreaterThan(0.3);
    expect(t.position.y).toBeLessThan(0.75);
    expect(Math.abs(t.position.x)).toBeLessThan(0.4);
  });

  it('rests a sphere at its radius above the floor', () => {
    const { world, physics } = makeScene();
    const sphere = world.createEntity('Ball');
    const t = world.getTransform(sphere)!;
    t.position.set(2, 6, -1);
    t.markDirty();
    world.addComponent(sphere, RigidBody, { type: 'dynamic', mass: 0.8 });
    world.addComponent(sphere, SphereCollider, { radius: 0.6 });

    fall(world, physics, 300);
    expect(t.position.y).toBeGreaterThan(0.45);
    expect(t.position.y).toBeLessThan(0.9);
  });

  it('keeps bodies inside the world bounds horizontally', () => {
    const { world, physics } = makeScene();
    const box = world.createEntity('Slider');
    const t = world.getTransform(box)!;
    t.position.set(0, 2, 0);
    t.markDirty();
    world.addComponent(box, RigidBody, { type: 'dynamic', mass: 1 });
    world.addComponent(box, BoxCollider, { size: new Vec3(1, 1, 1) });
    fall(world, physics, 120);
    physics.applyImpulse(box, new Vec3(40, 0, 0));
    fall(world, physics, 90);
    expect(Number.isFinite(t.position.x)).toBe(true);
    expect(Math.abs(t.position.x)).toBeLessThan(200);
  });

  it('raycasts against the floor and reports the entity', () => {
    const { world, physics, ground } = makeScene();
    fall(world, physics, 2);
    const hit = physics.raycast(new Vec3(0, 5, 0), new Vec3(0, -1, 0), 20);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(ground);
    expect(hit!.distance).toBeCloseTo(5, 0);
    expect(hit!.point.y).toBeLessThanOrEqual(0.05);
  });

  it('detects grounding through isGrounded', () => {
    const { world, physics } = makeScene();
    const box = world.createEntity('Grounded');
    const t = world.getTransform(box)!;
    t.position.set(0, 3, 0);
    t.markDirty();
    world.addComponent(box, RigidBody, { type: 'dynamic', mass: 1 });
    world.addComponent(box, BoxCollider, { size: new Vec3(1, 1, 1) });
    fall(world, physics, 240);
    expect(physics.isGrounded(box, world)).toBe(true);
  });

  it('simulates the Foundry crates to rest without exploding', () => {
    const world = new World();
    for (let i = 0; i < 6; i++) {
      const crate = world.createEntity(`Crate ${i}`);
      const t = world.getTransform(crate)!;
      t.position.set(i * 1.1 - 2.5, 1.2 + i * 0.2, 0);
      t.markDirty();
      world.addComponent(crate, RigidBody, { type: 'dynamic', mass: 1.4 });
      world.addComponent(crate, BoxCollider, { size: new Vec3(1, 1, 1) });
    }
    const floor = world.createEntity('Floor');
    world.getTransform(floor)!.position.set(0, -0.5, 0);
    world.getTransform(floor)!.markDirty();
    world.addComponent(floor, RigidBody, { type: 'static' });
    world.addComponent(floor, BoxCollider, { size: new Vec3(40, 1, 40) });

    const physics = new PhysicsWorld();
    fall(world, physics, 400);
    for (let i = 0; i < 6; i++) {
      const crate = world.findByName(`Crate ${i}`)!;
      const p = world.getTransform(crate)!.position;
      expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
      expect(p.y).toBeGreaterThan(0.2);
      expect(p.y).toBeLessThan(6);
    }
  });
});
