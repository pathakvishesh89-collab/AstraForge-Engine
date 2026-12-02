import { Color, Quat, Vec3 } from '@astra/math';
import {
  serializeScene,
  World,
  type Entity,
  type SceneData,
} from '@astra/core';
import {
  CameraComponent,
  Material,
  MeshRenderer,
  PointLight,
  SpotLight,
  type MaterialJson,
} from '@astra/renderer';
import { BoxCollider, RigidBody, SphereCollider } from '@astra/physics';
import { AnimationPlayer, type AnimationClipJson } from '@astra/animation';
import { ScriptComponent } from '@astra/scripting';
import { AudioSource } from '@astra/audio';
import { DEMO_SCRIPTS, type ContentScript } from './scripts';

export interface SceneBundle extends SceneData {
  materials: MaterialJson[];
  scripts: ContentScript[];
  animations: AnimationClipJson[];
}

interface NodeOptions {
  position?: [number, number, number];
  rotation?: [number, number, number];
  lookAt?: [number, number, number];
  scale?: [number, number, number];
  parent?: Entity | null;
  active?: boolean;
}

export function createFoundryBundle(): SceneBundle {
  const world = new World();
  world.name = 'Astra Foundry';
  const settings = world.settings;

  settings.sky.sunDirection = new Vec3(-0.42, -0.58, -0.7).normalize();
  settings.sky.sunColor = Color.fromSrgbHex('#ffd2a1');
  settings.sky.sunIntensity = 4.6;
  settings.sky.skyTop = Color.fromSrgbHex('#0c1a2c');
  settings.sky.skyHorizon = Color.fromSrgbHex('#93aec4');
  settings.sky.groundColor = Color.fromSrgbHex('#20252c');
  settings.sky.ambient = 0.68;
  settings.sky.haze = 0.5;
  settings.sky.sunSize = 0.028;
  settings.fog.enabled = true;
  settings.fog.color = Color.fromSrgbHex('#8298ad');
  settings.fog.density = 0.0105;
  settings.fog.height = 0;
  settings.fog.heightFalloff = 0.22;
  settings.post.bloomIntensity = 0.62;
  settings.post.bloomThreshold = 1.0;
  settings.post.exposure = 1.04;
  settings.post.vignette = 0.34;
  settings.gravity.set(0, -19.62, 0);

  const node = (name: string, opts: NodeOptions = {}): Entity => {
    const entity = world.createEntity(name, opts.parent ?? null);
    const t = world.getTransform(entity)!;
    if (opts.position) t.position.set(opts.position[0], opts.position[1], opts.position[2]);
    if (opts.rotation) t.rotation.copy(Quat.fromEulerDegrees(opts.rotation[0], opts.rotation[1], opts.rotation[2]));
    if (opts.lookAt) t.rotation.copy(Quat.fromLookRotation(new Vec3(...opts.lookAt).sub(t.position)));
    if (opts.scale) t.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    t.markDirty();
    if (opts.active === false) world.setActive(entity, false);
    return entity;
  };

  const mesh = (entity: Entity, meshId: string, material: string, castShadow = true): Entity => {
    world.addComponent(entity, MeshRenderer, { mesh: meshId, material, castShadow, receiveShadow: true, visible: true });
    return entity;
  };

  const box = (
    name: string,
    parent: Entity | null,
    position: [number, number, number],
    size: [number, number, number],
    material: string,
    rotation: [number, number, number] = [0, 0, 0],
    physics: 'none' | 'dynamic' | 'static' = 'none',
  ): Entity => {
    const e = node(name, { parent, position, rotation, scale: size });
    mesh(e, 'primitive:cube', material);
    if (physics !== 'none') {
      world.addComponent(e, RigidBody, {
        type: physics,
        mass: Math.max(0.5, size[0] * size[1] * size[2] * 2.4),
        friction: 0.62,
        restitution: 0.08,
      });
      world.addComponent(e, BoxCollider, { size: new Vec3(1, 1, 1) });
    }
    return e;
  };

  const cylinder = (
    name: string,
    parent: Entity | null,
    position: [number, number, number],
    size: [number, number, number],
    material: string,
    rotation: [number, number, number] = [0, 0, 0],
  ): Entity => {
    const e = node(name, { parent, position, rotation, scale: size });
    mesh(e, 'primitive:cylinder', material);
    return e;
  };

  // ------------------------------------------------------------- environment
  const ground = node('Ground', { position: [0, 0, 0], scale: [90, 1, 90] });
  mesh(ground, 'primitive:plane', 'deck');
  world.addComponent(ground, RigidBody, { type: 'static' });

  // painted deck markings
  for (let i = 0; i < 4; i++) {
    box(`Deck Stripe ${i + 1}`, null, [-9 + i * 6, 0.012, -7.5], [2.4, 0.02, 0.35], 'hazard', [0, 0, 0]);
  }

  const platform = cylinder('Main Platform', null, [0, 0.28, 0], [9, 0.56, 9], 'metal');
  world.addComponent(platform, RigidBody, { type: 'static' });
  world.addComponent(platform, BoxCollider, { size: new Vec3(1, 1, 1) });

  const platformRing = node('Platform Ring', { position: [0, 0.6, 0], scale: [8.6, 8.6, 8.6] });
  mesh(platformRing, 'primitive:torus', 'emit-orange');

  // perimeter columns
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.3;
    const x = Math.cos(angle) * 16;
    const z = Math.sin(angle) * 16;
    cylinder(`Column ${i + 1}`, null, [x, 3.2, z], [1.1, 6.4, 1.1], 'darkmetal');
    box(`Column Base ${i + 1}`, null, [x, 0.2, z], [2.2, 0.4, 2.2], 'darkmetal');
    const lamp = node(`Column Lamp ${i + 1}`, { position: [x, 6.5, z] });
    mesh(lamp, 'primitive:sphere', 'emit-cyan');
    world.getTransform(lamp)!.scale.set(0.32, 0.32, 0.32);
    world.addComponent(lamp, PointLight, {
      color: Color.fromSrgbHex('#63d8ff'),
      intensity: 9,
      range: 9,
      enabled: true,
    });
  }

  // overhead gantry
  box('Gantry Beam A', null, [0, 7.6, -9], [22, 0.5, 0.6], 'darkmetal');
  box('Gantry Beam B', null, [0, 7.6, 9], [22, 0.5, 0.6], 'darkmetal');
  box('Gantry Cross', null, [0, 7.6, 0], [0.6, 0.5, 18], 'darkmetal');

  // ---------------------------------------------------------------- crane
  cylinder('Crane Pylon', null, [0, 2.2, 0], [0.9, 3.4, 0.9], 'forge-steel');
  cylinder('Crane Base', null, [0, 0.55, 0], [1.5, 0.6, 1.5], 'darkmetal');
  const craneRoot = node('Crane Root', { position: [0, 4.05, 0] });
  const armJoint = node('Crane Arm', { parent: craneRoot, position: [0, 0, 0] });
  box('Crane Arm Mesh', armJoint, [2.1, 0, 0], [4.2, 0.34, 0.5], 'forge-steel');
  world.addComponent(armJoint, ScriptComponent, { script: 'script:crane', props: { speed: 0.42, swing: 0.75, reach: 0.5 } });

  const elbow = node('Crane Elbow', { parent: armJoint, position: [4.2, 0, 0] });
  box('Crane Forearm', elbow, [1.4, 0, 0], [2.8, 0.28, 0.4], 'metal');
  const claw = node('Crane Emitter', { parent: elbow, position: [2.9, 0, 0] });
  mesh(claw, 'primitive:sphere', 'emit-orange');
  world.getTransform(claw)!.scale.set(0.42, 0.42, 0.42);

  const craneLight = node('Crane Light', { position: [0, 4.6, 0] });
  world.addComponent(craneLight, PointLight, {
    color: Color.fromSrgbHex('#ffb066'),
    intensity: 42,
    range: 20,
    enabled: true,
  });

  // physics props
  const cratePositions: Array<[number, number, number, number]> = [
    [-2.4, 0.95, 1.6, 12],
    [-1.1, 2.3, 1.4, -8],
    [1.7, 0.95, 2.1, 24],
    [2.6, 0.95, 0.1, -18],
    [-3.4, 0.95, -1.2, 6],
    [0.5, 2.3, 1.8, 40],
  ];
  cratePositions.forEach(([x, y, z, yaw], i) => {
    box(`Crate ${i + 1}`, null, [x, y, z], [1.15, 1.15, 1.15], i % 3 === 0 ? 'hazard' : 'crate', [0, yaw, 0], 'dynamic');
  });

  for (let i = 0; i < 3; i++) {
    const e = node(`Forge Sphere ${i + 1}`, {
      position: [-1.4 + i * 1.7, 3.4 + i * 0.9, -1.8 - i * 0.6],
      scale: [0.62, 0.62, 0.62],
    });
    mesh(e, 'primitive:sphere', i % 2 === 0 ? 'gold' : 'copper');
    world.addComponent(e, RigidBody, { type: 'dynamic', mass: 2.2, friction: 0.5, restitution: 0.35 });
    world.addComponent(e, SphereCollider, { radius: 0.5 });
    world.addComponent(e, ScriptComponent, { script: 'script:pulse', props: { speed: 1.8 + i * 0.4, min: 1, max: 1.08 } });
  }

  // emissive core + pulsing light
  const core = node('Energy Core', { position: [0, 1.3, 0], scale: [0.9, 0.9, 0.9] });
  mesh(core, 'primitive:sphere', 'ember');
  world.addComponent(core, PointLight, {
    color: Color.fromSrgbHex('#ff8a3c'),
    intensity: 34,
    range: 16,
    enabled: true,
  });
  world.addComponent(core, ScriptComponent, { script: 'script:pulse', props: { speed: 2.4, min: 0.82, max: 1.15 } });
  world.addComponent(core, AudioSource, { sound: 'hum', volume: 0.22, loop: true, spatial: true, playOnStart: true });

  // blinking hazard beacon
  const beaconLamp = node('Warning Beacon', { position: [-6.5, 1.1, 5.5] });
  mesh(beaconLamp, 'primitive:sphere', 'emit-orange');
  world.getTransform(beaconLamp)!.scale.set(0.3, 0.3, 0.3);
  world.addComponent(beaconLamp, PointLight, {
    color: Color.fromSrgbHex('#ff9d4a'),
    intensity: 32,
    range: 13,
    enabled: true,
  });
  world.addComponent(beaconLamp, ScriptComponent, { script: 'script:flicker', props: { base: 32, amount: 0.55, speed: 7 } });

  // ------------------------------------------------------------- turret
  cylinder('Turret Base', null, [7.6, 0.65, -5.4], [1.8, 1.3, 1.8], 'darkmetal');
  const turretRoot = node('Turret Root', { position: [7.6, 1.55, -5.4] });
  const turretHead = node('Turret Head', { parent: turretRoot, position: [0, 0, 0] });
  mesh(turretHead, 'primitive:cube', 'metal');
  world.getTransform(turretHead)!.scale.set(1.1, 0.7, 1.1);
  box('Turret Barrel', turretRoot, [0, 0, -0.9], [0.34, 0.34, 1.9], 'forge-steel');
  const turretEye = node('Turret Eye', { parent: turretRoot, position: [0, 0, -1.9] });
  mesh(turretEye, 'primitive:sphere', 'emit-cyan');
  world.getTransform(turretEye)!.scale.set(0.22, 0.22, 0.22);
  const turretLight = node('Turret Light', { parent: turretRoot, position: [0, 0, -2] });
  world.addComponent(turretLight, SpotLight, {
    color: Color.fromSrgbHex('#8fe6ff'),
    intensity: 70,
    range: 26,
    innerAngle: 12,
    outerAngle: 26,
    enabled: true,
  });
  world.addComponent(turretHead, ScriptComponent, { script: 'script:turret', props: { targetName: 'Beacon', range: 34 } });

  // ---------------------------------------------------------------- beacon
  const beacon = node('Beacon', { position: [-7, 2.6, -4], scale: [0.55, 0.55, 0.55] });
  mesh(beacon, 'primitive:sphere', 'emit-cyan');
  world.addComponent(beacon, PointLight, {
    color: Color.fromSrgbHex('#63d8ff'),
    intensity: 18,
    range: 14,
    enabled: true,
  });
  world.addComponent(beacon, ScriptComponent, { script: 'script:beacon', props: { speed: 7.5, hover: 2.6 } });

  // ------------------------------------------------------------ drone (animated)
  const drone = node('Survey Drone', { position: [-5.5, 3.6, 3.2] });
  mesh(drone, 'primitive:torus', 'metal');
  world.getTransform(drone)!.scale.set(1.5, 1.5, 1.5);
  const droneCore = node('Drone Core', { parent: drone, position: [0, 0, 0] });
  mesh(droneCore, 'primitive:sphere', 'emit-cyan');
  world.getTransform(droneCore)!.scale.set(0.3, 0.3, 0.3);
  box('Drone Fin A', drone, [0, 0, 1.1], [0.12, 0.28, 0.8], 'darkmetal');
  box('Drone Fin B', drone, [0, 0, -1.1], [0.12, 0.28, 0.8], 'darkmetal');
  world.addComponent(drone, AnimationPlayer, { clip: 'anim:drone-hover', speed: 1, playing: true, loop: true, time: 0 });

  // orbital light rig
  const orbitPivot = node('Orbit Rig', { position: [0, 0, 0] });
  const orbiter = node('Orbit Light', { parent: orbitPivot, position: [6, 3.2, 0] });
  mesh(orbiter, 'primitive:sphere', 'emit-cyan');
  world.getTransform(orbiter)!.scale.set(0.24, 0.24, 0.24);
  world.addComponent(orbiter, PointLight, {
    color: Color.fromSrgbHex('#7ad7ff'),
    intensity: 16,
    range: 12,
    enabled: true,
  });
  world.addComponent(orbiter, ScriptComponent, { script: 'script:orbit', props: { radius: 6.5, speed: 0.4, height: 3.4, wobble: 0.5 } });

  // accent sculptures
  const ringA = node('Accent Ring', { position: [9.5, 2.4, 4.5], rotation: [0, 0, 22] });
  mesh(ringA, 'primitive:torus', 'copper');
  world.getTransform(ringA)!.scale.set(2.4, 2.4, 2.4);
  const ringB = node('Accent Ring Small', { position: [9.5, 2.4, 4.5], rotation: [78, 0, 0] });
  mesh(ringB, 'primitive:torus', 'metal');
  world.getTransform(ringB)!.scale.set(1.4, 1.4, 1.4);
  world.addComponent(ringA, ScriptComponent, { script: 'script:bob', props: { amplitude: 0.12, speed: 0.9, spin: 6 } });

  // ---------------------------------------------------------------- camera
  const cameraPos = new Vec3(13.5, 8.4, 15.5);
  const cameraTarget = new Vec3(0.2, 2.6, 0);
  const camera = node('Main Camera', { position: [cameraPos.x, cameraPos.y, cameraPos.z] });
  world.getTransform(camera)!.rotation.copy(Quat.fromLookRotation(cameraTarget.clone().sub(cameraPos)));
  world.addComponent(camera, CameraComponent, { fov: 52, near: 0.1, far: 1500, primary: true });

  const base = serializeScene(world) as SceneData;
  const materials: MaterialJson[] = [
    material('forge-steel', 'Forge Steel', (m) => {
      m.albedo = Color.fromSrgbHex('#b7c1cc');
      m.metallic = 0.95;
      m.roughness = 0.27;
      m.albedoTexture = 'tex:brushed';
      m.uvScale.set(2, 2);
    }),
    material('ember', 'Ember Core', (m) => {
      m.albedo = Color.fromSrgbHex('#ff7b2d');
      m.emissive = Color.fromSrgbHex('#ff8a35');
      m.emissiveStrength = 14;
      m.roughness = 0.4;
    }),
    material('crate', 'Cargo Crate', (m) => {
      m.albedo = Color.fromSrgbHex('#6d7681');
      m.metallic = 0.35;
      m.roughness = 0.58;
      m.albedoTexture = 'tex:cell';
      m.uvScale.set(2, 2);
    }),
    material('deck', 'Deck Panel', (m) => {
      m.albedo = Color.fromSrgbHex('#8b939c');
      m.metallic = 0.24;
      m.roughness = 0.55;
      m.albedoTexture = 'tex:panel';
      m.normalTexture = 'tex:panel-normal';
      m.normalStrength = 0.85;
      m.uvScale.set(26, 26);
    }),
  ];

  const animations: AnimationClipJson[] = [
    {
      id: 'anim:drone-hover',
      name: 'Drone Hover',
      duration: 4,
      loop: true,
      tracks: [
        {
          channel: 'position',
          keys: [
            { t: 0, v: [-5.5, 3.6, 3.2], easing: 'smoothstep' },
            { t: 1, v: [-5.5, 4.15, 3.2], easing: 'smoothstep' },
            { t: 2, v: [-5.5, 3.6, 3.2], easing: 'smoothstep' },
            { t: 3, v: [-5.5, 3.15, 3.2], easing: 'smoothstep' },
            { t: 4, v: [-5.5, 3.6, 3.2] },
          ],
        },
        {
          channel: 'rotation',
          keys: [
            { t: 0, v: [0, 0, 0, 1] },
            { t: 1, v: [0, 0.7071, 0, 0.7071] },
            { t: 2, v: [0, 1, 0, 0] },
            { t: 3, v: [0, 0.7071, 0, -0.7071] },
            { t: 4, v: [0, 0, 0, 1] },
          ],
        },
      ],
    },
  ];

  return {
    ...base,
    name: 'Astra Foundry',
    materials,
    scripts: DEMO_SCRIPTS,
    animations,
  };
}

function material(id: string, name: string, init: (m: Material) => void): MaterialJson {
  const m = new Material(id, name);
  init(m);
  return m.toJson();
}
