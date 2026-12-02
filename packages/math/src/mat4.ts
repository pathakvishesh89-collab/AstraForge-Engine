import { EPSILON } from './constants';
import { Vec3 } from './vec3';
import { Quat } from './quat';
import { Mat3 } from './mat3';

/**
 * 4x4 matrix, column-major storage (WebGL / GLSL layout).
 * Element (row r, column c) lives at m[c * 4 + r].
 */
export class Mat4 {
  m: Float32Array;

  constructor() {
    this.m = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  static identity(out = new Mat4()): Mat4 {
    const m = out.m;
    m[0] = 1; m[1] = 0; m[2] = 0; m[3] = 0;
    m[4] = 0; m[5] = 1; m[6] = 0; m[7] = 0;
    m[8] = 0; m[9] = 0; m[10] = 1; m[11] = 0;
    m[12] = 0; m[13] = 0; m[14] = 0; m[15] = 1;
    return out;
  }

  static fromArray(a: ArrayLike<number>, out = new Mat4()): Mat4 {
    out.m.set(a as ArrayLike<number>);
    return out;
  }

  copy(a: Mat4): this {
    this.m.set(a.m);
    return this;
  }

  clone(): Mat4 {
    return new Mat4().copy(this);
  }

  set(
    m00: number, m01: number, m02: number, m03: number,
    m10: number, m11: number, m12: number, m13: number,
    m20: number, m21: number, m22: number, m23: number,
    m30: number, m31: number, m32: number, m33: number,
  ): this {
    const m = this.m;
    m[0] = m00; m[1] = m10; m[2] = m20; m[3] = m30;
    m[4] = m01; m[5] = m11; m[6] = m21; m[7] = m31;
    m[8] = m02; m[9] = m12; m[10] = m22; m[11] = m32;
    m[12] = m03; m[13] = m13; m[14] = m23; m[15] = m33;
    return this;
  }

  /** out = a * b */
  multiplyMatrices(a: Mat4, b: Mat4): this {
    const ae = a.m, be = b.m, te = this.m;
    const a00 = ae[0], a01 = ae[1], a02 = ae[2], a03 = ae[3];
    const a10 = ae[4], a11 = ae[5], a12 = ae[6], a13 = ae[7];
    const a20 = ae[8], a21 = ae[9], a22 = ae[10], a23 = ae[11];
    const a30 = ae[12], a31 = ae[13], a32 = ae[14], a33 = ae[15];

    for (let i = 0; i < 4; i++) {
      const b0 = be[i * 4], b1 = be[i * 4 + 1], b2 = be[i * 4 + 2], b3 = be[i * 4 + 3];
      te[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      te[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      te[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      te[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return this;
  }

  multiply(b: Mat4): this {
    return this.multiplyMatrices(this, b);
  }

  premultiply(a: Mat4): this {
    return this.multiplyMatrices(a, this);
  }

  static multiply(a: Mat4, b: Mat4, out = new Mat4()): Mat4 {
    return out.multiplyMatrices(a, b);
  }

  /** Build a TRS matrix. Scale is applied first, then rotation, then translation. */
  static compose(position: Vec3, rotation: Quat, scale: Vec3, out = new Mat4()): Mat4 {
    const x = rotation.x, y = rotation.y, z = rotation.z, w = rotation.w;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const sx = scale.x, sy = scale.y, sz = scale.z;
    const m = out.m;

    m[0] = (1 - (yy + zz)) * sx;
    m[1] = (xy + wz) * sx;
    m[2] = (xz - wy) * sx;
    m[3] = 0;

    m[4] = (xy - wz) * sy;
    m[5] = (1 - (xx + zz)) * sy;
    m[6] = (yz + wx) * sy;
    m[7] = 0;

    m[8] = (xz + wy) * sz;
    m[9] = (yz - wx) * sz;
    m[10] = (1 - (xx + yy)) * sz;
    m[11] = 0;

    m[12] = position.x;
    m[13] = position.y;
    m[14] = position.z;
    m[15] = 1;
    return out;
  }

  static translation(x: number, y: number, z: number, out = new Mat4()): Mat4 {
    Mat4.identity(out);
    out.m[12] = x;
    out.m[13] = y;
    out.m[14] = z;
    return out;
  }

  static scaling(x: number, y: number, z: number, out = new Mat4()): Mat4 {
    Mat4.identity(out);
    out.m[0] = x;
    out.m[5] = y;
    out.m[10] = z;
    return out;
  }

  static rotationX(rad: number, out = new Mat4()): Mat4 {
    const c = Math.cos(rad), s = Math.sin(rad);
    Mat4.identity(out);
    out.m[5] = c; out.m[6] = s;
    out.m[9] = -s; out.m[10] = c;
    return out;
  }

  static rotationY(rad: number, out = new Mat4()): Mat4 {
    const c = Math.cos(rad), s = Math.sin(rad);
    Mat4.identity(out);
    out.m[0] = c; out.m[2] = -s;
    out.m[8] = s; out.m[10] = c;
    return out;
  }

  static rotationZ(rad: number, out = new Mat4()): Mat4 {
    const c = Math.cos(rad), s = Math.sin(rad);
    Mat4.identity(out);
    out.m[0] = c; out.m[1] = s;
    out.m[4] = -s; out.m[5] = c;
    return out;
  }

  static fromQuat(q: Quat, out = new Mat4()): Mat4 {
    return Mat4.compose(Vec3.zero(), q, new Vec3(1, 1, 1), out);
  }

  /** Right-handed perspective projection, OpenGL depth range [-1, 1]. */
  static perspective(fovYRadians: number, aspect: number, near: number, far: number, out = new Mat4()): Mat4 {
    const f = 1 / Math.tan(fovYRadians * 0.5);
    const nf = 1 / (near - far);
    const m = out.m;
    m.fill(0);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) * nf;
    m[11] = -1;
    m[14] = 2 * far * near * nf;
    m[15] = 0;
    return out;
  }

  static ortho(left: number, right: number, bottom: number, top: number, near: number, far: number, out = new Mat4()): Mat4 {
    const lr = 1 / (left - right);
    const bt = 1 / (bottom - top);
    const nf = 1 / (near - far);
    const m = out.m;
    m.fill(0);
    m[0] = -2 * lr;
    m[5] = -2 * bt;
    m[10] = 2 * nf;
    m[12] = (left + right) * lr;
    m[13] = (top + bottom) * bt;
    m[14] = (far + near) * nf;
    m[15] = 1;
    return out;
  }

  static lookAt(eye: Vec3, target: Vec3, up: Vec3, out = new Mat4()): Mat4 {
    const z = Vec3.sub(eye, target);
    if (z.lengthSq() < EPSILON) z.set(0, 0, 1);
    z.normalize();
    let x = Vec3.cross(up, z);
    if (x.lengthSq() < EPSILON) {
      // looking straight up/down: nudge the up vector
      x = Vec3.cross(new Vec3(up.y, up.z, up.x), z);
    }
    x.normalize();
    const y = Vec3.cross(z, x).normalize();
    const m = out.m;
    m[0] = x.x; m[1] = y.x; m[2] = z.x; m[3] = 0;
    m[4] = x.y; m[5] = y.y; m[6] = z.y; m[7] = 0;
    m[8] = x.z; m[9] = y.z; m[10] = z.z; m[11] = 0;
    m[12] = -Vec3.dot(x, eye);
    m[13] = -Vec3.dot(y, eye);
    m[14] = -Vec3.dot(z, eye);
    m[15] = 1;
    return out;
  }

  /** View matrix from an inverse world transform (camera). */
  static inverseOf(m: Mat4, out = new Mat4()): Mat4 {
    return out.copy(m).invert();
  }

  invert(): this {
    const te = this.m;
    const a00 = te[0], a01 = te[1], a02 = te[2], a03 = te[3];
    const a10 = te[4], a11 = te[5], a12 = te[6], a13 = te[7];
    const a20 = te[8], a21 = te[9], a22 = te[10], a23 = te[11];
    const a30 = te[12], a31 = te[13], a32 = te[14], a33 = te[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (Math.abs(det) < 1e-14) {
      Mat4.identity(this);
      return this;
    }
    det = 1 / det;

    te[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    te[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    te[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    te[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    te[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    te[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    te[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    te[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    te[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    te[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    te[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    te[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    te[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    te[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    te[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    te[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return this;
  }

  transpose(): this {
    const m = this.m;
    for (let r = 0; r < 4; r++) {
      for (let c = r + 1; c < 4; c++) {
        const a = m[c * 4 + r];
        m[c * 4 + r] = m[r * 4 + c];
        m[r * 4 + c] = a;
      }
    }
    return this;
  }

  determinant(): number {
    const m = this.m;
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;
    return b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  }

  /** Returns the translation part. */
  getTranslation(out = new Vec3()): Vec3 {
    return out.set(this.m[12], this.m[13], this.m[14]);
  }

  getScale(out = new Vec3()): Vec3 {
    const m = this.m;
    return out.set(
      Math.hypot(m[0], m[1], m[2]),
      Math.hypot(m[4], m[5], m[6]),
      Math.hypot(m[8], m[9], m[10]),
    );
  }

  getRotation(out = new Quat()): Quat {
    const m = this.m;
    const scale = this.getScale(new Vec3());
    const m00 = m[0] / (scale.x || 1);
    const m01 = m[4] / (scale.x || 1);
    const m02 = m[8] / (scale.x || 1);
    const m10 = m[1] / (scale.y || 1);
    const m11 = m[5] / (scale.y || 1);
    const m12 = m[9] / (scale.y || 1);
    const m20 = m[2] / (scale.z || 1);
    const m21 = m[6] / (scale.z || 1);
    const m22 = m[10] / (scale.z || 1);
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

  /** Transform a point (assumes w = 1 and no perspective divide). */
  transformPoint(p: Vec3, out = new Vec3()): Vec3 {
    const m = this.m;
    return out.set(
      m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
      m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
      m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
    );
  }

  /** Transform a point with perspective divide into NDC. */
  transformPoint4(p: Vec3, out = new Vec3()): Vec3 {
    const m = this.m;
    const x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12];
    const y = m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13];
    const z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14];
    const w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15];
    out.x = x / w;
    out.y = y / w;
    out.z = z / w;
    return out;
  }

  transformDirection(d: Vec3, out = new Vec3()): Vec3 {
    const m = this.m;
    return out.set(
      m[0] * d.x + m[4] * d.y + m[8] * d.z,
      m[1] * d.x + m[5] * d.y + m[9] * d.z,
      m[2] * d.x + m[6] * d.y + m[10] * d.z,
    );
  }

  normalMatrix(out = new Mat3()): Mat3 {
    return Mat3.normalMatrix(this, out);
  }

  equals(a: Mat4, eps = EPSILON): boolean {
    for (let i = 0; i < 16; i++) if (Math.abs(this.m[i] - a.m[i]) > eps) return false;
    return true;
  }

  toArray(): Float32Array {
    return this.m;
  }
}
