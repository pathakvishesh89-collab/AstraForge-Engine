import { describe, expect, it } from 'vitest';
import {
  AABB,
  Color,
  Frustum,
  Mat4,
  Quat,
  Ray,
  Vec3,
  clamp,
  lerp,
  smoothstep,
} from '@astra/math';

const deg = (d: number) => (d * Math.PI) / 180;

describe('Vec3', () => {
  it('supports arithmetic and normalisation', () => {
    const a = new Vec3(1, 2, 3);
    const b = new Vec3(4, 5, 6);
    expect(a.clone().add(b).toArray()).toEqual([5, 7, 9]);
    expect(a.clone().sub(b).toArray()).toEqual([-3, -3, -3]);
    expect(Vec3.dot(a, b)).toBe(32);
    expect(a.clone().cross(b).toArray()).toEqual([-3, 6, -3]);
    expect(new Vec3(3, 0, 4).normalize().length()).toBeCloseTo(1, 6);
    expect(a.clone().addScaled(b, 2).toArray()).toEqual([9, 12, 15]);
    expect(a.distanceTo(b)).toBeCloseTo(Math.sqrt(27), 6);
  });

  it('clamps helpers correctly', () => {
    expect(clamp(11, 0, 10)).toBe(10);
    expect(lerp(0, 10, 0.25)).toBe(2.5);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 6);
  });
});

describe('Quaternion', () => {
  it('round-trips through Euler angles', () => {
    const q = Quat.fromAxisAngle(new Vec3(0, 1, 0), deg(75));
    const euler = q.toEulerDegrees();
    const again = Quat.fromEulerDegrees(euler.x, euler.y, euler.z);
    expect(again.angleTo(q)).toBeLessThan(1e-4);
  });

  it('composes YXZ order consistently', () => {
    const q = Quat.fromEulerDegrees(20, 40, 10);
    const m = Mat4.fromQuat(q);
    const v = new Vec3(1, 0, 0);
    expect(Vec3.distance(m.transformDirection(v, new Vec3()), q.rotateVec3(v))).toBeLessThan(1e-5);
  });

  it('multiplies in the documented order', () => {
    const qy = Quat.fromEulerDegrees(0, 90, 0);
    const qx = Quat.fromEulerDegrees(90, 0, 0);
    const combined = qy.clone().multiply(qx);
    const v = combined.rotateVec3(new Vec3(0, 0, -1));
    expect(v.length()).toBeCloseTo(1, 6);
    const euler = combined.toEulerDegrees();
    expect(euler.y).toBeCloseTo(90, 3);
    expect(euler.x).toBeCloseTo(90, 3);
  });
});

describe('Mat4', () => {
  it('inverts a composed transform', () => {
    const m = Mat4.compose(new Vec3(3, -2, 7), Quat.fromEulerDegrees(12, 34, -8), new Vec3(2, 0.5, 1.5));
    const p = new Vec3(1.5, -0.25, 4);
    const world = m.transformPoint(p, new Vec3());
    const back = m.clone().invert().transformPoint(world, new Vec3());
    expect(Vec3.distance(back, p)).toBeLessThan(1e-5);
  });

  it('projects a point into normalised device coordinates', () => {
    const proj = Mat4.perspective(deg(60), 16 / 9, 0.1, 1000);
    const ndc = proj.transformPoint4(new Vec3(0, 0, -10), new Vec3());
    expect(ndc.x).toBeCloseTo(0, 6);
    expect(ndc.y).toBeCloseTo(0, 6);
    expect(ndc.z).toBeGreaterThan(-1);
    expect(ndc.z).toBeLessThan(1);
  });

  it('looks at a target', () => {
    const view = Mat4.lookAt(new Vec3(0, 0, 5), new Vec3(0, 0, 0), new Vec3(0, 1, 0));
    const originInView = view.transformPoint(new Vec3(0, 0, 5), new Vec3());
    expect(originInView.length()).toBeLessThan(1e-6);
    const targetInView = view.transformPoint(new Vec3(0, 0, 0), new Vec3());
    expect(targetInView.z).toBeLessThan(0);
  });
});

describe('Ray casting', () => {
  it('hits an AABB from the front', () => {
    const box = new AABB(new Vec3(-1, -1, -1), new Vec3(1, 1, 1));
    const ray = new Ray(new Vec3(0, 0, 5), new Vec3(0, 0, -1));
    const hit = ray.intersectAABB(box);
    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeCloseTo(4, 5);
    expect(hit!.point.z).toBeCloseTo(1, 5);
  });

  it('misses when pointing away', () => {
    const box = new AABB(new Vec3(-1, -1, -1), new Vec3(1, 1, 1));
    expect(new Ray(new Vec3(0, 0, 5), new Vec3(0, 0, 1)).intersectAABB(box)).toBeNull();
  });

  it('intersects spheres', () => {
    const hit = new Ray(new Vec3(0, 0, 10), new Vec3(0, 0, -1)).intersectSphere(new Vec3(0, 0, 0), 2);
    expect(hit?.distance).toBeCloseTo(8, 5);
  });
});

describe('Frustum', () => {
  it('contains a point in front of the camera and rejects one behind', () => {
    const view = Mat4.lookAt(new Vec3(0, 0, 6), new Vec3(0, 0, 0), new Vec3(0, 1, 0));
    const proj = Mat4.perspective(deg(60), 1, 0.1, 100);
    const frustum = new Frustum().setFromMatrix(Mat4.multiply(proj, view));
    expect(frustum.containsPoint(new Vec3(0, 0, 0))).toBe(true);
    expect(frustum.containsPoint(new Vec3(0, 0, 20))).toBe(false);
  });
});

describe('Color', () => {
  it('round-trips sRGB hex values', () => {
    const c = Color.fromSrgbHex('#ff8a2b');
    expect(c.toHex()).toBe('#ff8a2b');
    expect(c.r).toBeGreaterThan(0.9);
  });

  it('converts to linear space deterministically', () => {
    const c = Color.fromSrgbHex('#808080');
    const linear = c.toLinearArray();
    expect(linear[0]).toBeCloseTo(0.2158, 3);
    expect(c.toHex()).toBe('#808080');
  });
});
