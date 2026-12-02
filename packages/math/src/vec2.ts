import { EPSILON, clamp01, lerp } from './constants';

/** 2D vector. Mutating instance API + allocation-free statics. */
export class Vec2 {
  constructor(public x = 0, public y = 0) {}

  static zero(): Vec2 {
    return new Vec2(0, 0);
  }
  static one(): Vec2 {
    return new Vec2(1, 1);
  }

  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }
  copy(v: Vec2): this {
    this.x = v.x;
    this.y = v.y;
    return this;
  }
  clone(): Vec2 {
    return new Vec2(this.x, this.y);
  }
  add(v: Vec2): this {
    this.x += v.x;
    this.y += v.y;
    return this;
  }
  sub(v: Vec2): this {
    this.x -= v.x;
    this.y -= v.y;
    return this;
  }
  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    return this;
  }
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    return this;
  }
  dot(v: Vec2): number {
    return this.x * v.x + this.y * v.y;
  }
  cross(v: Vec2): number {
    return this.x * v.y - this.y * v.x;
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y;
  }
  length(): number {
    return Math.sqrt(this.lengthSq());
  }
  distanceTo(v: Vec2): number {
    return Math.hypot(this.x - v.x, this.y - v.y);
  }
  normalize(): this {
    const l = this.length();
    if (l > EPSILON) {
      this.x /= l;
      this.y /= l;
    }
    return this;
  }
  lerp(v: Vec2, t: number): this {
    this.x = lerp(this.x, v.x, t);
    this.y = lerp(this.y, v.y, t);
    return this;
  }
  min(v: Vec2): this {
    this.x = Math.min(this.x, v.x);
    this.y = Math.min(this.y, v.y);
    return this;
  }
  max(v: Vec2): this {
    this.x = Math.max(this.x, v.x);
    this.y = Math.max(this.y, v.y);
    return this;
  }
  equals(v: Vec2, eps = EPSILON): boolean {
    return Math.abs(this.x - v.x) <= eps && Math.abs(this.y - v.y) <= eps;
  }
  toArray(out: number[] = [], offset = 0): number[] {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    return out;
  }
  fromArray(arr: ArrayLike<number>, offset = 0): this {
    this.x = arr[offset];
    this.y = arr[offset + 1];
    return this;
  }
  static distance(a: Vec2, b: Vec2): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  static lerp(a: Vec2, b: Vec2, t: number, out = new Vec2()): Vec2 {
    return out.set(lerp(a.x, b.x, clamp01(t)), lerp(a.y, b.y, clamp01(t)));
  }
}
