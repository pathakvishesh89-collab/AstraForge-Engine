import { EPSILON, clamp, clamp01, lerp, DEG2RAD, RAD2DEG } from './constants';
import { Vec3 } from './vec3';

/**
 * Unit quaternion (x, y, z, w) representing a rotation.
 *
 * Euler convention: YXZ (yaw around Y, then pitch around X, then roll around Z),
 * matching the order exposed in the editor inspector.
 */
export class Quat {
  constructor(public x = 0, public y = 0, public z = 0, public w = 1) {}

  static identity(out = new Quat()): Quat {
    return out.set(0, 0, 0, 1);
  }
  static fromArray(a: ArrayLike<number>, offset = 0, out = new Quat()): Quat {
    return out.set(a[offset], a[offset + 1], a[offset + 2], a[offset + 3]);
  }

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  copy(q: Quat): this {
    return this.set(q.x, q.y, q.z, q.w);
  }
  clone(): Quat {
    return new Quat(this.x, this.y, this.z, this.w);
  }

  static fromAxisAngle(axis: Vec3, angle: number, out = new Quat()): Quat {
    const a = axis.length();
    if (a < EPSILON) return out.set(0, 0, 0, 1);
    const h = angle * 0.5;
    const s = Math.sin(h) / a;
    return out.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(h)).normalize();
  }

  /** Euler angles in radians, YXZ order. */
  static fromEuler(x: number, y: number, z: number, out = new Quat()): Quat {
    const cx = Math.cos(x * 0.5);
    const sx = Math.sin(x * 0.5);
    const cy = Math.cos(y * 0.5);
    const sy = Math.sin(y * 0.5);
    const cz = Math.cos(z * 0.5);
    const sz = Math.sin(z * 0.5);
    // q = qy * qx * qz
    return out.set(
      cy * sx * cz + sy * cx * sz,
      sy * cx * cz - cy * sx * sz,
      cy * cx * sz - sy * sx * cz,
      cy * cx * cz + sy * sx * sz,
    ).normalize();
  }

  /** Euler angles in degrees, YXZ order. */
  static fromEulerDegrees(x: number, y: number, z: number, out = new Quat()): Quat {
    return Quat.fromEuler(x * DEG2RAD, y * DEG2RAD, z * DEG2RAD, out);
  }

  /**
   * Build a rotation looking along `dir` with the given up hint.
   * Forward is -Z, up is +Y.
   */
  static fromLookRotation(dir: Vec3, up = new Vec3(0, 1, 0), out = new Quat()): Quat {
    const f = dir.clone().normalize();
    if (f.lengthSq() < EPSILON) return Quat.identity(out);
    let r = Vec3.cross(up, f).normalize();
    if (r.lengthSq() < EPSILON) {
      // dir is parallel to up — pick any perpendicular axis
      r = Vec3.cross(new Vec3(1, 0, 0), f).normalize();
      if (r.lengthSq() < EPSILON) r = Vec3.cross(new Vec3(0, 0, 1), f).normalize();
    }
    const u = Vec3.cross(f, r).normalize();
    // Basis: x = r, y = u, z = -f
    const m00 = r.x, m01 = u.x, m02 = -f.x;
    const m10 = r.y, m11 = u.y, m12 = -f.y;
    const m20 = r.z, m21 = u.z, m22 = -f.z;
    const trace = m00 + m11 + m22;
    if (trace > 0) {
      const s = Math.sqrt(trace + 1) * 2;
      out.w = 0.25 * s;
      out.x = (m21 - m12) / s;
      out.y = (m02 - m20) / s;
      out.z = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
      out.w = (m21 - m12) / s;
      out.x = 0.25 * s;
      out.y = (m01 + m10) / s;
      out.z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
      out.w = (m02 - m20) / s;
      out.x = (m01 + m10) / s;
      out.y = 0.25 * s;
      out.z = (m12 + m21) / s;
    } else {
      const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
      out.w = (m10 - m01) / s;
      out.x = (m02 + m20) / s;
      out.y = (m12 + m21) / s;
      out.z = 0.25 * s;
    }
    return out.normalize();
  }

  multiply(q: Quat): this {
    const { x, y, z, w } = this;
    return this.set(
      w * q.x + x * q.w + y * q.z - z * q.y,
      w * q.y - x * q.z + y * q.w + z * q.x,
      w * q.z + x * q.y - y * q.x + z * q.w,
      w * q.w - x * q.x - y * q.y - z * q.z,
    );
  }

  premultiply(q: Quat): this {
    const a = q.clone();
    return this.copy(a.multiply(this));
  }

  normalize(): this {
    const l = Math.hypot(this.x, this.y, this.z, this.w);
    if (l < EPSILON) return this.set(0, 0, 0, 1);
    const inv = 1 / l;
    this.x *= inv;
    this.y *= inv;
    this.z *= inv;
    this.w *= inv;
    return this;
  }

  conjugate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }

  invert(): this {
    const n = this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
    if (n < EPSILON) return this.set(0, 0, 0, 1);
    this.conjugate();
    const inv = 1 / n;
    this.x *= inv;
    this.y *= inv;
    this.z *= inv;
    this.w *= inv;
    return this;
  }

  dot(q: Quat): number {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }

  length(): number {
    return Math.hypot(this.x, this.y, this.z, this.w);
  }

  angleTo(q: Quat): number {
    return 2 * Math.acos(Math.min(1, Math.abs(this.dot(q))));
  }

  rotateVec3(v: Vec3): Vec3 {
    return v.applyQuat(this);
  }

  slerp(q: Quat, t: number): this {
    t = clamp01(t);
    let cos = this.dot(q);
    let bx = q.x, by = q.y, bz = q.z, bw = q.w;
    if (cos < 0) {
      cos = -cos;
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }
    if (cos > 0.9995) {
      // nearly parallel — linear interpolation is stable and cheaper
      this.x = lerp(this.x, bx, t);
      this.y = lerp(this.y, by, t);
      this.z = lerp(this.z, bz, t);
      this.w = lerp(this.w, bw, t);
      return this.normalize();
    }
    const theta = Math.acos(clamp(cos, -1, 1));
    const sinTheta = Math.sin(theta);
    const a = Math.sin((1 - t) * theta) / sinTheta;
    const b = Math.sin(t * theta) / sinTheta;
    return this.set(this.x * a + bx * b, this.y * a + by * b, this.z * a + bz * b, this.w * a + bw * b);
  }

  /** Returns [pitch, yaw, roll] in radians (YXZ). */
  toEuler(out = new Vec3()): Vec3 {
    const m = new Float32Array(9);
    this.toMat3Array(m);
    // R[row][col] with column-major storage: R[r][c] = m[c*3+r]
    const r02 = m[6];
    const r12 = m[7];
    const r22 = m[8];
    const r10 = m[1];
    const r11 = m[4];
    const sx = clamp(-r12, -1, 1);
    const x = Math.asin(sx);
    let y: number;
    let z: number;
    if (Math.abs(sx) < 0.99999) {
      y = Math.atan2(r02, r22);
      z = Math.atan2(r10, r11);
    } else {
      y = Math.atan2(-m[2], m[0]);
      z = 0;
    }
    return out.set(x, y, z);
  }

  /** Returns [pitch, yaw, roll] in degrees (YXZ). */
  toEulerDegrees(out = new Vec3()): Vec3 {
    return this.toEuler(out).scale(RAD2DEG);
  }

  /** Rotation matrix as column-major array of 9 floats. */
  toMat3Array(out: Float32Array = new Float32Array(9)): Float32Array {
    const { x, y, z, w } = this;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;

    out[0] = 1 - (yy + zz);
    out[1] = xy + wz;
    out[2] = xz - wy;

    out[3] = xy - wz;
    out[4] = 1 - (xx + zz);
    out[5] = yz + wx;

    out[6] = xz + wy;
    out[7] = yz - wx;
    out[8] = 1 - (xx + yy);
    return out;
  }

  toArray(out: number[] | Float32Array = [], offset = 0): number[] | Float32Array {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    out[offset + 3] = this.w;
    return out;
  }

  equals(q: Quat, eps = EPSILON): boolean {
    return (
      Math.abs(this.x - q.x) <= eps &&
      Math.abs(this.y - q.y) <= eps &&
      Math.abs(this.z - q.z) <= eps &&
      Math.abs(this.w - q.w) <= eps
    );
  }

  isFinite(): boolean {
    return (
      Number.isFinite(this.x) && Number.isFinite(this.y) && Number.isFinite(this.z) && Number.isFinite(this.w)
    );
  }

  static multiply(a: Quat, b: Quat, out = new Quat()): Quat {
    return out.copy(a).multiply(b);
  }
  static slerp(a: Quat, b: Quat, t: number, out = new Quat()): Quat {
    return out.copy(a).slerp(b, t);
  }
}
