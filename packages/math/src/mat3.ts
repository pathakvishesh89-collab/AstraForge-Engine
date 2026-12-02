import type { Mat4 } from './mat4';
import { Quat } from './quat';

/** 3x3 matrix, column-major storage. */
export class Mat3 {
  m: Float32Array;

  constructor() {
    this.m = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }

  static identity(out = new Mat3()): Mat3 {
    out.m.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    return out;
  }

  static fromQuat(q: Quat, out = new Mat3()): Mat3 {
    q.toMat3Array(out.m);
    return out;
  }

  set(
    m00: number, m01: number, m02: number,
    m10: number, m11: number, m12: number,
    m20: number, m21: number, m22: number,
  ): this {
    const m = this.m;
    m[0] = m00; m[1] = m10; m[2] = m20;
    m[3] = m01; m[4] = m11; m[5] = m21;
    m[6] = m02; m[7] = m12; m[8] = m22;
    return this;
  }

  copy(a: Mat3): this {
    this.m.set(a.m);
    return this;
  }

  clone(): Mat3 {
    return new Mat3().copy(this);
  }

  multiply(b: Mat3): this {
    const a = this.m.slice();
    const bm = b.m;
    const o = this.m;
    for (let c = 0; c < 3; c++) {
      for (let r = 0; r < 3; r++) {
        o[c * 3 + r] = a[r] * bm[c * 3] + a[3 + r] * bm[c * 3 + 1] + a[6 + r] * bm[c * 3 + 2];
      }
    }
    return this;
  }

  transpose(): this {
    const m = this.m;
    let t = m[1]; m[1] = m[3]; m[3] = t;
    t = m[2]; m[2] = m[6]; m[6] = t;
    t = m[5]; m[5] = m[7]; m[7] = t;
    return this;
  }

  determinant(): number {
    const m = this.m;
    return (
      m[0] * (m[4] * m[8] - m[7] * m[5]) -
      m[3] * (m[1] * m[8] - m[7] * m[2]) +
      m[6] * (m[1] * m[5] - m[4] * m[2])
    );
  }

  invert(): this {
    const m = this.m;
    const a = m[0], b = m[3], c = m[6];
    const d = m[1], e = m[4], f = m[7];
    const g = m[2], h = m[5], i = m[8];
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (Math.abs(det) < 1e-12) {
      Mat3.identity(this);
      return this;
    }
    const inv = 1 / det;
    m[0] = (e * i - f * h) * inv;
    m[1] = (f * g - d * i) * inv;
    m[2] = (d * h - e * g) * inv;
    m[3] = (c * h - b * i) * inv;
    m[4] = (a * i - c * g) * inv;
    m[5] = (b * g - a * h) * inv;
    m[6] = (b * f - c * e) * inv;
    m[7] = (c * d - a * f) * inv;
    m[8] = (a * e - b * d) * inv;
    return this;
  }

  /** Upper-left 3x3 of a 4x4 matrix. */
  static fromMat4(m: Mat4, out = new Mat3()): Mat3 {
    const a = m.m;
    out.m[0] = a[0]; out.m[1] = a[1]; out.m[2] = a[2];
    out.m[3] = a[4]; out.m[4] = a[5]; out.m[5] = a[6];
    out.m[6] = a[8]; out.m[7] = a[9]; out.m[8] = a[10];
    return out;
  }

  static normalMatrix(model: Mat4, out = new Mat3()): Mat3 {
    Mat3.fromMat4(model, out);
    return out.invert().transpose();
  }

  toArray(): Float32Array {
    return this.m;
  }
}
