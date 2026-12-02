import { EPSILON, clamp01, lerp } from './constants';
import type { Quat } from './quat';
import type { Mat3 } from './mat3';

/**
 * 3D vector. Right handed, Y-up, forward = -Z (same convention as Unity/OpenGL).
 * Instance methods mutate; statics write into an optional `out` vector so hot loops
 * (physics, culling) stay allocation free.
 */
export class Vec3 {
  constructor(public x = 0, public y = 0, public z = 0) {}

  static zero(out = new Vec3()): Vec3 {
    return out.set(0, 0, 0);
  }
  static one(out = new Vec3()): Vec3 {
    return out.set(1, 1, 1);
  }
  static up(out = new Vec3()): Vec3 {
    return out.set(0, 1, 0);
  }
  static right(out = new Vec3()): Vec3 {
    return out.set(1, 0, 0);
  }
  /** Forward is -Z. */
  static forward(out = new Vec3()): Vec3 {
    return out.set(0, 0, -1);
  }
  static fromArray(a: ArrayLike<number>, offset = 0, out = new Vec3()): Vec3 {
    return out.set(a[offset], a[offset + 1], a[offset + 2]);
  }

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  setScalar(s: number): this {
    this.x = this.y = this.z = s;
    return this;
  }
  addScalar(s: number): this {
    this.x += s;
    this.y += s;
    this.z += s;
    return this;
  }
  copy(v: Vec3): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }
  clone(): Vec3 {
    return new Vec3(this.x, this.y, this.z);
  }
  add(v: Vec3): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }
  sub(v: Vec3): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }
  mul(v: Vec3): this {
    this.x *= v.x;
    this.y *= v.y;
    this.z *= v.z;
    return this;
  }
  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }
  addScaled(v: Vec3, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }
  dot(v: Vec3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  cross(v: Vec3): this {
    const { x, y, z } = this;
    this.x = y * v.z - z * v.y;
    this.y = z * v.x - x * v.z;
    this.z = x * v.y - y * v.x;
    return this;
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  length(): number {
    return Math.sqrt(this.lengthSq());
  }
  distanceTo(v: Vec3): number {
    return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
  }
  distanceToSq(v: Vec3): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  normalize(): this {
    const l = this.length();
    if (l > EPSILON) {
      const inv = 1 / l;
      this.x *= inv;
      this.y *= inv;
      this.z *= inv;
    }
    return this;
  }
  clampLength(max: number): this {
    const l = this.length();
    if (l > max && l > EPSILON) this.scale(max / l);
    return this;
  }
  lerp(v: Vec3, t: number): this {
    this.x = lerp(this.x, v.x, t);
    this.y = lerp(this.y, v.y, t);
    this.z = lerp(this.z, v.z, t);
    return this;
  }
  min(v: Vec3): this {
    this.x = Math.min(this.x, v.x);
    this.y = Math.min(this.y, v.y);
    this.z = Math.min(this.z, v.z);
    return this;
  }
  max(v: Vec3): this {
    this.x = Math.max(this.x, v.x);
    this.y = Math.max(this.y, v.y);
    this.z = Math.max(this.z, v.z);
    return this;
  }
  abs(): this {
    this.x = Math.abs(this.x);
    this.y = Math.abs(this.y);
    this.z = Math.abs(this.z);
    return this;
  }
  floor(): this {
    this.x = Math.floor(this.x);
    this.y = Math.floor(this.y);
    this.z = Math.floor(this.z);
    return this;
  }
  equals(v: Vec3, eps = EPSILON): boolean {
    return (
      Math.abs(this.x - v.x) <= eps &&
      Math.abs(this.y - v.y) <= eps &&
      Math.abs(this.z - v.z) <= eps
    );
  }
  isFinite(): boolean {
    return Number.isFinite(this.x) && Number.isFinite(this.y) && Number.isFinite(this.z);
  }
  toArray(out: number[] | Float32Array = [], offset = 0): number[] | Float32Array {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    return out;
  }
  /** Transform as a position by an affine 4x4 (column-major). */
  applyMat4(m: ArrayLike<number>): this {
    const { x, y, z } = this;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    this.x = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    this.y = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    this.z = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
    return this;
  }
  /** Transform as a direction (ignores translation). */
  applyMat3(m: Mat3): this {
    const { x, y, z } = this;
    this.x = m.m[0] * x + m.m[3] * y + m.m[6] * z;
    this.y = m.m[1] * x + m.m[4] * y + m.m[7] * z;
    this.z = m.m[2] * x + m.m[5] * y + m.m[8] * z;
    return this;
  }
  applyQuat(q: Quat): this {
    const { x, y, z } = this;
    const ix = q.w * x + q.y * z - q.z * y;
    const iy = q.w * y + q.z * x - q.x * z;
    const iz = q.w * z + q.x * y - q.y * x;
    const iw = -q.x * x - q.y * y - q.z * z;
    this.x = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y;
    this.y = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z;
    this.z = iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x;
    return this;
  }
  /** Spherical coordinates (radius, theta around Y, phi from +Y). */
  static fromSpherical(radius: number, theta: number, phi: number, out = new Vec3()): Vec3 {
    const sp = Math.sin(phi);
    return out.set(radius * sp * Math.sin(theta), radius * Math.cos(phi), radius * sp * Math.cos(theta));
  }

  static add(a: Vec3, b: Vec3, out = new Vec3()): Vec3 {
    return out.set(a.x + b.x, a.y + b.y, a.z + b.z);
  }
  static sub(a: Vec3, b: Vec3, out = new Vec3()): Vec3 {
    return out.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  static mul(a: Vec3, b: Vec3, out = new Vec3()): Vec3 {
    return out.set(a.x * b.x, a.y * b.y, a.z * b.z);
  }
  static scale(a: Vec3, s: number, out = new Vec3()): Vec3 {
    return out.set(a.x * s, a.y * s, a.z * s);
  }
  static addScaled(a: Vec3, b: Vec3, s: number, out = new Vec3()): Vec3 {
    return out.set(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
  }
  static dot(a: Vec3, b: Vec3): number {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }
  static cross(a: Vec3, b: Vec3, out = new Vec3()): Vec3 {
    return out.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  static distance(a: Vec3, b: Vec3): number {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  static distanceSq(a: Vec3, b: Vec3): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return dx * dx + dy * dy + dz * dz;
  }
  static lerp(a: Vec3, b: Vec3, t: number, out = new Vec3()): Vec3 {
    return out.set(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));
  }
  static lerpClamped(a: Vec3, b: Vec3, t: number, out = new Vec3()): Vec3 {
    return Vec3.lerp(a, b, clamp01(t), out);
  }
  static normalize(a: Vec3, out = new Vec3()): Vec3 {
    return out.copy(a).normalize();
  }
  static min(a: Vec3, b: Vec3, out = new Vec3()): Vec3 {
    return out.set(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z));
  }
  static max(a: Vec3, b: Vec3, out = new Vec3()): Vec3 {
    return out.set(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z));
  }
  static negate(a: Vec3, out = new Vec3()): Vec3 {
    return out.set(-a.x, -a.y, -a.z);
  }
  /** Rejection of `v` from the unit vector `n` (v - n*dot(v,n)). */
  static projectOnPlane(v: Vec3, n: Vec3, out = new Vec3()): Vec3 {
    return out.copy(v).addScaled(n, -Vec3.dot(v, n));
  }
  static angle(a: Vec3, b: Vec3): number {
    const la = a.length();
    const lb = b.length();
    if (la < EPSILON || lb < EPSILON) return 0;
    return Math.acos(Math.min(1, Math.max(-1, Vec3.dot(a, b) / (la * lb))));
  }
}
