import { clamp01, lerp } from './constants';
import { Vec3 } from './vec3';

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** RGBA color. Stored in linear space by convention inside the renderer. */
export class Color {
  constructor(public r = 1, public g = 1, public b = 1, public a = 1) {}

  static white(): Color {
    return new Color(1, 1, 1, 1);
  }
  static black(): Color {
    return new Color(0, 0, 0, 1);
  }
  static fromHex(hex: string, out = new Color()): Color {
    let h = hex.trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length === 6 || h.length === 8) {
      const r = parseInt(h.slice(0, 2), 16) / 255;
      const g = parseInt(h.slice(2, 4), 16) / 255;
      const b = parseInt(h.slice(4, 6), 16) / 255;
      const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
      return out.set(r, g, b, a);
    }
    return out.set(1, 1, 1, 1);
  }

  static fromSrgb(r: number, g: number, b: number, a = 1, out = new Color()): Color {
    return out.set(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b), a);
  }

  static fromSrgbHex(hex: string, out = new Color()): Color {
    const c = Color.fromHex(hex, new Color());
    return out.set(srgbToLinear(c.r), srgbToLinear(c.g), srgbToLinear(c.b), c.a);
  }

  set(r: number, g: number, b: number, a = 1): this {
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
    return this;
  }
  copy(c: Color): this {
    return this.set(c.r, c.g, c.b, c.a);
  }
  clone(): Color {
    return new Color(this.r, this.g, this.b, this.a);
  }
  /** Value used by `<input type=color>` in sRGB space. */
  toHex(): string {
    const to = (v: number) =>
      Math.round(clamp01(linearToSrgb(clamp01(v))) * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${to(this.r)}${to(this.g)}${to(this.b)}`;
  }
  /** Raw sRGB hex without gamma round-trip — used when the value was authored as sRGB. */
  toRawHex(): string {
    const to = (v: number) =>
      Math.round(clamp01(v) * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${to(this.r)}${to(this.g)}${to(this.b)}`;
  }
  fromRawHex(hex: string): this {
    const c = Color.fromHex(hex, new Color());
    return this.set(c.r, c.g, c.b, this.a);
  }
  mul(c: Color): this {
    this.r *= c.r;
    this.g *= c.g;
    this.b *= c.b;
    return this;
  }
  scale(s: number): this {
    this.r *= s;
    this.g *= s;
    this.b *= s;
    return this;
  }
  add(c: Color): this {
    this.r += c.r;
    this.g += c.g;
    this.b += c.b;
    return this;
  }
  lerp(c: Color, t: number): this {
    this.r = lerp(this.r, c.r, t);
    this.g = lerp(this.g, c.g, t);
    this.b = lerp(this.b, c.b, t);
    this.a = lerp(this.a, c.a, t);
    return this;
  }
  toVec3(out = new Vec3()): Vec3 {
    return out.set(this.r, this.g, this.b);
  }
  toArray(out: number[] | Float32Array = [], offset = 0): number[] | Float32Array {
    out[offset] = this.r;
    out[offset + 1] = this.g;
    out[offset + 2] = this.b;
    out[offset + 3] = this.a;
    return out;
  }
  toLinearArray(): [number, number, number] {
    return [this.r, this.g, this.b];
  }
  equals(c: Color, eps = 1e-5): boolean {
    return (
      Math.abs(this.r - c.r) <= eps &&
      Math.abs(this.g - c.g) <= eps &&
      Math.abs(this.b - c.b) <= eps &&
      Math.abs(this.a - c.a) <= eps
    );
  }
  /** Approximate luminance. */
  luminance(): number {
    return 0.2126 * this.r + 0.7152 * this.g + 0.0722 * this.b;
  }
}
