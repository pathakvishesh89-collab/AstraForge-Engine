/**
 * Demo scripts. These are plain JavaScript compiled at runtime by the script
 * host, which is exactly what the in-editor script editor produces.
 */
export interface ContentScript {
  id: string;
  name: string;
  description: string;
  source: string;
}

export const DEMO_SCRIPTS: ContentScript[] = [
  {
    id: 'script:orbit',
    name: 'Orbit',
    description: 'Moves the entity in a circle around its parent origin.',
    source: `// Orbit — circles around the parent origin
const defaults = {
  radius: 6.0,
  speed: 0.55,
  height: 3.2,
  wobble: 0.6,
};

let t = 0;

function onStart(ctx) {
  t = ctx.random() * Math.PI * 2;
}

function onUpdate(dt, ctx) {
  t += dt * ctx.speed;
  ctx.transform.position.set(
    Math.cos(t) * ctx.radius,
    ctx.height + Math.sin(t * 1.7) * ctx.wobble,
    Math.sin(t) * ctx.radius
  );
}
`,
  },
  {
    id: 'script:bob',
    name: 'Bob & Spin',
    description: 'Gentle vertical bobbing plus a constant Y spin.',
    source: `// Bob & Spin
const defaults = {
  amplitude: 0.28,
  speed: 1.7,
  spin: 22,
};

let baseY = 0;
let t = 0;

function onStart(ctx) {
  baseY = ctx.transform.position.y;
}

function onUpdate(dt, ctx) {
  t += dt * ctx.speed;
  ctx.transform.position.y = baseY + Math.sin(t) * ctx.amplitude;
  const yaw = ctx.transform.rotation.toEuler(new Ast.Vec3()).y;
  ctx.transform.rotation.copy(
    Ast.Quat.fromEuler(0, yaw + (ctx.spin * Math.PI / 180) * dt, 0)
  );
}
`,
  },
  {
    id: 'script:crane',
    name: 'Crane Arm',
    description: 'Sine-driven two-joint robotic arm animation.',
    source: `// Crane Arm — drives this joint and its first child joint
const defaults = {
  speed: 0.42,
  swing: 0.85,
  reach: 0.55,
  phase: 0,
};

let t = 0;

function onUpdate(dt, ctx) {
  t += dt * ctx.speed;
  const yaw = Math.sin(t + ctx.phase) * ctx.swing;
  ctx.transform.rotation.copy(Ast.Quat.fromEuler(0, yaw, 0));

  const children = ctx.world.getChildren(ctx.entity);
  if (children.length === 0) return;
  const child = ctx.world.getTransform(children[0]);
  if (!child) return;
  child.rotation.copy(Ast.Quat.fromEuler(0, 0, Math.sin(t * 1.6 + 0.9) * ctx.reach));
  child.markDirty();
}
`,
  },
  {
    id: 'script:pulse',
    name: 'Pulse',
    description: 'Scales the entity up and down to fake a breathing energy core.',
    source: `// Pulse
const defaults = {
  speed: 2.6,
  min: 0.86,
  max: 1.16,
};

let t = 0;

function onUpdate(dt, ctx) {
  t += dt * ctx.speed;
  const k = 0.5 + 0.5 * Math.sin(t);
  const s = ctx.min + (ctx.max - ctx.min) * k;
  ctx.transform.scale.set(s, s, s);
}
`,
  },
  {
    id: 'script:flicker',
    name: 'Light Flicker',
    description: 'Noisy intensity variation for a worn industrial light.',
    source: `// Light Flicker
const defaults = {
  base: 34,
  amount: 0.45,
  speed: 12,
};

let timer = 0;
let value = 1;

function onUpdate(dt, ctx) {
  timer -= dt;
  if (timer <= 0) {
    timer = 1 / Math.max(ctx.speed, 0.01) * (0.4 + Math.random());
    value = 1 - Math.random() * ctx.amount;
  }
  const light = ctx.world.getRaw(ctx.entity, 'PointLight');
  if (light) light.intensity = ctx.base * value;
}
`,
  },
  {
    id: 'script:turret',
    name: 'Tracking Turret',
    description: 'Aim at the player-controlled beacon when it is close enough.',
    source: `// Tracking Turret — yaw/pitch toward a named target entity
const defaults = {
  targetName: 'Beacon',
  range: 30,
  turnSpeed: 2.2,
  pitchMin: -35,
  pitchMax: 12,
};

let target = null;
let yaw = 0;
let pitch = 0;

function onStart(ctx) {
  target = ctx.find(ctx.targetName);
}

function onUpdate(dt, ctx) {
  if (!target || !ctx.world.isAlive(target)) {
    target = ctx.find(ctx.targetName);
    return;
  }
  const self = ctx.transform.getWorldPosition();
  const other = ctx.world.getTransform(target);
  if (!other) return;
  const to = other.getWorldPosition().sub(self);
  if (to.length() > ctx.range) return;

  const desiredYaw = Math.atan2(-to.x, -to.z);
  const desiredPitch = Math.atan2(to.y, Math.hypot(to.x, to.z));

  let dy = desiredYaw - yaw;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  yaw += dy * Math.min(1, dt * ctx.turnSpeed);

  const minP = ctx.pitchMin * Math.PI / 180;
  const maxP = ctx.pitchMax * Math.PI / 180;
  pitch += (Math.max(minP, Math.min(maxP, desiredPitch)) - pitch) * Math.min(1, dt * ctx.turnSpeed);

  ctx.transform.rotation.copy(Ast.Quat.fromEuler(pitch, yaw, 0));
  ctx.transform.markDirty();
}
`,
  },
  {
    id: 'script:beacon',
    name: 'Beacon Controller',
    description: 'WASD flight for the demo beacon, camera-relative to the world axes.',
    source: `// Beacon Controller — fly with WASD / QE while in play mode
const defaults = {
  speed: 7.5,
  boost: 2.2,
  hover: 2.6,
};

const velocity = new Ast.Vec3();

function onStart(ctx) {
  ctx.transform.position.y = ctx.hover;
}

function onUpdate(dt, ctx) {
  const input = ctx.input;
  const boost = input.action('sprint') ? ctx.boost : 1;
  const wish = new Ast.Vec3(
    input.axis('left', 'right'),
    input.axis('down', 'up'),
    input.axis('back', 'forward')
  );
  if (wish.lengthSq() > 0) {
    wish.normalize().scale(ctx.speed * boost);
  }
  velocity.lerp(wish, Math.min(1, dt * 8));
  ctx.transform.position.addScaled(velocity, dt);

  const t = ctx.time.elapsed;
  ctx.transform.position.y = Math.max(0.6, ctx.transform.position.y + Math.sin(t * 2.1) * dt * 0.4);

  // bank into the direction of travel
  const bank = -velocity.x * 0.03;
  const tilt = -velocity.z * 0.03;
  ctx.transform.rotation.copy(Ast.Quat.fromEuler(tilt, Math.sin(t * 0.5) * 0.2, bank));

  const light = ctx.world.getRaw(ctx.entity, 'PointLight');
  if (light) light.intensity = 18 + velocity.length() * 1.5;
  ctx.transform.markDirty();
}
`,
  },
];
