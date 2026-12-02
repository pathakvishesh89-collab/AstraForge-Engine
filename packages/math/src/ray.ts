import { Vec3 } from './vec3';
import type { AABB } from './aabb';

export interface RayHit {
  distance: number;
  point: Vec3;
  normal: Vec3;
}

/** Ray with origin and (not necessarily unit) direction. */
export class Ray {
  constructor(public origin = new Vec3(), public direction = new Vec3(0, 0, -1)) {}

  at(t: number, out = new Vec3()): Vec3 {
    return out.copy(this.direction).scale(t).add(this.origin);
  }

  clone(): Ray {
    return new Ray(this.origin.clone(), this.direction.clone());
  }

  intersectSphere(center: Vec3, radius: number): RayHit | null {
    const oc = new Vec3().copy(this.origin).sub(center);
    const d = this.direction;
    const a = d.lengthSq();
    if (a < 1e-12) return null;
    const b = 2 * oc.dot(d);
    const c = oc.lengthSq() - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    let t = (-b - sq) / (2 * a);
    if (t < 0) t = (-b + sq) / (2 * a);
    if (t < 0) return null;
    const point = this.at(t);
    const normal = point.clone().sub(center).normalize();
    return { distance: t, point, normal };
  }

  intersectAABB(box: AABB): RayHit | null {
    const d = this.direction.clone().normalize();
    const t = box.intersectRay(this.origin, d);
    if (t < 0) return null;
    const point = this.at(t);
    // approximate normal from the dominant axis of the point inside the box
    const center = box.getCenter();
    const half = box.getExtents();
    const rel = point.clone().sub(center);
    const nx = Math.abs(rel.x) / (half.x || 1);
    const ny = Math.abs(rel.y) / (half.y || 1);
    const nz = Math.abs(rel.z) / (half.z || 1);
    let normal: Vec3;
    if (nx >= ny && nx >= nz) normal = new Vec3(Math.sign(rel.x) || 1, 0, 0);
    else if (ny >= nz) normal = new Vec3(0, Math.sign(rel.y) || 1, 0);
    else normal = new Vec3(0, 0, Math.sign(rel.z) || 1);
    return { distance: t, point, normal };
  }

  /** Möller–Trumbore triangle intersection. */
  intersectTriangle(a: Vec3, b: Vec3, c: Vec3, cull = false): RayHit | null {
    const edge1 = new Vec3().copy(b).sub(a);
    const edge2 = new Vec3().copy(c).sub(a);
    const h = new Vec3().copy(this.direction).cross(edge2);
    const det = edge1.dot(h);
    if (cull ? det < 1e-8 : Math.abs(det) < 1e-8) return null;
    const invDet = 1 / det;
    const s = new Vec3().copy(this.origin).sub(a);
    const u = invDet * s.dot(h);
    if (u < 0 || u > 1) return null;
    const q = new Vec3().copy(s).cross(edge1);
    const v = invDet * this.direction.dot(q);
    if (v < 0 || u + v > 1) return null;
    const t = invDet * edge2.dot(q);
    if (t < 1e-6) return null;
    const normal = new Vec3().copy(edge1).cross(edge2).normalize();
    if (normal.dot(this.direction) > 0) normal.negate();
    return { distance: t, point: this.at(t), normal };
  }

  /** Infinite plane defined by normal n and distance d (n·p + d = 0). */
  intersectPlane(normal: Vec3, d: number): RayHit | null {
    const denom = normal.dot(this.direction);
    if (Math.abs(denom) < 1e-8) return null;
    const t = -(normal.dot(this.origin) + d) / denom;
    if (t < 0) return null;
    return { distance: t, point: this.at(t), normal: normal.clone() };
  }

  /** Closest point on the ray to a given point. */
  closestPointTo(p: Vec3, out = new Vec3()): Vec3 {
    const d = this.direction;
    const denom = d.lengthSq();
    if (denom < 1e-12) return out.copy(this.origin);
    const t = Math.max(0, new Vec3().copy(p).sub(this.origin).dot(d) / denom);
    return this.at(t, out);
  }
}
