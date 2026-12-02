import { AABB, DEG2RAD, Mat4, Quat, Ray, Vec3, clamp } from '@astra/math';
import type { Transform } from '@astra/core';

/** Perspective camera with cached matrices. */
export class Camera {
  position = new Vec3(0, 3, 8);
  rotation = new Quat();
  fov = 55;
  near = 0.08;
  far = 2000;
  aspect = 16 / 9;

  readonly view = new Mat4();
  readonly projection = new Mat4();
  readonly viewProjection = new Mat4();
  readonly inverseViewProjection = new Mat4();
  private dirty = true;

  markDirty(): void {
    this.dirty = true;
  }

  update(force = false): this {
    if (!force && !this.dirty) return this;
    const world = Mat4.compose(this.position, this.rotation, new Vec3(1, 1, 1));
    world.invert();
    this.view.copy(world);
    Mat4.perspective(this.fov * DEG2RAD, this.aspect, this.near, this.far, this.projection);
    this.viewProjection.multiplyMatrices(this.projection, this.view);
    this.inverseViewProjection.copy(this.viewProjection).invert();
    this.dirty = false;
    return this;
  }

  setFromTransform(t: Transform, fov = this.fov, near = this.near, far = this.far): this {
    this.position.copy(t.getWorldPosition());
    this.rotation.copy(t.getWorldRotation());
    this.fov = fov;
    this.near = near;
    this.far = far;
    this.markDirty();
    return this;
  }

  forward(out = new Vec3()): Vec3 {
    return out.set(0, 0, -1).applyQuat(this.rotation);
  }

  right(out = new Vec3()): Vec3 {
    return out.set(1, 0, 0).applyQuat(this.rotation);
  }

  up(out = new Vec3()): Vec3 {
    return out.set(0, 1, 0).applyQuat(this.rotation);
  }

  /** Ray through a pixel (viewport-relative, origin at top-left). */
  screenToRay(x: number, y: number, width: number, height: number): Ray {
    const ndcX = (x / width) * 2 - 1;
    const ndcY = 1 - (y / height) * 2;
    const near = new Vec3(ndcX, ndcY, -1).applyMat4(this.inverseViewProjection.m);
    const far = new Vec3(ndcX, ndcY, 1).applyMat4(this.inverseViewProjection.m);
    const dir = far.sub(near).normalize();
    return new Ray(near, dir);
  }

  /** World → screen pixel coordinates. Returns null when behind the camera. */
  worldToScreen(p: Vec3, width: number, height: number): { x: number; y: number; depth: number } | null {
    const m = this.viewProjection.m;
    const x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12];
    const y = m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13];
    const z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14];
    const w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15];
    if (w <= 1e-5) return null;
    return {
      x: (x / w * 0.5 + 0.5) * width,
      y: (1 - (y / w * 0.5 + 0.5)) * height,
      depth: z / w,
    };
  }

  /** World-space size of one pixel at the given distance. */
  worldPerPixel(distance: number, viewportHeight: number): number {
    return (2 * Math.tan(this.fov * DEG2RAD * 0.5) * Math.max(distance, 0.001)) / Math.max(viewportHeight, 1);
  }
}

/**
 * Free/orbit camera used by the editor viewport. Yaw/pitch are the source of
 * truth for orientation so orbiting and flying stay consistent.
 */
export class FreeCamera {
  position = new Vec3(7, 5.5, 11);
  yaw = -2.32;
  pitch = -0.32;
  fov = 55;
  near = 0.08;
  far = 2000;
  speed = 9;
  readonly camera = new Camera();

  constructor() {
    this.sync(16 / 9);
  }

  sync(aspect: number): Camera {
    this.camera.aspect = aspect;
    this.camera.fov = this.fov;
    this.camera.near = this.near;
    this.camera.far = this.far;
    this.camera.position.copy(this.position);
    this.camera.rotation.copy(Quat.fromEuler(this.pitch, this.yaw, 0));
    this.camera.markDirty();
    this.camera.update();
    return this.camera;
  }

  look(dx: number, dy: number, sensitivity = 0.0026): void {
    this.yaw -= dx * sensitivity;
    this.pitch = clamp(this.pitch - dy * sensitivity, -1.5533, 1.5533);
  }

  orbitAround(pivot: Vec3, dx: number, dy: number, sensitivity = 0.006): void {
    const offset = this.position.clone().sub(pivot);
    const radius = Math.max(offset.length(), 0.05);
    let theta = Math.atan2(offset.x, offset.z);
    let phi = Math.acos(clamp(offset.y / radius, -1, 1));
    theta -= dx * sensitivity;
    phi = clamp(phi - dy * sensitivity, 0.08, Math.PI - 0.08);
    offset.set(radius * Math.sin(phi) * Math.sin(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.cos(theta));
    this.position.copy(pivot).add(offset);
    this.lookAt(pivot);
  }

  pan(dx: number, dy: number, viewportHeight: number): void {
    const scale = this.camera.worldPerPixel(this.position.distanceTo(this.focusPoint()), viewportHeight);
    const right = this.camera.right();
    const up = this.camera.up();
    this.position.addScaled(right, -dx * scale).addScaled(up, dy * scale);
  }

  dolly(amount: number): void {
    const dir = this.camera.forward();
    this.position.addScaled(dir, amount * Math.max(1, this.speed * 0.35));
  }

  moveLocal(forward: number, right: number, up: number, dt: number, boost = 1): void {
    const f = this.camera.forward();
    const r = this.camera.right();
    const u = new Vec3(0, 1, 0);
    const v = new Vec3()
      .addScaled(f, forward)
      .addScaled(r, right)
      .addScaled(u, up);
    if (v.lengthSq() > 0) {
      v.normalize().scale(this.speed * boost * dt);
      this.position.add(v);
    }
  }

  focusPoint(): Vec3 {
    return this.position.clone().addScaled(this.camera.forward(), 8);
  }

  lookAt(target: Vec3): void {
    const dir = target.clone().sub(this.position);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(clamp(dir.y, -1, 1));
  }

  frameBounds(bounds: AABB, padding = 1.35): void {
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter();
    const radius = Math.max(bounds.getSize().length() * 0.5, 0.35);
    const fovRad = this.fov * DEG2RAD;
    const distance = (radius * padding) / Math.sin(fovRad * 0.5);
    const dir = this.camera.forward().normalize();
    if (Math.abs(dir.y) < 0.2) dir.y = 0.2;
    this.position.copy(center).addScaled(dir.negate().normalize(), distance);
    this.lookAt(center);
    this.speed = Math.max(2, radius * 2.2);
  }
}
