import { AABB, Color, Mat4, Vec3 } from '@astra/math';
import type { Camera } from './camera';
import type { GLDevice, ShaderProgram } from './device';
import { overlayFS, overlayVS } from './shaders';

interface ClipPoint {
  x: number;
  y: number;
  z: number;
  w: number;
}

/**
 * Crisp, screen-space thick line renderer for editor overlays (gizmos, bounds,
 * selection). Geometry is projected on the CPU into NDC and expanded into quads,
 * which side-steps the unreliable `lineWidth` implementation in browsers.
 */
export class OverlayRenderer {
  private program: ShaderProgram;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private data: Float32Array;
  private vertexCount = 0;
  private camera: Camera | null = null;
  private width = 1;
  private height = 1;

  constructor(private readonly device: GLDevice) {
    this.program = device.createProgram(overlayVS, overlayFS, 'overlay');
    this.vao = device.createVertexArray();
    this.data = new Float32Array(6 * 6 * 2048);
    const gl = device.gl;
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    const stride = 6 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 2 * 4);
    gl.bindVertexArray(null);
  }

  begin(camera: Camera, width: number, height: number): void {
    this.camera = camera;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.vertexCount = 0;
  }

  private clip(m: Float32Array, p: Vec3): ClipPoint {
    return {
      x: m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
      y: m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
      z: m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
      w: m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15],
    };
  }

  private pushVertex(x: number, y: number, c: Color): void {
    if ((this.vertexCount + 1) * 6 > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
      const gl = this.device.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    }
    const o = this.vertexCount * 6;
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = c.r;
    this.data[o + 3] = c.g;
    this.data[o + 4] = c.b;
    this.data[o + 5] = c.a;
    this.vertexCount++;
  }

  /** World-space line with a width in pixels. */
  line(a: Vec3, b: Vec3, color: Color, widthPx = 2): void {
    if (!this.camera) return;
    const m = this.camera.viewProjection.m;
    let ca = this.clip(m, a);
    let cb = this.clip(m, b);
    const NEAR = 0.0001;
    if (ca.w <= NEAR && cb.w <= NEAR) return;
    if (ca.w <= NEAR) {
      const t = (NEAR - ca.w) / (cb.w - ca.w);
      ca = { x: ca.x + (cb.x - ca.x) * t, y: ca.y + (cb.y - ca.y) * t, z: ca.z + (cb.z - ca.z) * t, w: NEAR };
    } else if (cb.w <= NEAR) {
      const t = (NEAR - cb.w) / (ca.w - cb.w);
      cb = { x: cb.x + (ca.x - cb.x) * t, y: cb.y + (ca.y - cb.y) * t, z: cb.z + (ca.z - cb.z) * t, w: NEAR };
    }

    const ax = ca.x / ca.w;
    const ay = ca.y / ca.w;
    const bx = cb.x / cb.w;
    const by = cb.y / cb.w;

    // pixel-space direction (NDC y is up, pixels are not square unless aspect is 1)
    const halfW = widthPx * 0.5;
    const dx = (bx - ax) * this.width * 0.5;
    const dy = (by - ay) * this.height * 0.5;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = -dy / len;
    const ny = dx / len;
    const ox = (nx * halfW) / (this.width * 0.5);
    const oy = (ny * halfW) / (this.height * 0.5);

    this.pushVertex(ax - ox, ay - oy, color);
    this.pushVertex(ax + ox, ay + oy, color);
    this.pushVertex(bx + ox, by + oy, color);

    this.pushVertex(ax - ox, ay - oy, color);
    this.pushVertex(bx + ox, by + oy, color);
    this.pushVertex(bx - ox, by - oy, color);
  }

  /** Line in pixel coordinates (origin top-left), useful for 2D UI in the viewport. */
  line2D(x1: number, y1: number, x2: number, y2: number, color: Color, widthPx = 1): void {
    const halfW = widthPx * 0.5;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;
    const toNdcX = (x: number) => (x / this.width) * 2 - 1;
    const toNdcY = (y: number) => 1 - (y / this.height) * 2;
    const ax = toNdcX(x1 - nx), ay = toNdcY(y1 - ny);
    const bx = toNdcX(x1 + nx), by = toNdcY(y1 + ny);
    const cx = toNdcX(x2 + nx), cy = toNdcY(y2 + ny);
    const dxn = toNdcX(x2 - nx), dyn = toNdcY(y2 - ny);
    this.pushVertex(ax, ay, color);
    this.pushVertex(bx, by, color);
    this.pushVertex(cx, cy, color);
    this.pushVertex(ax, ay, color);
    this.pushVertex(cx, cy, color);
    this.pushVertex(dxn, dyn, color);
  }

  box(bounds: AABB, matrix: Mat4 | null, color: Color, widthPx = 1.5): void {
    const { min, max } = bounds;
    const corners: Vec3[] = [
      new Vec3(min.x, min.y, min.z),
      new Vec3(max.x, min.y, min.z),
      new Vec3(max.x, min.y, max.z),
      new Vec3(min.x, min.y, max.z),
      new Vec3(min.x, max.y, min.z),
      new Vec3(max.x, max.y, min.z),
      new Vec3(max.x, max.y, max.z),
      new Vec3(min.x, max.y, max.z),
    ];
    if (matrix) for (const c of corners) c.applyMat4(matrix.m);
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    for (const [i, j] of edges) this.line(corners[i], corners[j], color, widthPx);
  }

  circle(center: Vec3, axis: Vec3, radius: number, color: Color, widthPx = 2, segments = 48): void {
    const a = axis.clone().normalize();
    const up = Math.abs(a.y) > 0.9 ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0);
    const tangent = new Vec3().copy(up).cross(a).normalize();
    const bitangent = new Vec3().copy(a).cross(tangent);
    let prev = center.clone().addScaled(tangent, radius);
    for (let i = 1; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const p = center
        .clone()
        .addScaled(tangent, Math.cos(angle) * radius)
        .addScaled(bitangent, Math.sin(angle) * radius);
      this.line(prev, p, color, widthPx);
      prev = p;
    }
  }

  flush(): void {
    if (!this.camera || this.vertexCount === 0) return;
    const gl = this.device.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.program.use();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data.subarray(0, this.vertexCount * 6));
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    this.vertexCount = 0;
  }

  dispose(): void {
    const gl = this.device.gl;
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program.program);
  }
}
