import { describe, expect, it } from 'vitest';
import { World, deserializeScene, serializeScene } from '@astra/core';
import { CameraComponent, SpotLight } from '@astra/renderer';
import { createFoundryBundle, DEMO_SCRIPTS } from '@astra/content';

describe('Scene serialisation', () => {
  it('round-trips the Foundry demo through the scene format', () => {
    const bundle = createFoundryBundle();
    expect(bundle.format).toBe('astraforge.scene');
    expect(bundle.entities.length).toBeGreaterThan(40);

    const world = new World();
    const result = deserializeScene(world, bundle);
    expect(result.errors).toEqual([]);
    expect(world.name).toBe('Astra Foundry');
    expect(world.entityCount).toBe(bundle.entities.length);

    // hierarchy is rebuilt, not flattened
    const craneArm = world.findByName('Crane Arm');
    expect(craneArm).not.toBeNull();
    expect(world.getParent(craneArm!)).not.toBeNull();

    // component payloads survive
    const core = world.findByName('Energy Core');
    expect(core).not.toBeNull();
    expect(world.hasType(core!, 'AudioSource')).toBe(true);
    expect(world.hasType(core!, 'PointLight')).toBe(true);

    const turretLight = world.findByName('Turret Light');
    expect(turretLight).not.toBeNull();
    expect(world.hasType(turretLight!, 'SpotLight')).toBe(true);
    const spot = world.get(turretLight!, SpotLight)!;
    expect(spot.range).toBeGreaterThan(1);
    expect(world.getParent(turretLight!)).toBe(world.findByName('Turret Root'));
  });

  it('serialises to a stable, reloadable document', () => {
    const bundle = createFoundryBundle();
    const world = new World();
    deserializeScene(world, bundle);
    const again = serializeScene(world);

    expect(again.entities.length).toBe(bundle.entities.length);
    expect(again.format).toBe(bundle.format);
    expect(again.version).toBe(bundle.version);

    const clone = new World();
    const result = deserializeScene(clone, JSON.parse(JSON.stringify(again)));
    expect(result.errors).toEqual([]);
    expect(clone.entityCount).toBe(world.entityCount);

    const cameraIndex = again.entities.findIndex((e) => e.components.some((c) => c.type === 'Camera'));
    expect(cameraIndex).toBeGreaterThanOrEqual(0);
    const cameraData = again.entities[cameraIndex].components.find((c) => c.type === 'Camera')!;
    expect(cameraData.properties!.fov as number).toBeGreaterThan(10);
  });

  it('reports unknown components instead of throwing', () => {
    const world = new World();
    const data = {
      format: 'astraforge.scene',
      version: 1,
      name: 'Broken',
      settings: {},
      entities: [
        {
          id: 1,
          name: 'Thing',
          parent: null,
          active: true,
          transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
          components: [
            { type: 'NotAComponent', properties: { foo: 1 } },
            { type: 'MeshRenderer', properties: { mesh: 'primitive:cube' } },
          ],
        },
      ],
    };
    const result = deserializeScene(world, data);
    expect(result.errors.length).toBe(1);
    expect(world.entityCount).toBe(1);
    expect(world.hasType(world.findByName('Thing')!, 'MeshRenderer')).toBe(true);
  });

  it('ships every demo script with compilable source', () => {
    expect(DEMO_SCRIPTS.length).toBeGreaterThanOrEqual(6);
    for (const script of DEMO_SCRIPTS) {
      expect(script.id.startsWith('script:')).toBe(true);
      expect(script.source).toContain('function on');
      // eslint-disable-next-line no-new-func
      expect(() => new Function('Ast', script.source)).not.toThrow();
    }
  });

  it('exposes a primary camera and at least one analytic light', () => {
    const bundle = createFoundryBundle();
    const world = new World();
    deserializeScene(world, bundle);
    const cameras = world.query(CameraComponent);
    expect(cameras.length).toBeGreaterThan(0);
    const primary = cameras.filter((e) => world.get(e, CameraComponent)!.primary);
    expect(primary.length).toBeGreaterThan(0);

    const spotEntities = world.query(SpotLight);
    expect(spotEntities.length).toBeGreaterThan(0);
  });
});
