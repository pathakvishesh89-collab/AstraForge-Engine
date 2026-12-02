import { Color, Quat, Ray, Vec3, clamp } from '@astra/math';
import type { Camera } from './camera';
import type { OverlayRenderer } from './overlay';

export type GizmoMode = 'translate' | 'rotate' | 'scale';
export type GizmoAxis = 'x' | 'y' | 'z' | 'xyz';

export const GIZMO_AXES: GizmoAxis[] = ['x', 'y', 'z'];

/** Overlay colors are authored directly in sRGB because the overlay draws on LDR output. */
export const GIZMO_COLORS: Record<GizmoAxis, Color> = {
  x: Color.fromHex('#e8565b'),
  y: Color.fromHex('#7cc44e'),
  z: Color.fromHex('#4c8cf0'),
  xyz: Color.fromHex('#d5d8dc'),
};
const HIGHLIGHT = Color.fromHex('#ffd75e');
const ACTIVE = Color.fromHex('#ffe066');

export interface GizmoDelta {
  position?: Vec3;
  rotation?: Quat;
  scale?: Vec3;
}

interface DragState {
  mode: GizmoMode;
  axis: GizmoAxis;
  origin: Vec3;
  axisDir: Vec3;
  startParam: number;
  startHit: Vec3;
  lastAngle: number;
}

const AXIS_VECTORS: Record<Exclude<GizmoAxis, 'xyz'>, Vec3> = {
  x: new Vec3(1, 0, 0),
  y: new Vec3(0, 1, 0),
  z: new Vec3(0, 0, 1),
};

function axisVector(axis: GizmoAxis): Vec3 {
  if (axis === 'xyz') return new Vec3(0, 0, 0);
  return AXIS_VECTORS[axis];
}

function rayPlane(ray: Ray, point: Vec3, normal: Vec3): Vec3 | null {
  const denom = normal.dot(ray.direction);
  if (Math.abs(denom) < 1e-6) return null;
  const t = normal.dot(point.clone().sub(ray.origin)) / denom;
  if (t < 0) return null;
  return ray.at(t);
}

/** Parameter along an infinite axis line closest to the ray. */
function closestParamOnAxis(ray: Ray, origin: Vec3, axis: Vec3): number {
  const w0 = origin.clone().sub(ray.origin);
  const b = axis.dot(ray.direction);
  const d = axis.dot(w0);
  const e = ray.direction.dot(w0);
  const denom = 1 - b * b;
  if (Math.abs(denom) < 1e-6) return -d;
  return (b * e - d) / denom;
}

function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 1e-9 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return Math.hypot(px - cx, py - cy);
}

function perpendicularBasis(axis: Vec3): [Vec3, Vec3] {
  const ref = Math.abs(axis.y) > 0.9 ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0);
  const u = new Vec3().copy(ref).cross(axis).normalize();
  const v = new Vec3().copy(axis).cross(u).normalize();
  return [u, v];
}

/**
 * Transform gizmo with screen-constant sizing, hover/active feedback, and
 * drag math that works in world space (axis projection, trackball and
 * axis-constrained scaling).
 */
export class Gizmo {
  mode: GizmoMode = 'translate';
  hover: GizmoAxis | null = null;
  active: GizmoAxis | null = null;
  screenSize = 92;
  pixelScale = 1;
  private drag: DragState | null = null;

  get dragging(): boolean {
    return this.drag !== null;
  }

  sizeAt(camera: Camera, origin: Vec3, viewportHeight: number): number {
    const dist = camera.position.distanceTo(origin);
    return Math.max(0.2, dist * camera.worldPerPixel(dist, viewportHeight) * this.screenSize);
  }

  build(overlay: OverlayRenderer, camera: Camera, origin: Vec3, viewportWidth: number, viewportHeight: number): void {
    const length = this.sizeAt(camera, origin, viewportHeight);
    const cameraRight = camera.right();
    const cameraUp = camera.up();

    const colorFor = (axis: GizmoAxis): Color => {
      if (this.active === axis) return ACTIVE;
      if (this.hover === axis) return HIGHLIGHT;
      return GIZMO_COLORS[axis];
    };
    const widthFor = (axis: GizmoAxis): number => (this.active === axis || this.hover === axis ? 3.4 : 2.4) * this.pixelScale;

    const drawOrder: GizmoAxis[] = [...GIZMO_AXES].sort((a, b) => {
      const rank = (x: GizmoAxis) => (this.active === x ? 2 : this.hover === x ? 1 : 0);
      return rank(a) - rank(b);
    });

    if (this.mode === 'rotate') {
      for (const axis of drawOrder) {
        const dir = axisVector(axis);
        overlay.circle(origin, dir, length * 0.82, colorFor(axis), widthFor(axis), 64);
      }
      // inner trackball helper ring
      const forward = camera.forward();
      overlay.circle(origin, forward, length * 0.3, GIZMO_COLORS.xyz.clone().scale(0.8), (this.hover === 'xyz' ? 3 : 1.6) * this.pixelScale, 40);
      return;
    }

    for (const axis of drawOrder) {
      const dir = axisVector(axis);
      const color = colorFor(axis);
      const width = widthFor(axis);
      const tip = origin.clone().addScaled(dir, length);
      overlay.line(origin, tip, color, width);

      const [u, v] = perpendicularBasis(dir);
      if (this.mode === 'translate') {
        const base = origin.clone().addScaled(dir, length * 0.8);
        const radius = length * 0.045;
        for (let i = 0; i < 8; i++) {
          const a0 = (i / 8) * Math.PI * 2;
          const p = base.clone().addScaled(u, Math.cos(a0) * radius).addScaled(v, Math.sin(a0) * radius);
          overlay.line(p, tip, color, width);
        }
      } else {
        const s = length * 0.038;
        const c = tip;
        const corners = [
          c.clone().addScaled(u, s).addScaled(v, s).addScaled(dir, s),
          c.clone().addScaled(u, -s).addScaled(v, s).addScaled(dir, s),
          c.clone().addScaled(u, -s).addScaled(v, -s).addScaled(dir, s),
          c.clone().addScaled(u, s).addScaled(v, -s).addScaled(dir, s),
          c.clone().addScaled(u, s).addScaled(v, s).addScaled(dir, -s),
          c.clone().addScaled(u, -s).addScaled(v, s).addScaled(dir, -s),
          c.clone().addScaled(u, -s).addScaled(v, -s).addScaled(dir, -s),
          c.clone().addScaled(u, s).addScaled(v, -s).addScaled(dir, -s),
        ];
        const edges = [
          [0, 1], [1, 2], [2, 3], [3, 0],
          [4, 5], [5, 6], [6, 7], [7, 4],
          [0, 4], [1, 5], [2, 6], [3, 7],
        ];
        for (const [i, j] of edges) overlay.line(corners[i], corners[j], color, width);
      }
    }

    // center handle
    const centerColor = colorFor('xyz');
    const s = length * 0.026;
    const o = origin;
    const p0 = o.clone().addScaled(cameraRight, -s).addScaled(cameraUp, -s);
    const p1 = o.clone().addScaled(cameraRight, s).addScaled(cameraUp, -s);
    const p2 = o.clone().addScaled(cameraRight, s).addScaled(cameraUp, s);
    const p3 = o.clone().addScaled(cameraRight, -s).addScaled(cameraUp, s);
    const w = (this.hover === 'xyz' || this.active === 'xyz' ? 3.2 : 1.8) * this.pixelScale;
    overlay.line(p0, p1, centerColor, w);
    overlay.line(p1, p2, centerColor, w);
    overlay.line(p2, p3, centerColor, w);
    overlay.line(p3, p0, centerColor, w);
  }

  hitTest(
    camera: Camera,
    mouseX: number,
    mouseY: number,
    viewportWidth: number,
    viewportHeight: number,
    origin: Vec3,
  ): GizmoAxis | null {
    const length = this.sizeAt(camera, origin, viewportHeight);
    const o = camera.worldToScreen(origin, viewportWidth, viewportHeight);
    if (o && Math.hypot(mouseX - o.x, mouseY - o.y) < 11) return 'xyz';

    if (this.mode === 'rotate') {
      let best: GizmoAxis | null = null;
      let bestDist = 10;
      for (const axis of GIZMO_AXES) {
        const dir = axisVector(axis);
        const [u, v] = perpendicularBasis(dir);
        let prev: { x: number; y: number } | null = null;
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2;
          const p = origin.clone().addScaled(u, Math.cos(a) * length * 0.82).addScaled(v, Math.sin(a) * length * 0.82);
          const s = camera.worldToScreen(p, viewportWidth, viewportHeight);
          if (prev && s) {
            const d = pointSegmentDistance(mouseX, mouseY, prev.x, prev.y, s.x, s.y);
            if (d < bestDist) {
              bestDist = d;
              best = axis;
            }
          }
          prev = s ? { x: s.x, y: s.y } : null;
        }
      }
      return best;
    }

    let best: GizmoAxis | null = null;
    let bestDist = 9;
    for (const axis of GIZMO_AXES) {
      const tip = origin.clone().addScaled(axisVector(axis), length);
      const a = camera.worldToScreen(origin, viewportWidth, viewportHeight);
      const b = camera.worldToScreen(tip, viewportWidth, viewportHeight);
      if (!a || !b) continue;
      const d = pointSegmentDistance(mouseX, mouseY, a.x, a.y, b.x, b.y);
      if (d < bestDist) {
        bestDist = d;
        best = axis;
      }
    }
    return best;
  }

  beginDrag(camera: Camera, origin: Vec3, axis: GizmoAxis, ray: Ray): boolean {
    const dir = axis === 'xyz' ? camera.forward().clone().negate() : axisVector(axis);
    if (this.mode === 'translate' && axis === 'xyz') {
      const hit = rayPlane(ray, origin, camera.forward().clone().negate());
      if (!hit) return false;
      this.drag = {
        mode: this.mode,
        axis,
        origin: origin.clone(),
        axisDir: dir,
        startParam: 0,
        startHit: hit,
        lastAngle: 0,
      };
      return true;
    }

    if (this.mode === 'rotate') {
      const normal = axis === 'xyz' ? camera.forward().clone().negate() : dir;
      const hit = rayPlane(ray, origin, normal);
      if (!hit) return false;
      const [u, v] = perpendicularBasis(normal);
      const offset = hit.clone().sub(origin);
      const angle = Math.atan2(offset.dot(v), offset.dot(u));
      this.drag = {
        mode: 'rotate',
        axis,
        origin: origin.clone(),
        axisDir: normal.clone(),
        startParam: 0,
        startHit: hit,
        lastAngle: angle,
      };
      return true;
    }

    const param = closestParamOnAxis(ray, origin, dir);
    this.drag = {
      mode: this.mode,
      axis,
      origin: origin.clone(),
      axisDir: dir.clone(),
      startParam: param,
      startHit: origin.clone(),
      lastAngle: 0,
    };
    return true;
  }

  dragTo(camera: Camera, ray: Ray, snapStep = 0): GizmoDelta | null {
    const d = this.drag;
    if (!d) return null;

    if (d.mode === 'translate') {
      if (d.axis === 'xyz') {
        const hit = rayPlane(ray, d.origin, camera.forward().clone().negate());
        if (!hit) return null;
        const delta = hit.clone().sub(d.startHit);
        if (snapStep > 0) {
          delta.set(Math.round(delta.x / snapStep) * snapStep, Math.round(delta.y / snapStep) * snapStep, Math.round(delta.z / snapStep) * snapStep);
        }
        return { position: delta };
      }
      const param = closestParamOnAxis(ray, d.origin, d.axisDir);
      let amount = param - d.startParam;
      if (snapStep > 0) amount = Math.round(amount / snapStep) * snapStep;
      return { position: d.axisDir.clone().scale(amount) };
    }

    if (d.mode === 'rotate') {
      const hit = rayPlane(ray, d.origin, d.axisDir);
      if (!hit) return null;
      const [u, v] = perpendicularBasis(d.axisDir);
      const offset = hit.clone().sub(d.origin);
      const angle = Math.atan2(offset.dot(v), offset.dot(u));
      let delta = angle - d.lastAngle;
      // unwrap
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      if (snapStep > 0) {
        const snapped = Math.round(delta / snapStep) * snapStep;
        if (snapped !== 0) delta = snapped;
        else return { rotation: Quat.identity() };
      }
      d.lastAngle = angle;
      return { rotation: Quat.fromAxisAngle(d.axisDir, delta) };
    }

    // scale
    const param = closestParamOnAxis(ray, d.origin, d.axisDir);
    const base = Math.max(Math.abs(d.startParam), 0.08);
    let factor = param / (d.startParam < 0 ? -base : base);
    if (!Number.isFinite(factor)) factor = 1;
    factor = clamp(factor, 0.02, 40);
    if (snapStep > 0) factor = Math.max(0.05, Math.round(factor / snapStep) * snapStep);
    if (d.axis === 'xyz') return { scale: new Vec3(factor, factor, factor) };
    if (d.axis === 'x') return { scale: new Vec3(factor, 1, 1) };
    if (d.axis === 'y') return { scale: new Vec3(1, factor, 1) };
    return { scale: new Vec3(1, 1, factor) };
  }

  endDrag(): void {
    this.drag = null;
  }
}
