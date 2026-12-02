import { Quat } from './quat';
import { Vec3 } from './vec3';

export type Easing =
  | 'linear'
  | 'step'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'smoothstep';

export function ease(t: number, kind: Easing): number {
  switch (kind) {
    case 'step':
      return t < 1 ? 0 : 1;
    case 'easeInQuad':
      return t * t;
    case 'easeOutQuad':
      return t * (2 - t);
    case 'easeInOutQuad':
      return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    case 'easeInCubic':
      return t * t * t;
    case 'easeOutCubic':
      return --t * t * t + 1;
    case 'easeInOutCubic':
      return t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1;
    case 'smoothstep':
      return t * t * (3 - 2 * t);
    case 'linear':
    default:
      return t;
  }
}

export interface Keyframe<T> {
  time: number;
  value: T;
  /** interpolation used from this key to the next */
  easing?: Easing;
}

export class Curve<T> {
  keys: Keyframe<T>[] = [];
  constructor(public lerpFn: (a: T, b: T, t: number) => T) {}

  add(time: number, value: T, easing: Easing = 'linear'): this {
    this.keys.push({ time, value, easing });
    this.keys.sort((a, b) => a.time - b.time);
    return this;
  }

  get duration(): number {
    return this.keys.length ? this.keys[this.keys.length - 1].time : 0;
  }

  sample(time: number): T | undefined {
    const n = this.keys.length;
    if (n === 0) return undefined;
    if (n === 1) return this.keys[0].value;
    if (time <= this.keys[0].time) return this.keys[0].value;
    if (time >= this.keys[n - 1].time) return this.keys[n - 1].value;
    for (let i = 0; i < n - 1; i++) {
      const a = this.keys[i];
      const b = this.keys[i + 1];
      if (time >= a.time && time <= b.time) {
        const span = b.time - a.time;
        const t = span > 1e-9 ? ease((time - a.time) / span, a.easing ?? 'linear') : 0;
        return this.lerpFn(a.value, b.value, t);
      }
    }
    return this.keys[n - 1].value;
  }
}

export const vec3CurveLerp = (a: Vec3, b: Vec3, t: number): Vec3 => Vec3.lerp(a, b, t);
export const quatCurveLerp = (a: Quat, b: Quat, t: number): Quat => Quat.slerp(a, b, t);
export const numberCurveLerp = (a: number, b: number, t: number): number => a + (b - a) * t;
