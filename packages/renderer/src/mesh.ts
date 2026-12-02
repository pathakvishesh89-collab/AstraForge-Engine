import { AABB, Vec3 } from '@astra/math';
import type { GLDevice } from './device';
import { log } from '@astra/core';

/** CPU-side mesh data. Indexed, with position / normal / uv / vertex-color. */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  bounds: AABB;
  name: string;
}

export class MeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(
    px: number, py: number, pz: number,
    nx: number, ny: number, nz: number,
    u: number, v: number,
    r = 1, g = 1, b = 1,
  ): number {
    const index = this.vertexCount;
    this.positions.push(px, py, pz);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    this.colors.push(r, g, b);
    return index;
  }

  tri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  /** Add a planar quad from 4 corners (counter-clockwise seen from the front). */
  addQuad(
    corners: [Vec3, Vec3, Vec3, Vec3],
    normal: Vec3,
    uvs: [number, number][],
    color: [number, number, number] = [1, 1, 1],
  ): void {
    const [a, b, c, d] = corners;
    const i0 = this.vertex(a.x, a.y, a.z, normal.x, normal.y, normal.z, uvs[0][0], uvs[0][1], ...color);
    const i1 = this.vertex(b.x, b.y, b.z, normal.x, normal.y, normal.z, uvs[1][0], uvs[1][1], ...color);
    const i2 = this.vertex(c.x, c.y, c.z, normal.x, normal.y, normal.z, uvs[2][0], uvs[2][1], ...color);
    const i3 = this.vertex(d.x, d.y, d.z, normal.x, normal.y, normal.z, uvs[3][0], uvs[3][1], ...color);
    this.quad(i0, i1, i2, i3);
  }

  build(name = 'mesh'): MeshData {
    // Guarantee outward-facing winding: compare each triangle's geometric normal
    // with the interpolated vertex normal and flip when they disagree.
    const pos = this.positions;
    const nor = this.normals;
    const idx = this.indices;
    for (let i = 0; i < idx.length; i += 3) {
      const ia = idx[i], ib = idx[i + 1], ic = idx[i + 2];
      const ax = pos[ia * 3], ay = pos[ia * 3 + 1], az = pos[ia * 3 + 2];
      const bx = pos[ib * 3], by = pos[ib * 3 + 1], bz = pos[ib * 3 + 2];
      const cx = pos[ic * 3], cy = pos[ic * 3 + 1], cz = pos[ic * 3 + 2];
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const vnx = nor[ia * 3] + nor[ib * 3] + nor[ic * 3];
      const vny = nor[ia * 3 + 1] + nor[ib * 3 + 1] + nor[ic * 3 + 1];
      const vnz = nor[ia * 3 + 2] + nor[ib * 3 + 2] + nor[ic * 3 + 2];
      if (nx * vnx + ny * vny + nz * vnz < 0) {
        idx[i + 1] = ic;
        idx[i + 2] = ib;
      }
    }

    const positions = new Float32Array(pos);
    const normals = new Float32Array(nor);
    const uvs = new Float32Array(this.uvs);
    const colors = new Float32Array(this.colors);
    const indices = new Uint32Array(idx);
    return {
      positions,
      normals,
      uvs,
      colors,
      indices,
      bounds: AABB.fromArray(positions),
      name,
    };
  }
}

const V = (x: number, y: number, z: number) => new Vec3(x, y, z);

// ------------------------------------------------------------------ primitives

export function createCube(size = 1): MeshData {
  const h = size / 2;
  const b = new MeshBuilder();
  const faces: { n: Vec3; corners: [Vec3, Vec3, Vec3, Vec3] }[] = [
    { n: V(0, 0, 1), corners: [V(-h, -h, h), V(h, -h, h), V(h, h, h), V(-h, h, h)] },
    { n: V(0, 0, -1), corners: [V(h, -h, -h), V(-h, -h, -h), V(-h, h, -h), V(h, h, -h)] },
    { n: V(1, 0, 0), corners: [V(h, -h, h), V(h, -h, -h), V(h, h, -h), V(h, h, h)] },
    { n: V(-1, 0, 0), corners: [V(-h, -h, -h), V(-h, -h, h), V(-h, h, h), V(-h, h, -h)] },
    { n: V(0, 1, 0), corners: [V(-h, h, h), V(h, h, h), V(h, h, -h), V(-h, h, -h)] },
    { n: V(0, -1, 0), corners: [V(-h, -h, -h), V(h, -h, -h), V(h, -h, h), V(-h, -h, h)] },
  ];
  const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const f of faces) b.addQuad(f.corners, f.n, uv);
  return b.build('Cube');
}

export function createPlane(size = 1, subdivisions = 1): MeshData {
  const b = new MeshBuilder();
  const n = Math.max(1, subdivisions);
  const step = size / n;
  const half = size / 2;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const x0 = -half + x * step;
      const z0 = -half + z * step;
      const i0 = b.vertex(x0, 0, z0, 0, 1, 0, x / n, z / n);
      const i1 = b.vertex(x0 + step, 0, z0, 0, 1, 0, (x + 1) / n, z / n);
      const i2 = b.vertex(x0 + step, 0, z0 + step, 0, 1, 0, (x + 1) / n, (z + 1) / n);
      const i3 = b.vertex(x0, 0, z0 + step, 0, 1, 0, x / n, (z + 1) / n);
      b.quad(i0, i1, i2, i3);
    }
  }
  return b.build('Plane');
}

export function createSphere(radius = 0.5, segments = 32, rings = 20): MeshData {
  const b = new MeshBuilder();
  const rowLen = segments + 1;
  for (let y = 0; y <= rings; y++) {
    const v = y / rings;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const theta = u * Math.PI * 2;
      const nx = sinPhi * Math.cos(theta);
      const ny = cosPhi;
      const nz = sinPhi * Math.sin(theta);
      b.vertex(nx * radius, ny * radius, nz * radius, nx, ny, nz, u, 1 - v);
    }
  }
  for (let y = 0; y < rings; y++) {
    for (let x = 0; x < segments; x++) {
      const a = y * rowLen + x;
      const bb = a + rowLen;
      b.quad(a, a + 1, bb + 1, bb);
    }
  }
  return b.build('Sphere');
}

export function createCylinder(radiusTop = 0.5, radiusBottom = 0.5, height = 1, segments = 24, capped = true): MeshData {
  const b = new MeshBuilder();
  const halfH = height / 2;
  const slope = (radiusBottom - radiusTop) / height;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const theta = u * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    // normal accounts for the taper
    const n = new Vec3(cos, slope, sin).normalize();
    b.vertex(cos * radiusTop, halfH, sin * radiusTop, n.x, n.y, n.z, u, 1);
    b.vertex(cos * radiusBottom, -halfH, sin * radiusBottom, n.x, n.y, n.z, u, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    b.quad(a, a + 2, a + 3, a + 1);
  }
  if (capped) {
    const topCenter = b.vertex(0, halfH, 0, 0, 1, 0, 0.5, 0.5);
    for (let i = 0; i < segments; i++) {
      const u = i / segments;
      const u2 = (i + 1) / segments;
      const a = b.vertex(Math.cos(u * Math.PI * 2) * radiusTop, halfH, Math.sin(u * Math.PI * 2) * radiusTop, 0, 1, 0, 0.5 + Math.cos(u * Math.PI * 2) * 0.5, 0.5 + Math.sin(u * Math.PI * 2) * 0.5);
      const c = b.vertex(Math.cos(u2 * Math.PI * 2) * radiusTop, halfH, Math.sin(u2 * Math.PI * 2) * radiusTop, 0, 1, 0, 0.5 + Math.cos(u2 * Math.PI * 2) * 0.5, 0.5 + Math.sin(u2 * Math.PI * 2) * 0.5);
      b.tri(topCenter, a, c);
    }
    const bottomCenter = b.vertex(0, -halfH, 0, 0, -1, 0, 0.5, 0.5);
    for (let i = 0; i < segments; i++) {
      const u = i / segments;
      const u2 = (i + 1) / segments;
      const a = b.vertex(Math.cos(u * Math.PI * 2) * radiusBottom, -halfH, Math.sin(u * Math.PI * 2) * radiusBottom, 0, -1, 0, 0.5 + Math.cos(u * Math.PI * 2) * 0.5, 0.5 + Math.sin(u * Math.PI * 2) * 0.5);
      const c = b.vertex(Math.cos(u2 * Math.PI * 2) * radiusBottom, -halfH, Math.sin(u2 * Math.PI * 2) * radiusBottom, 0, -1, 0, 0.5 + Math.cos(u2 * Math.PI * 2) * 0.5, 0.5 + Math.sin(u2 * Math.PI * 2) * 0.5);
      b.tri(bottomCenter, c, a);
    }
  }
  return b.build('Cylinder');
}

export function createCone(radius = 0.5, height = 1, segments = 24): MeshData {
  const b = new MeshBuilder();
  const halfH = height / 2;
  const slope = radius / height;
  for (let i = 0; i < segments; i++) {
    const u = i / segments;
    const u2 = (i + 1) / segments;
    const t1 = u * Math.PI * 2;
    const t2 = u2 * Math.PI * 2;
    const n1 = new Vec3(Math.cos(t1), slope, Math.sin(t1)).normalize();
    const n2 = new Vec3(Math.cos(t2), slope, Math.sin(t2)).normalize();
    const a = b.vertex(Math.cos(t1) * radius, -halfH, Math.sin(t1) * radius, n1.x, n1.y, n1.z, u, 0);
    const c = b.vertex(Math.cos(t2) * radius, -halfH, Math.sin(t2) * radius, n2.x, n2.y, n2.z, u2, 0);
    const tip = b.vertex(0, halfH, 0, (n1.x + n2.x) * 0.5, slope, (n1.z + n2.z) * 0.5, (u + u2) * 0.5, 1);
    b.tri(a, c, tip);
  }
  const center = b.vertex(0, -halfH, 0, 0, -1, 0, 0.5, 0.5);
  for (let i = 0; i < segments; i++) {
    const t1 = (i / segments) * Math.PI * 2;
    const t2 = ((i + 1) / segments) * Math.PI * 2;
    const a = b.vertex(Math.cos(t1) * radius, -halfH, Math.sin(t1) * radius, 0, -1, 0, 0, 0);
    const c = b.vertex(Math.cos(t2) * radius, -halfH, Math.sin(t2) * radius, 0, -1, 0, 1, 0);
    b.tri(center, a, c);
  }
  return b.build('Cone');
}

export function createCapsule(radius = 0.35, height = 1, segments = 24, rings = 12): MeshData {
  const b = new MeshBuilder();
  const halfH = height / 2;
  for (let y = 0; y <= rings * 2; y++) {
    const v = y / (rings * 2);
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const cy = cosPhi >= 0 ? halfH : -halfH;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const theta = u * Math.PI * 2;
      const nx = sinPhi * Math.cos(theta);
      const ny = cosPhi;
      const nz = sinPhi * Math.sin(theta);
      b.vertex(nx * radius, cy + ny * radius, nz * radius, nx, ny, nz, u, 1 - v);
    }
  }
  const rowLen = segments + 1;
  for (let y = 0; y < rings * 2; y++) {
    for (let x = 0; x < segments; x++) {
      const a = y * rowLen + x;
      b.quad(a, a + 1, a + rowLen + 1, a + rowLen);
    }
  }
  return b.build('Capsule');
}

export function createTorus(radius = 0.5, tube = 0.14, radialSegments = 20, tubularSegments = 48): MeshData {
  const b = new MeshBuilder();
  for (let j = 0; j <= radialSegments; j++) {
    const v = j / radialSegments;
    const phi = v * Math.PI * 2;
    for (let i = 0; i <= tubularSegments; i++) {
      const u = i / tubularSegments;
      const theta = u * Math.PI * 2;
      const cx = Math.cos(theta) * radius;
      const cz = Math.sin(theta) * radius;
      const nx = Math.cos(theta) * Math.cos(phi);
      const ny = Math.sin(phi);
      const nz = Math.sin(theta) * Math.cos(phi);
      b.vertex(cx + nx * tube, ny * tube, cz + nz * tube, nx, ny, nz, u, v);
    }
  }
  const rowLen = tubularSegments + 1;
  for (let j = 0; j < radialSegments; j++) {
    for (let i = 0; i < tubularSegments; i++) {
      const a = j * rowLen + i;
      b.quad(a, a + rowLen, a + rowLen + 1, a + 1);
    }
  }
  return b.build('Torus');
}

export function createQuad(width = 1, height = 1): MeshData {
  const b = new MeshBuilder();
  const hw = width / 2;
  const hh = height / 2;
  b.addQuad(
    [V(-hw, -hh, 0), V(hw, -hh, 0), V(hw, hh, 0), V(-hw, hh, 0)],
    V(0, 0, 1),
    [[0, 0], [1, 0], [1, 1], [0, 1]],
  );
  return b.build('Quad');
}

export const PRIMITIVE_FACTORIES: Record<string, { label: string; build: () => MeshData }> = {
  'primitive:cube': { label: 'Cube', build: () => createCube(1) },
  'primitive:sphere': { label: 'Sphere', build: () => createSphere(0.5, 32, 20) },
  'primitive:plane': { label: 'Plane', build: () => createPlane(1, 1) },
  'primitive:cylinder': { label: 'Cylinder', build: () => createCylinder(0.5, 0.5, 1, 28) },
  'primitive:cone': { label: 'Cone', build: () => createCone(0.5, 1, 28) },
  'primitive:capsule': { label: 'Capsule', build: () => createCapsule(0.35, 1, 24, 12) },
  'primitive:torus': { label: 'Torus', build: () => createTorus(0.5, 0.14, 20, 48) },
  'primitive:quad': { label: 'Quad', build: () => createQuad(1, 1) },
};

export const PRIMITIVE_IDS = Object.keys(PRIMITIVE_FACTORIES);

/** GPU-resident mesh. */
export class GpuMesh {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  readonly indexCount: number;
  readonly triangleCount: number;
  readonly vertexCount: number;
  readonly bounds: AABB;

  constructor(
    private device: GLDevice,
    readonly id: string,
    readonly data: MeshData,
  ) {
    const gl = device.gl;
    const vertexCount = data.positions.length / 3;
    const interleaved = new Float32Array(vertexCount * 11);
    for (let i = 0; i < vertexCount; i++) {
      const o = i * 11;
      interleaved[o] = data.positions[i * 3];
      interleaved[o + 1] = data.positions[i * 3 + 1];
      interleaved[o + 2] = data.positions[i * 3 + 2];
      interleaved[o + 3] = data.normals[i * 3] ?? 0;
      interleaved[o + 4] = data.normals[i * 3 + 1] ?? 1;
      interleaved[o + 5] = data.normals[i * 3 + 2] ?? 0;
      interleaved[o + 6] = data.uvs[i * 2] ?? 0;
      interleaved[o + 7] = data.uvs[i * 2 + 1] ?? 0;
      interleaved[o + 8] = data.colors[i * 3] ?? 1;
      interleaved[o + 9] = data.colors[i * 3 + 1] ?? 1;
      interleaved[o + 10] = data.colors[i * 3 + 2] ?? 1;
    }

    this.vao = device.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo = device.createBuffer(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const stride = 11 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 8 * 4);

    this.ibo = device.createBuffer(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.indexCount = data.indices.length;
    this.triangleCount = data.indices.length / 3;
    this.vertexCount = vertexCount;
    this.bounds = data.bounds;
  }

  draw(): void {
    const gl = this.device.gl;
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
  }

  dispose(): void {
    const gl = this.device.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.vbo);
    gl.deleteBuffer(this.ibo);
  }
}

/** Registry of every mesh the renderer can draw, keyed by asset id. */
export class MeshLibrary {
  private meshes = new Map<string, GpuMesh>();

  constructor(private readonly device: GLDevice) {
    for (const [id, factory] of Object.entries(PRIMITIVE_FACTORIES)) {
      this.add(id, factory.build());
    }
  }

  add(id: string, data: MeshData): GpuMesh {
    const existing = this.meshes.get(id);
    if (existing) existing.dispose();
    const mesh = new GpuMesh(this.device, id, data);
    this.meshes.set(id, mesh);
    return mesh;
  }

  get(id: string): GpuMesh | undefined {
    return this.meshes.get(id);
  }

  getOrFallback(id: string): GpuMesh | undefined {
    return this.meshes.get(id) ?? this.meshes.get('primitive:cube');
  }

  has(id: string): boolean {
    return this.meshes.has(id);
  }

  ids(): string[] {
    return [...this.meshes.keys()];
  }

  list(): { id: string; mesh: GpuMesh }[] {
    return [...this.meshes.entries()].map(([id, mesh]) => ({ id, mesh }));
  }

  remove(id: string): void {
    const mesh = this.meshes.get(id);
    if (!mesh) return;
    mesh.dispose();
    this.meshes.delete(id);
    log.debug(`Mesh "${id}" released`, 'renderer');
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) mesh.dispose();
    this.meshes.clear();
  }
}
