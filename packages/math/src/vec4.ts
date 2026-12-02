import { clamp, lerp } from './constants';
import { Vec3 } from './vec3';

export class Vec4 {
  constructor(public x = 0, public y = 0, public z = 0, public w = 0) {}

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  copy(v: Vec4): this {
    return this.set(v.x, v.y, v.z, v.w);
  }
  clone(): Vec4 {
    return new Vec4(this.x, this.y, this.z, this.w);
  }
  add(v: Vec4): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    this.w += v.w;
    return this;
  }
  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    this.w *= s;
    return this;
  }
  dot(v: Vec4): number {
    return this.x * v.x + this.y * v.y + this.z * v.z + this.w * v.w;
  }
  length(): number {
    return Math.hypot(this.x, this.y, this.z, this.w);
  }
  normalize(): this {
    const l = this.length();
    if (l > 1e-6) this.scale(1 / l);
    return this;
  }
  lerp(v: Vec4, t: number): this {
    t = clamp(t, 0, 1);
    return this.set(lerp(this.x, v.x, t), lerp(this.y, v.y, t), lerp(this.z, v.z, t), lerp(this.w, v.w, t));
  }
  toVec3(out = new Vec3()): Vec3 {
    return out.set(this.x, this.y, this.z);
  }
  toArray(out: number[] | Float32Array = [], offset = 0): number[] | Float32Array {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    out[offset + 3] = this.w;
    return out;
  }
  static fromVec3(v: Vec3, w = 0): Vec4 {
    return new Vec4(v.x, v.y, v.z, w);
  }
}
