import { Vec3 } from './vec3';
import { Mat4 } from './mat4';

/** Axis aligned bounding box. */
export class AABB {
  constructor(public min = new Vec3(Infinity, Infinity, Infinity), public max = new Vec3(-Infinity, -Infinity, -Infinity)) {}

  static fromCenterSize(center: Vec3, size: Vec3, out = new AABB()): AABB {
    out.min.set(center.x - size.x / 2, center.y - size.y / 2, center.z - size.z / 2);
    out.max.set(center.x + size.x / 2, center.y + size.y / 2, center.z + size.z / 2);
    return out;
  }

  static fromPoints(points: ArrayLike<Vec3>, out = new AABB()): AABB {
    out.makeEmpty();
    for (let i = 0; i < points.length; i++) out.expandByPoint(points[i]);
    return out;
  }

  static fromArray(arr: Float32Array, out = new AABB()): AABB {
    out.makeEmpty();
    for (let i = 0; i < arr.length; i += 3) {
      out.min.x = Math.min(out.min.x, arr[i]);
      out.min.y = Math.min(out.min.y, arr[i + 1]);
      out.min.z = Math.min(out.min.z, arr[i + 2]);
      out.max.x = Math.max(out.max.x, arr[i]);
      out.max.y = Math.max(out.max.y, arr[i + 1]);
      out.max.z = Math.max(out.max.z, arr[i + 2]);
    }
    return out;
  }

  makeEmpty(): this {
    this.min.set(Infinity, Infinity, Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
    return this;
  }

  isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
  }

  copy(b: AABB): this {
    this.min.copy(b.min);
    this.max.copy(b.max);
    return this;
  }

  clone(): AABB {
    return new AABB(this.min.clone(), this.max.clone());
  }

  expandByPoint(p: Vec3): this {
    this.min.min(p);
    this.max.max(p);
    return this;
  }

  expandByBox(b: AABB): this {
    this.min.min(b.min);
    this.max.max(b.max);
    return this;
  }

  expandByScalar(s: number): this {
    this.min.x -= s; this.min.y -= s; this.min.z -= s;
    this.max.x += s; this.max.y += s; this.max.z += s;
    return this;
  }

  getCenter(out = new Vec3()): Vec3 {
    return out.set((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, (this.min.z + this.max.z) / 2);
  }

  getSize(out = new Vec3()): Vec3 {
    return out.set(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z);
  }

  getExtents(out = new Vec3()): Vec3 {
    return out.set((this.max.x - this.min.x) / 2, (this.max.y - this.min.y) / 2, (this.max.z - this.min.z) / 2);
  }

  getVolume(): number {
    const s = this.getSize(new Vec3());
    return Math.max(0, s.x) * Math.max(0, s.y) * Math.max(0, s.z);
  }

  containsPoint(p: Vec3): boolean {
    return (
      p.x >= this.min.x && p.x <= this.max.x &&
      p.y >= this.min.y && p.y <= this.max.y &&
      p.z >= this.min.z && p.z <= this.max.z
    );
  }

  intersectsBox(b: AABB): boolean {
    return !(
      b.max.x < this.min.x || b.min.x > this.max.x ||
      b.max.y < this.min.y || b.min.y > this.max.y ||
      b.max.z < this.min.z || b.min.z > this.max.z
    );
  }

  intersectsSphere(center: Vec3, radius: number): boolean {
    const dx = Math.max(this.min.x - center.x, 0, center.x - this.max.x);
    const dy = Math.max(this.min.y - center.y, 0, center.y - this.max.y);
    const dz = Math.max(this.min.z - center.z, 0, center.z - this.max.z);
    return dx * dx + dy * dy + dz * dz <= radius * radius;
  }

  /** Conservative world-space box of this box transformed by `m`. */
  applyMat4(m: Mat4, out = new AABB()): AABB {
    const corners = [
      new Vec3(this.min.x, this.min.y, this.min.z),
      new Vec3(this.max.x, this.min.y, this.min.z),
      new Vec3(this.min.x, this.max.y, this.min.z),
      new Vec3(this.max.x, this.max.y, this.min.z),
      new Vec3(this.min.x, this.min.y, this.max.z),
      new Vec3(this.max.x, this.min.y, this.max.z),
      new Vec3(this.min.x, this.max.y, this.max.z),
      new Vec3(this.max.x, this.max.y, this.max.z),
    ];
    out.makeEmpty();
    for (const c of corners) {
      c.applyMat4(m.m);
      out.expandByPoint(c);
    }
    return out;
  }

  /** Ray/box intersection. Returns the entry distance or -1 when missed. */
  intersectRay(origin: Vec3, dir: Vec3): number {
    let tmin = -Infinity;
    let tmax = Infinity;
    for (const axis of ['x', 'y', 'z'] as const) {
      const o = origin[axis];
      const d = dir[axis];
      const mn = this.min[axis];
      const mx = this.max[axis];
      if (Math.abs(d) < 1e-9) {
        if (o < mn || o > mx) return -1;
      } else {
        let t1 = (mn - o) / d;
        let t2 = (mx - o) / d;
        if (t1 > t2) {
          const t = t1;
          t1 = t2;
          t2 = t;
        }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return -1;
      }
    }
    if (tmax < 0) return -1;
    return tmin >= 0 ? tmin : 0;
  }

  equals(b: AABB, eps = 1e-6): boolean {
    return this.min.equals(b.min, eps) && this.max.equals(b.max, eps);
  }
}

/** 6-plane view frustum, useful for CPU culling. */
export class Frustum {
  /** planes as [a, b, c, d] with normals pointing inwards */
  planes: Float32Array;

  constructor() {
    this.planes = new Float32Array(24);
  }

  /** Extract planes from a column-major view-projection matrix (OpenGL depth). */
  setFromMatrix(vp: Mat4): this {
    const m = vp.m;
    const p = this.planes;
    const set = (i: number, a: number, b: number, c: number, d: number) => {
      const len = Math.hypot(a, b, c) || 1;
      p[i * 4] = a / len;
      p[i * 4 + 1] = b / len;
      p[i * 4 + 2] = c / len;
      p[i * 4 + 3] = d / len;
    };
    // Rows of the matrix (column-major storage: M[r][c] = m[c*4 + r])
    const r0x = m[0], r0y = m[4], r0z = m[8], r0w = m[12];
    const r1x = m[1], r1y = m[5], r1z = m[9], r1w = m[13];
    const r2x = m[2], r2y = m[6], r2z = m[10], r2w = m[14];
    const r3x = m[3], r3y = m[7], r3z = m[11], r3w = m[15];

    set(0, r3x + r0x, r3y + r0y, r3z + r0z, r3w + r0w); // left
    set(1, r3x - r0x, r3y - r0y, r3z - r0z, r3w - r0w); // right
    set(2, r3x + r1x, r3y + r1y, r3z + r1z, r3w + r1w); // bottom
    set(3, r3x - r1x, r3y - r1y, r3z - r1z, r3w - r1w); // top
    set(4, r3x + r2x, r3y + r2y, r3z + r2z, r3w + r2w); // near
    set(5, r3x - r2x, r3y - r2y, r3z - r2z, r3w - r2w); // far
    return this;
  }

  intersectsAABB(box: AABB): boolean {
    const p = this.planes;
    for (let i = 0; i < 6; i++) {
      const a = p[i * 4], b = p[i * 4 + 1], c = p[i * 4 + 2], d = p[i * 4 + 3];
      // pick the positive vertex for an inside test
      const px = a >= 0 ? box.max.x : box.min.x;
      const py = b >= 0 ? box.max.y : box.min.y;
      const pz = c >= 0 ? box.max.z : box.min.z;
      if (a * px + b * py + c * pz + d < 0) return false;
    }
    return true;
  }

  containsPoint(p: Vec3): boolean {
    const pl = this.planes;
    for (let i = 0; i < 6; i++) {
      if (pl[i * 4] * p.x + pl[i * 4 + 1] * p.y + pl[i * 4 + 2] * p.z + pl[i * 4 + 3] < 0) return false;
    }
    return true;
  }
}
