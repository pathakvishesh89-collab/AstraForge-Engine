import { Vec3 } from './vec3';

/** Infinite plane: dot(normal, p) + distance = 0. */
export class Plane {
  constructor(public normal = new Vec3(0, 1, 0), public distance = 0) {}

  static fromPointNormal(point: Vec3, normal: Vec3, out = new Plane()): Plane {
    out.normal.copy(normal).normalize();
    out.distance = -out.normal.dot(point);
    return out;
  }

  /** Plane from three points, counter-clockwise winding. */
  static fromPoints(a: Vec3, b: Vec3, c: Vec3, out = new Plane()): Plane {
    const n = new Vec3().copy(b).sub(a).cross(new Vec3().copy(c).sub(a)).normalize();
    return Plane.fromPointNormal(a, n, out);
  }

  set(normal: Vec3, distance: number): this {
    this.normal.copy(normal);
    this.distance = distance;
    return this;
  }

  normalize(): this {
    const l = this.normal.length();
    if (l > 1e-8) {
      this.normal.scale(1 / l);
      this.distance /= l;
    }
    return this;
  }

  distanceToPoint(p: Vec3): number {
    return this.normal.dot(p) + this.distance;
  }

  projectPoint(p: Vec3, out = new Vec3()): Vec3 {
    const d = this.distanceToPoint(p);
    return out.copy(p).addScaled(this.normal, -d);
  }
}
