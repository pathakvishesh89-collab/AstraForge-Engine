import {
  AABB,
  EPSILON,
  Mat4,
  Quat,
  Ray,
  Vec3,
  clamp,
} from '@astra/math';
import {
  defineComponent,
  log,
  updateWorldTransforms,
  type Entity,
  type Transform,
  type World,
} from '@astra/core';

// ---------------------------------------------------------------- components

export type BodyType = 'dynamic' | 'static' | 'kinematic';

export interface RigidBodyComponent {
  type: BodyType;
  mass: number;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  gravityScale: number;
  useGravity: boolean;
  continuous: boolean;
}

export const RigidBody = defineComponent<RigidBodyComponent>(
  'RigidBody',
  {
    type: {
      type: 'enum',
      default: 'dynamic',
      label: 'Body Type',
      options: [
        { value: 'dynamic', label: 'Dynamic' },
        { value: 'static', label: 'Static' },
        { value: 'kinematic', label: 'Kinematic' },
      ],
    },
    mass: { type: 'number', default: 1, min: 0.001, max: 10000, step: 0.1, label: 'Mass (kg)' },
    friction: { type: 'number', default: 0.55, min: 0, max: 2, step: 0.01, label: 'Friction' },
    restitution: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Restitution' },
    linearDamping: { type: 'number', default: 0.03, min: 0, max: 5, step: 0.01, label: 'Linear Damping' },
    angularDamping: { type: 'number', default: 0.08, min: 0, max: 5, step: 0.01, label: 'Angular Damping' },
    gravityScale: { type: 'number', default: 1, min: 0, max: 5, step: 0.05, label: 'Gravity Scale' },
    useGravity: { type: 'boolean', default: true, label: 'Use Gravity' },
    continuous: { type: 'boolean', default: false, label: 'Continuous' },
  },
  { label: 'Rigid Body' },
);

export interface BoxColliderComponent {
  size: Vec3;
  offset: Vec3;
}

export const BoxCollider = defineComponent<BoxColliderComponent>(
  'BoxCollider',
  {
    size: { type: 'vec3', default: [1, 1, 1], label: 'Size' },
    offset: { type: 'vec3', default: [0, 0, 0], label: 'Offset' },
  },
  { label: 'Box Collider' },
);

export interface SphereColliderComponent {
  radius: number;
  offset: Vec3;
}

export const SphereCollider = defineComponent<SphereColliderComponent>(
  'SphereCollider',
  {
    radius: { type: 'number', default: 0.5, min: 0.01, max: 500, step: 0.01, label: 'Radius' },
    offset: { type: 'vec3', default: [0, 0, 0], label: 'Offset' },
  },
  { label: 'Sphere Collider' },
);

export interface CapsuleColliderComponent {
  radius: number;
  height: number;
  offset: Vec3;
}

export const CapsuleCollider = defineComponent<CapsuleColliderComponent>(
  'CapsuleCollider',
  {
    radius: { type: 'number', default: 0.35, min: 0.01, max: 100, step: 0.01, label: 'Radius' },
    height: { type: 'number', default: 1.2, min: 0.02, max: 200, step: 0.01, label: 'Height' },
    offset: { type: 'vec3', default: [0, 0, 0], label: 'Offset' },
  },
  { label: 'Capsule Collider' },
);

// -------------------------------------------------------------------- shapes

type Shape =
  | { type: 'box'; half: Vec3 }
  | { type: 'sphere'; radius: number }
  | { type: 'plane'; normal: Vec3 };

interface Body {
  entity: Entity;
  type: BodyType;
  shape: Shape;
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
  angularVelocity: Vec3;
  invMass: number;
  invInertiaLocal: Vec3;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  gravityScale: number;
  useGravity: boolean;
  sleeping: boolean;
  sleepTimer: number;
  bounds: AABB;
  aabbMinX: number;
  aabbMaxX: number;
  componentKey: string;
}

interface ContactPoint {
  point: Vec3;
  penetration: number;
}

interface Manifold {
  a: Body;
  b: Body;
  normal: Vec3;
  points: ContactPoint[];
  friction: number;
  restitution: number;
}

const ZERO = new Vec3();
const WORLD_UP = new Vec3(0, 1, 0);
const boxAxesScratch: Vec3[] = [new Vec3(), new Vec3(), new Vec3()];

function boxAxes(q: Quat, out: Vec3[]): Vec3[] {
  out[0].set(1, 0, 0).applyQuat(q);
  out[1].set(0, 1, 0).applyQuat(q);
  out[2].set(0, 0, 1).applyQuat(q);
  return out;
}

function boxSupport(box: { position: Vec3; rotation: Quat; half: Vec3 }, dir: Vec3): Vec3 {
  const local = dir.clone().applyQuat(box.rotation.clone().invert());
  const sx = local.x >= 0 ? box.half.x : -box.half.x;
  const sy = local.y >= 0 ? box.half.y : -box.half.y;
  const sz = local.z >= 0 ? box.half.z : -box.half.z;
  const p = new Vec3(sx, sy, sz).applyQuat(box.rotation);
  return p.add(box.position);
}

function boxCorners(box: { position: Vec3; rotation: Quat; half: Vec3 }): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const p = new Vec3(
      i & 1 ? box.half.x : -box.half.x,
      i & 2 ? box.half.y : -box.half.y,
      i & 4 ? box.half.z : -box.half.z,
    );
    p.applyQuat(box.rotation).add(box.position);
    out.push(p);
  }
  return out;
}

function transformToLocal(p: Vec3, center: Vec3, rotation: Quat): Vec3 {
  return p.clone().sub(center).applyQuat(rotation.clone().invert());
}

function boxRadiusAlong(half: Vec3, axes: Vec3[], axis: Vec3): number {
  return (
    Math.abs(axis.dot(axes[0])) * half.x +
    Math.abs(axis.dot(axes[1])) * half.y +
    Math.abs(axis.dot(axes[2])) * half.z
  );
}

// ------------------------------------------------------------------ collision

function collideSphereSphere(a: Body, b: Body, out: Manifold): boolean {
  const ra = (a.shape as any).radius as number;
  const rb = (b.shape as any).radius as number;
  const delta = b.position.clone().sub(a.position);
  const dist = delta.length();
  const sum = ra + rb;
  if (dist >= sum) return false;
  const normal = dist > EPSILON ? delta.clone().scale(1 / dist) : new Vec3(0, 1, 0);
  const penetration = sum - dist;
  const point = a.position.clone().addScaled(normal, ra - penetration * 0.5);
  out.a = a;
  out.b = b;
  out.normal = normal;
  out.points = [{ point, penetration }];
  return true;
}

function collideSphereBox(sphereBody: Body, boxBody: Body, out: Manifold, sphereIsA: boolean): boolean {
  const radius = (sphereBody.shape as any).radius as number;
  const boxSize = (boxBody.shape as any).half as Vec3;
  const local = transformToLocal(sphereBody.position, boxBody.position, boxBody.rotation);
  const clamped = new Vec3(
    clamp(local.x, -boxSize.x, boxSize.x),
    clamp(local.y, -boxSize.y, boxSize.y),
    clamp(local.z, -boxSize.z, boxSize.z),
  );
  const deltaLocal = local.clone().sub(clamped);
  let distLocal = deltaLocal.length();
  let normalLocal: Vec3;
  let penetration: number;
  if (distLocal > EPSILON) {
    normalLocal = deltaLocal.scale(1 / distLocal);
    penetration = radius - distLocal;
  } else {
    // sphere centre inside the box: push out along the closest face
    const dx = boxSize.x - Math.abs(local.x);
    const dy = boxSize.y - Math.abs(local.y);
    const dz = boxSize.z - Math.abs(local.z);
    if (dx < dy && dx < dz) {
      normalLocal = new Vec3(Math.sign(local.x) || 1, 0, 0);
      penetration = radius + dx;
    } else if (dy < dz) {
      normalLocal = new Vec3(0, Math.sign(local.y) || 1, 0);
      penetration = radius + dy;
    } else {
      normalLocal = new Vec3(0, 0, Math.sign(local.z) || 1);
      penetration = radius + dz;
    }
    distLocal = 0;
  }
  if (penetration <= 0) return false;

  const normal = normalLocal.applyQuat(boxBody.rotation);
  const pointLocal = clamped.clone().addScaled(normalLocal, boxSize.length() * 0 + 0);
  const point = pointLocal.applyQuat(boxBody.rotation).add(boxBody.position);
  // The manifold normal must point from body A to body B, so a sphere in
  // slot A gets the box->sphere direction flipped.
  const flip = sphereIsA;
  out.a = sphereIsA ? sphereBody : boxBody;
  out.b = sphereIsA ? boxBody : sphereBody;
  out.normal = flip ? normal.clone().negate() : normal;
  out.points = [{ point, penetration }];
  return true;
}

function collideSpherePlane(sphereBody: Body, planeBody: Body, out: Manifold, sphereIsA: boolean): boolean {
  const radius = (sphereBody.shape as any).radius as number;
  const normal = (planeBody.shape as any).normal as Vec3;
  const dist = sphereBody.position.clone().sub(planeBody.position).dot(normal);
  const penetration = radius - dist;
  if (penetration <= 0) return false;
  const point = sphereBody.position.clone().addScaled(normal, -dist);
  out.a = sphereIsA ? sphereBody : planeBody;
  out.b = sphereIsA ? planeBody : sphereBody;
  out.normal = sphereIsA ? normal.clone().negate() : normal.clone();
  out.points = [{ point, penetration }];
  return true;
}

function collideBoxPlane(boxBody: Body, planeBody: Body, out: Manifold, boxIsA: boolean): boolean {
  const normal = (planeBody.shape as any).normal as Vec3;
  const half = (boxBody.shape as any).half as Vec3;
  const corners = boxCorners({ position: boxBody.position, rotation: boxBody.rotation, half });
  const points: ContactPoint[] = [];
  for (const corner of corners) {
    const dist = corner.clone().sub(planeBody.position).dot(normal);
    if (dist < 0) points.push({ point: corner.clone().addScaled(normal, -dist * 0.5), penetration: -dist });
  }
  if (points.length === 0) return false;
  out.a = boxIsA ? boxBody : planeBody;
  out.b = boxIsA ? planeBody : boxBody;
  out.normal = boxIsA ? normal.clone().negate() : normal.clone();
  out.points = points;
  return true;
}

function collideBoxBox(a: Body, b: Body, out: Manifold): boolean {
  const halfA = (a.shape as any).half as Vec3;
  const halfB = (b.shape as any).half as Vec3;
  const axesA = boxAxes(a.rotation, [new Vec3(), new Vec3(), new Vec3()]);
  const axesB = boxAxes(b.rotation, [new Vec3(), new Vec3(), new Vec3()]);
  const toB = b.position.clone().sub(a.position);

  let bestOverlap = Infinity;
  let bestAxis = new Vec3();
  let bestSource: 'a' | 'b' | 'edge' = 'a';

  const testAxis = (axis: Vec3, source: 'a' | 'b' | 'edge') => {
    const len = axis.length();
    if (len < 1e-6) return true;
    axis.scale(1 / len);
    const ra = boxRadiusAlong(halfA, axesA, axis);
    const rb = boxRadiusAlong(halfB, axesB, axis);
    const dist = Math.abs(toB.dot(axis));
    const overlap = ra + rb - dist;
    if (overlap <= 0) return false;
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      bestAxis = axis.clone();
      bestSource = source;
    }
    return true;
  };

  for (let i = 0; i < 3; i++) if (!testAxis(axesA[i].clone(), 'a')) return false;
  for (let i = 0; i < 3; i++) if (!testAxis(axesB[i].clone(), 'b')) return false;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const axis = axesA[i].clone().cross(axesB[j]);
      if (axis.length() < 1e-4) continue;
      if (!testAxis(axis, 'edge')) return false;
    }
  }

  if (!Number.isFinite(bestOverlap)) return false;
  if (bestAxis.dot(toB) < 0) bestAxis.negate();

  const sourceKind = bestSource as string;
  const referenceIsA = sourceKind !== 'b';
  const ref = referenceIsA ? a : b;
  const inc = referenceIsA ? b : a;
  const refHalf = referenceIsA ? halfA : halfB;
  const normal = bestAxis.clone();

  const points: ContactPoint[] = [];

  if (sourceKind !== 'edge') {
    // vertex-in-reference-box manifold
    const incCorners = boxCorners({
      position: inc.position,
      rotation: inc.rotation,
      half: referenceIsA ? halfB : halfA,
    });
    for (const corner of incCorners) {
      const local = transformToLocal(corner, ref.position, ref.rotation);
      const margin = 0.012;
      if (
        Math.abs(local.x) <= refHalf.x + margin &&
        Math.abs(local.y) <= refHalf.y + margin &&
        Math.abs(local.z) <= refHalf.z + margin
      ) {
        const depth = bestOverlap;
        if (depth > 0) points.push({ point: corner.clone(), penetration: depth });
      }
    }
  }

  if (points.length === 0) {
    // edge / degenerate case: use the support points along the contact normal
    const boxA = { position: a.position, rotation: a.rotation, half: halfA };
    const boxB = { position: b.position, rotation: b.rotation, half: halfB };
    const pa = boxSupport(boxA, bestAxis);
    const pb = boxSupport(boxB, bestAxis.clone().negate());
    const point = pa.clone().add(pb).scale(0.5);
    points.push({ point, penetration: bestOverlap });
  }

  // Cap the manifold to four points, the solver does not benefit from more.
  if (points.length > 4) points.length = 4;

  out.a = a;
  out.b = b;
  out.normal = normal;
  out.points = points;
  return true;
}

function collide(a: Body, b: Body): Manifold | null {
  const out: Manifold = {
    a,
    b,
    normal: new Vec3(),
    points: [],
    friction: Math.sqrt(a.friction * b.friction),
    restitution: Math.max(a.restitution, b.restitution),
  };
  const ta = a.shape.type;
  const tb = b.shape.type;

  let hit = false;
  if (ta === 'sphere' && tb === 'sphere') hit = collideSphereSphere(a, b, out);
  else if (ta === 'sphere' && tb === 'box') hit = collideSphereBox(a, b, out, true);
  else if (ta === 'box' && tb === 'sphere') hit = collideSphereBox(b, a, out, false);
  else if (ta === 'sphere' && tb === 'plane') hit = collideSpherePlane(a, b, out, true);
  else if (ta === 'plane' && tb === 'sphere') hit = collideSpherePlane(b, a, out, false);
  else if (ta === 'box' && tb === 'plane') hit = collideBoxPlane(a, b, out, true);
  else if (ta === 'plane' && tb === 'box') hit = collideBoxPlane(b, a, out, false);
  else if (ta === 'box' && tb === 'box') hit = collideBoxBox(a, b, out);
  else return null;

  if (!hit || out.points.length === 0) return null;
  return out;
}

// -------------------------------------------------------------------- solver

function applyInvInertia(body: Body, v: Vec3): Vec3 {
  if (body.type !== 'dynamic') return new Vec3();
  const local = v.clone().applyQuat(body.rotation.clone().invert());
  local.set(
    local.x * body.invInertiaLocal.x,
    local.y * body.invInertiaLocal.y,
    local.z * body.invInertiaLocal.z,
  );
  return local.applyQuat(body.rotation);
}

function updateBounds(body: Body): void {
  if (body.shape.type === 'box') {
    const half = body.shape.half;
    const axes = boxAxes(body.rotation, boxAxesScratch);
    const ex = Math.abs(axes[0].x) * half.x + Math.abs(axes[1].x) * half.y + Math.abs(axes[2].x) * half.z;
    const ey = Math.abs(axes[0].y) * half.x + Math.abs(axes[1].y) * half.y + Math.abs(axes[2].y) * half.z;
    const ez = Math.abs(axes[0].z) * half.x + Math.abs(axes[1].z) * half.y + Math.abs(axes[2].z) * half.z;
    body.bounds.min.set(body.position.x - ex, body.position.y - ey, body.position.z - ez);
    body.bounds.max.set(body.position.x + ex, body.position.y + ey, body.position.z + ez);
  } else if (body.shape.type === 'sphere') {
    const r = body.shape.radius;
    body.bounds.min.set(body.position.x - r, body.position.y - r, body.position.z - r);
    body.bounds.max.set(body.position.x + r, body.position.y + r, body.position.z + r);
  } else {
    body.bounds.makeEmpty();
  }
  body.aabbMinX = body.bounds.min.x;
  body.aabbMaxX = body.bounds.max.x;
}

export interface RaycastHit {
  entity: Entity;
  point: Vec3;
  normal: Vec3;
  distance: number;
}

export class PhysicsWorld {
  bodies = new Map<Entity, Body>();
  gravity = new Vec3(0, -19.62, 0);
  iterationCount = 8;
  allowSleep = true;
  sleepThreshold = 0.12;
  sleepDelay = 0.6;
  private keyOf = new Map<Entity, string>();
  private lastContacts = 0;

  get bodyCount(): number {
    return this.bodies.size;
  }

  get contactCount(): number {
    return this.lastContacts;
  }

  /** Create/refresh body definitions from the ECS world. */
  sync(world: World): void {
    // Bodies are seeded from world-space transforms, so the matrix cache has to
    // be current even for entities created earlier in the same frame.
    updateWorldTransforms(world);
    const seen = new Set<Entity>();
    for (const entity of world.query(RigidBody)) {
      const rb = world.get(entity, RigidBody)!;
      const transform = world.getTransform(entity);
      if (!transform) continue;
      seen.add(entity);

      let shape: Shape | null = null;
      const box = world.get(entity, BoxCollider);
      const sphere = world.get(entity, SphereCollider);
      const capsule = world.get(entity, CapsuleCollider);
      if (box) {
        shape = { type: 'box', half: new Vec3(box.size.x * 0.5, box.size.y * 0.5, box.size.z * 0.5) };
      } else if (sphere) {
        shape = { type: 'sphere', radius: sphere.radius };
      } else if (capsule) {
        // v1 approximates capsules with their bounding sphere for stability
        shape = { type: 'sphere', radius: Math.max(capsule.radius, capsule.height * 0.5) };
      } else if (rb.type === 'static') {
        shape = { type: 'plane', normal: new Vec3(0, 1, 0) };
      }
      if (!shape) continue;

      const worldScale = transform.worldMatrix.getScale();
      if (shape.type === 'box') {
        shape.half.set(shape.half.x * Math.abs(worldScale.x), shape.half.y * Math.abs(worldScale.y), shape.half.z * Math.abs(worldScale.z));
      } else if (shape.type === 'sphere') {
        shape.radius *= Math.max(Math.abs(worldScale.x), Math.abs(worldScale.y), Math.abs(worldScale.z));
      }

      let body = this.bodies.get(entity);
      const key = `${rb.type}|${shape.type}|${JSON.stringify(shape)}`;
      if (!body) {
        body = {
          entity,
          type: rb.type,
          shape,
          position: new Vec3(),
          rotation: new Quat(),
          velocity: new Vec3(),
          angularVelocity: new Vec3(),
          invMass: 0,
          invInertiaLocal: new Vec3(),
          friction: rb.friction,
          restitution: rb.restitution,
          linearDamping: rb.linearDamping,
          angularDamping: rb.angularDamping,
          gravityScale: rb.gravityScale,
          useGravity: rb.useGravity,
          sleeping: rb.type === 'static',
          sleepTimer: 0,
          bounds: new AABB(),
          aabbMinX: 0,
          aabbMaxX: 0,
          componentKey: key,
        };
        body.position.copy(transform.getWorldPosition());
        body.rotation.copy(transform.getWorldRotation());
        this.bodies.set(entity, body);
      } else if (body.componentKey !== key) {
        body.shape = shape;
        body.componentKey = key;
      }

      body.type = rb.type;
      body.friction = rb.friction;
      body.restitution = rb.restitution;
      body.linearDamping = rb.linearDamping;
      body.angularDamping = rb.angularDamping;
      body.gravityScale = rb.gravityScale;
      body.useGravity = rb.useGravity;

      if (rb.type === 'dynamic') {
        body.invMass = 1 / Math.max(rb.mass, 1e-4);
        let i = new Vec3(1, 1, 1);
        if (shape.type === 'box') {
          const h = shape.half;
          i = new Vec3(
            (rb.mass / 3) * (h.y * h.y + h.z * h.z),
            (rb.mass / 3) * (h.x * h.x + h.z * h.z),
            (rb.mass / 3) * (h.x * h.x + h.y * h.y),
          );
        } else if (shape.type === 'sphere') {
          const inertia = 0.4 * rb.mass * shape.radius * shape.radius;
          i = new Vec3(inertia, inertia, inertia);
        }
        body.invInertiaLocal.set(
          i.x > 1e-6 ? 1 / i.x : 0,
          i.y > 1e-6 ? 1 / i.y : 0,
          i.z > 1e-6 ? 1 / i.z : 0,
        );
      } else {
        body.invMass = 0;
        body.invInertiaLocal.set(0, 0, 0);
      }

      if (rb.type !== 'dynamic') {
        // static/kinematic bodies are driven by their transform
        body.position.copy(transform.getWorldPosition());
        body.rotation.copy(transform.getWorldRotation());
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.sleeping = true;
      } else if (body.sleeping && body.sleepTimer === 0) {
        // body was re-enabled by the editor, wake it up
        body.sleeping = false;
      }
      updateBounds(body);
      this.keyOf.set(entity, key);
    }

    for (const entity of [...this.bodies.keys()]) {
      if (!seen.has(entity) || !world.isAlive(entity)) {
        this.bodies.delete(entity);
        this.keyOf.delete(entity);
      }
    }
  }

  private generateContacts(): Manifold[] {
    const list: Manifold[] = [];
    const bodies = [...this.bodies.values()].filter((b) => b.shape.type !== 'plane');
    const planes = [...this.bodies.values()].filter((b) => b.shape.type === 'plane');

    const sorted = bodies.slice().sort((a, b) => a.aabbMinX - b.aabbMinX);
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        if (b.aabbMinX > a.aabbMaxX) break;
        if (a.type === 'static' && b.type === 'static') continue;
        if (a.type === 'kinematic' && b.type === 'kinematic') continue;
        if (a.sleeping && b.sleeping) continue;
        if (!a.bounds.intersectsBox(b.bounds)) continue;
        const manifold = collide(a, b);
        if (manifold) list.push(manifold);
      }
    }

    for (const plane of planes) {
      for (const body of bodies) {
        if (!body.bounds.intersectsBox(new AABB(
          new Vec3(body.bounds.min.x, -1e9, body.bounds.min.z),
          new Vec3(body.bounds.max.x, 1e9, body.bounds.max.z),
        ))) continue;
        const manifold = collide(plane, body);
        if (manifold) list.push(manifold);
      }
    }
    return list;
  }

  private solve(manifolds: Manifold[], dt: number): void {
    const slop = 0.004;
    const percent = 0.42;

    for (let iteration = 0; iteration < this.iterationCount; iteration++) {
      for (const m of manifolds) {
        const a = m.a;
        const b = m.b;
        if (a.invMass === 0 && b.invMass === 0) continue;

        for (const contact of m.points) {
          const rA = contact.point.clone().sub(a.position);
          const rB = contact.point.clone().sub(b.position);
          const rv = b.velocity
            .clone()
            .add(b.angularVelocity.clone().cross(rB))
            .sub(a.velocity)
            .sub(a.angularVelocity.clone().cross(rA));
          const vn = rv.dot(m.normal);
          if (vn > 0) continue;

          const restitution = vn < -1.1 ? m.restitution : 0;
          const raCrossN = rA.clone().cross(m.normal);
          const rbCrossN = rB.clone().cross(m.normal);
          const denominator =
            a.invMass +
            b.invMass +
            applyInvInertia(a, raCrossN).cross(rA).dot(m.normal) +
            applyInvInertia(b, rbCrossN).cross(rB).dot(m.normal);

          if (denominator < 1e-9) continue;
          const jn = (-(1 + restitution) * vn) / denominator;
          const impulse = m.normal.clone().scale(jn);

          if (a.invMass > 0) {
            a.velocity.addScaled(impulse, -a.invMass);
            a.angularVelocity.add(applyInvInertia(a, rA.clone().cross(impulse)).negate());
          }
          if (b.invMass > 0) {
            b.velocity.addScaled(impulse, b.invMass);
            b.angularVelocity.add(applyInvInertia(b, rB.clone().cross(impulse)));
          }

          // friction
          const rv2 = b.velocity
            .clone()
            .add(b.angularVelocity.clone().cross(rB))
            .sub(a.velocity)
            .sub(a.angularVelocity.clone().cross(rA));
          const tangent = rv2.clone().addScaled(m.normal, -rv2.dot(m.normal));
          const tangentLen = tangent.length();
          if (tangentLen > 1e-5) {
            tangent.scale(1 / tangentLen);
            const raCrossT = rA.clone().cross(tangent);
            const rbCrossT = rB.clone().cross(tangent);
            const denomT =
              a.invMass +
              b.invMass +
              applyInvInertia(a, raCrossT).cross(rA).dot(tangent) +
              applyInvInertia(b, rbCrossT).cross(rB).dot(tangent);
            if (denomT > 1e-9) {
              let jt = -rv2.dot(tangent) / denomT;
              const maxFriction = Math.abs(jn) * m.friction;
              jt = clamp(jt, -maxFriction, maxFriction);
              const frictionImpulse = tangent.scale(jt);
              if (a.invMass > 0) {
                a.velocity.addScaled(frictionImpulse, -a.invMass);
                a.angularVelocity.add(applyInvInertia(a, rA.clone().cross(frictionImpulse)).negate());
              }
              if (b.invMass > 0) {
                b.velocity.addScaled(frictionImpulse, b.invMass);
                b.angularVelocity.add(applyInvInertia(b, rB.clone().cross(frictionImpulse)));
              }
            }
          }
        }
      }
    }

    // positional correction (linear only) to stop slow sinking
    for (const m of manifolds) {
      const a = m.a;
      const b = m.b;
      const invSum = a.invMass + b.invMass;
      if (invSum < 1e-9) continue;
      let maxPenetration = 0;
      for (const p of m.points) maxPenetration = Math.max(maxPenetration, p.penetration);
      const correction = Math.max(maxPenetration - slop, 0) * percent;
      if (correction <= 0) continue;
      const c = m.normal.clone().scale(correction / invSum);
      if (a.invMass > 0) a.position.addScaled(c, -a.invMass);
      if (b.invMass > 0) b.position.addScaled(c, b.invMass);
    }
    void dt;
  }

  step(world: World, dt: number): void {
    this.sync(world);
    this.gravity.copy(world.settings.gravity);
    this.lastContacts = 0;
    if (dt <= 0) return;

    for (const body of this.bodies.values()) {
      if (body.type !== 'dynamic' || body.sleeping) continue;
      if (body.useGravity) {
        body.velocity.addScaled(this.gravity, body.gravityScale * dt);
      }
      body.velocity.scale(Math.max(0, 1 - body.linearDamping * dt * 60 * 0.016));
      body.angularVelocity.scale(Math.max(0, 1 - body.angularDamping * dt * 60 * 0.016));
    }

    const manifolds = this.generateContacts();
    this.lastContacts = manifolds.reduce((sum, m) => sum + m.points.length, 0);

    // wake sleeping bodies touched by moving ones
    for (const m of manifolds) {
      const aAwake = m.a.type === 'dynamic' && !m.a.sleeping;
      const bAwake = m.b.type === 'dynamic' && !m.b.sleeping;
      if (aAwake && m.b.sleeping && m.b.type === 'dynamic') this.wake(m.b);
      if (bAwake && m.a.sleeping && m.a.type === 'dynamic') this.wake(m.a);
    }

    this.solve(manifolds, dt);

    for (const body of this.bodies.values()) {
      if (body.type !== 'dynamic' || body.sleeping) continue;
      body.position.addScaled(body.velocity, dt);
      const w = body.angularVelocity;
      const angle = w.length();
      if (angle > 1e-6) {
        const dq = Quat.fromAxisAngle(w.clone().scale(1 / angle), angle * dt);
        body.rotation.premultiply(dq).normalize();
      }

      if (this.allowSleep) {
        const speed = body.velocity.lengthSq() + body.angularVelocity.lengthSq() * 0.25;
        if (speed < this.sleepThreshold * this.sleepThreshold) {
          body.sleepTimer += dt;
          if (body.sleepTimer > this.sleepDelay) {
            body.sleeping = true;
            body.velocity.set(0, 0, 0);
            body.angularVelocity.set(0, 0, 0);
          }
        } else {
          body.sleepTimer = 0;
        }
      }

      if (!body.position.isFinite() || !body.rotation.isFinite()) {
        log.warn('Non-finite body transform detected, resetting velocities', 'physics');
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
      }
      updateBounds(body);
    }

    this.writeBack(world);
  }

  private wake(body: Body): void {
    body.sleeping = false;
    body.sleepTimer = 0;
  }

  private writeBack(world: World): void {
    for (const body of this.bodies.values()) {
      if (body.type !== 'dynamic') continue;
      const transform = world.getTransform(body.entity);
      if (!transform) continue;
      if (body.sleeping) continue;
      transform.position.copy(body.position);
      transform.rotation.copy(body.rotation);
      transform.markDirty();
    }
  }

  /** Push a transform-driven body's new pose into the simulation. */
  syncKinematic(entity: Entity, world: World): void {
    const body = this.bodies.get(entity);
    const transform = world.getTransform(entity);
    if (!body || !transform) return;
    body.position.copy(transform.getWorldPosition());
    body.rotation.copy(transform.getWorldRotation());
    updateBounds(body);
  }

  applyImpulse(entity: Entity, impulse: Vec3, point?: Vec3): void {
    const body = this.bodies.get(entity);
    if (!body || body.type !== 'dynamic') return;
    this.wake(body);
    body.velocity.addScaled(impulse, body.invMass);
    if (point) {
      const r = point.clone().sub(body.position);
      body.angularVelocity.add(applyInvInertia(body, r.cross(impulse)));
    }
  }

  raycast(origin: Vec3, direction: Vec3, maxDistance = 1000, ignore?: Entity): RaycastHit | null {
    const dir = direction.clone().normalize();
    const ray = new Ray(origin, dir);
    let best: RaycastHit | null = null;

    for (const body of this.bodies.values()) {
      if (body.entity === ignore) continue;
      if (body.shape.type === 'plane') continue; // handled by the ECS scene, not picking
      let hit: { distance: number; point: Vec3; normal: Vec3 } | null = null;

      if (body.shape.type === 'sphere') {
        hit = ray.intersectSphere(body.position, body.shape.radius);
      } else {
        const inv = Mat4.compose(body.position, body.rotation, new Vec3(1, 1, 1)).invert();
        const localOrigin = origin.clone().applyMat4(inv.m);
        const localDir = dir.clone().applyMat4(inv.m);
        const box = new AABB(body.shape.half.clone().negate(), body.shape.half.clone());
        const distance = box.intersectRay(localOrigin, localDir);
        if (distance >= 0) {
          const lp = localOrigin.clone().addScaled(localDir, distance);
          const wp = lp.clone().applyMat4(Mat4.compose(body.position, body.rotation, new Vec3(1, 1, 1)).m);
          const rel = new Vec3(
            Math.abs(lp.x) >= body.shape.half.x - 1e-4 ? Math.sign(lp.x) : 0,
            Math.abs(lp.y) >= body.shape.half.y - 1e-4 ? Math.sign(lp.y) : 0,
            Math.abs(lp.z) >= body.shape.half.z - 1e-4 ? Math.sign(lp.z) : 0,
          );
          hit = { distance: wp.distanceTo(origin), point: wp, normal: rel.applyQuat(body.rotation) };
        }
      }

      if (hit && hit.distance <= maxDistance) {
        if (!best || hit.distance < best.distance) {
          best = { entity: body.entity, point: hit.point, normal: hit.normal, distance: hit.distance };
        }
      }
    }
    return best;
  }

  /** Convenience used by gameplay scripts: is this entity resting on something? */
  isGrounded(entity: Entity, world: World): boolean {
    const transform = world.getTransform(entity);
    if (!transform) return false;
    const origin = transform.getWorldPosition();
    const hit = this.raycast(origin, new Vec3(0, -1, 0), 1.2, entity);
    return hit !== null;
  }

  reset(): void {
    this.bodies.clear();
    this.keyOf.clear();
    this.lastContacts = 0;
  }
}

void ZERO;
void WORLD_UP;
