/**
 * glTF 2.0 / GLB importer.
 *
 * Supports the parts of the spec that describe renderable geometry, PBR
 * materials, embedded textures, the node hierarchy and node animations:
 *
 *   - `.glb` (binary container) and `.gltf` (JSON, buffers as data URIs)
 *   - accessors with interleaved buffer views, normalized integer attributes
 *     and sparse substitution
 *   - triangle lists, strips and fans (other primitive modes are reported and
 *     skipped)
 *   - POSITION / NORMAL / TEXCOORD_0 / COLOR_0 / indices, with generated
 *     normals when the file omits them
 *   - pbrMetallicRoughness factors + base colour, normal and
 *     metallic-roughness textures, emissive, alpha mode and double-sidedness
 *   - node transforms as TRS or a 4x4 matrix (decomposed)
 *   - animation channels for translation / rotation / scale, split per node so
 *     the engine's per-entity AnimationPlayer can drive them
 *
 * Not supported yet (reported as warnings): skins/skeletal animation, morph
 * targets, KHR_draco_mesh_compression, KHR_texture_basisu, external buffer or
 * image files, and STEP/CUBICSPLINE timing (approximated by linear keys).
 */

import { AABB, Quat, Vec3 } from '@astra/math';
import type { MeshData } from '@astra/renderer';
import type { AnimationClipJson, AnimationTrackJson, KeyframeJson } from '@astra/animation';

export class GltfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GltfError';
  }
}

export interface ImportedMaterialJson {
  id: string;
  name: string;
  albedo: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive: [number, number, number, number];
  emissiveStrength: number;
  albedoTexture: string;
  normalTexture: string;
  roughnessTexture: string;
  normalStrength: number;
  opacity: number;
  transparent: boolean;
  doubleSided: boolean;
  unlit: boolean;
  castShadow: boolean;
  ao: number;
}

export interface ImportedTexture {
  id: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  srgb: boolean;
}

export interface ImportedMesh {
  id: string;
  name: string;
  /** Material id this primitive should be rendered with. */
  materialId: string;
  data: MeshData;
}

export interface ImportedNode {
  index: number;
  name: string;
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
  meshIds: string[];
  children: ImportedNode[];
}

export interface ImportedAnimationClip {
  id: string;
  name: string;
  /** glTF node index the clip drives. */
  nodeIndex: number;
  clip: AnimationClipJson;
}

export interface ImportStats {
  nodes: number;
  meshes: number;
  primitives: number;
  vertices: number;
  triangles: number;
  materials: number;
  textures: number;
  animations: number;
  skinnedNodes: number;
}

export interface ImportedModel {
  name: string;
  generator: string;
  nodes: ImportedNode[];
  flatNodes: ImportedNode[];
  meshes: ImportedMesh[];
  materials: ImportedMaterialJson[];
  textures: ImportedTexture[];
  animations: ImportedAnimationClip[];
  stats: ImportStats;
  warnings: string[];
}

// --------------------------------------------------------------------- types

type Json = any;

interface GltfContext {
  gltf: Json;
  bin: Uint8Array | undefined;
  buffers: Uint8Array[];
  name: string;
  warnings: string[];
  materials: ImportedMaterialJson[];
  textures: ImportedTexture[];
  textureIndexById: string[];
}

const COMPONENT_TYPES: Record<number, { size: number; read: (v: DataView, o: number) => number; norm: number }> = {
  5120: { size: 1, read: (v, o) => v.getInt8(o), norm: 127 },
  5121: { size: 1, read: (v, o) => v.getUint8(o), norm: 255 },
  5122: { size: 2, read: (v, o) => v.getInt16(o, true), norm: 32767 },
  5123: { size: 2, read: (v, o) => v.getUint16(o, true), norm: 65535 },
  5125: { size: 4, read: (v, o) => v.getUint32(o, true), norm: 1 },
  5126: { size: 4, read: (v, o) => v.getFloat32(o, true), norm: 1 },
};

const ITEM_SIZES: Record<string, number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

// ------------------------------------------------------------------ entry

export interface ParseOptions {
  /** Overrides the asset name recorded in id prefixes. */
  name?: string;
}

/** Parse a `.glb`/`.gltf` payload into engine-ready meshes, materials and nodes. */
export function parseGltf(input: ArrayBuffer | Uint8Array | string, options: ParseOptions = {}): ImportedModel {
  const container = decodeContainer(input, options.name);
  const name = sanitize(options.name ?? container.name ?? 'model');

  const ctx: GltfContext = {
    gltf: container.json,
    bin: container.bin,
    buffers: [],
    name,
    warnings: [],
    materials: [],
    textures: [],
    textureIndexById: [],
  };

  if (typeof ctx.gltf?.asset?.version !== 'string') {
    ctx.warnings.push('Missing asset.version — interpreting the file as glTF 2.0');
  } else if (!ctx.gltf.asset.version.startsWith('2')) {
    throw new GltfError(`Only glTF 2.x is supported (file declares ${ctx.gltf.asset.version})`);
  }
  if (Array.isArray(ctx.gltf.extensionsRequired) && ctx.gltf.extensionsRequired.length > 0) {
    const unsupported = ctx.gltf.extensionsRequired.filter(
      (ext: string) => !['KHR_materials_emissive_strength', 'KHR_materials_unlit'].includes(ext),
    );
    if (unsupported.length > 0) {
      throw new GltfError(`Required extension(s) not supported: ${unsupported.join(', ')}`);
    }
  }

  resolveBuffers(ctx);
  buildMaterials(ctx);

  const meshCache = new Map<string, ImportedMesh>();
  const meshes: ImportedMesh[] = [];
  const flatNodes: ImportedNode[] = [];
  let skinnedNodes = 0;

  const buildNode = (index: number, depth = 0): ImportedNode => {
    if (depth > 128) throw new GltfError('Node hierarchy is deeper than 128 levels (cycle?)');
    const node = ctx.gltf.nodes?.[index] ?? {};
    const transform = nodeTransform(node);
    const meshIds: string[] = [];
    if (Number.isInteger(node.mesh)) {
      if (node.skin !== undefined) {
        skinnedNodes++;
        warn(ctx, 'Skins/skeletal animation are not supported yet — the node is imported as a static mesh');
      }
      const primitives = ctx.gltf.meshes?.[node.mesh]?.primitives ?? [];
      primitives.forEach((primitive: Json, primIndex: number) => {
        const mesh = importPrimitive(ctx, node.mesh, primIndex, primitive, meshCache);
        if (mesh) {
          meshIds.push(mesh.id);
          if (!meshes.includes(mesh)) meshes.push(mesh);
        }
      });
    }
    const imported: ImportedNode = {
      index,
      name: typeof node.name === 'string' && node.name.length > 0 ? node.name : `Node ${index}`,
      ...transform,
      meshIds,
      children: [],
    };
    flatNodes.push(imported);
    const children: number[] = Array.isArray(node.children) ? node.children : [];
    for (const child of children) imported.children.push(buildNode(child, depth + 1));
    return imported;
  };

  const sceneIndex = Number.isInteger(ctx.gltf.scene) ? ctx.gltf.scene : 0;
  const scene = ctx.gltf.scenes?.[sceneIndex];
  let roots: number[] = Array.isArray(scene?.nodes) ? scene.nodes : [];
  if (roots.length === 0) {
    roots = (ctx.gltf.nodes ?? [])
      .map((_: Json, i: number) => i)
      .filter((i: number) => !(ctx.gltf.nodes ?? []).some((n: Json) => Array.isArray(n.children) && n.children.includes(i)));
  }
  const nodes = roots.map((index: number) => buildNode(index));

  const animations = importAnimations(ctx, flatNodes);

  let vertices = 0;
  let triangles = 0;
  for (const mesh of meshes) {
    vertices += mesh.data.positions.length / 3;
    triangles += mesh.data.indices.length / 3;
  }

  return {
    name,
    generator: typeof ctx.gltf.asset?.generator === 'string' ? ctx.gltf.asset.generator : '',
    nodes,
    flatNodes,
    meshes,
    materials: ctx.materials,
    textures: ctx.textures,
    animations,
    stats: {
      nodes: flatNodes.length,
      meshes: meshes.length,
      primitives: meshes.length,
      vertices,
      triangles,
      materials: ctx.materials.length,
      textures: ctx.textures.length,
      animations: animations.length,
      skinnedNodes,
    },
    warnings: ctx.warnings,
  };
}

// -------------------------------------------------------------- container

interface Container {
  json: Json;
  bin: Uint8Array | undefined;
  name: string;
}

function decodeContainer(input: ArrayBuffer | Uint8Array | string, name?: string): Container {
  if (typeof input === 'string') {
    return { json: parseJson(input), bin: undefined, name: name ?? 'model' };
  }
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength >= 20) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) === GLB_MAGIC) {
      const version = view.getUint32(4, true);
      if (version !== 2) throw new GltfError(`Unsupported GLB container version ${version}`);
      const total = Math.min(view.getUint32(8, true), bytes.byteLength);
      let offset = 12;
      let json: Json = null;
      let bin: Uint8Array | undefined;
      while (offset + 8 <= total) {
        const length = view.getUint32(offset, true);
        const type = view.getUint32(offset + 4, true);
        const start = offset + 8;
        const end = start + length;
        if (end > bytes.byteLength) throw new GltfError('GLB chunk is truncated');
        if (type === CHUNK_JSON) {
          json = parseJson(new TextDecoder().decode(bytes.subarray(start, end)));
        } else if (type === CHUNK_BIN) {
          bin = bytes.subarray(start, end);
        }
        offset = end;
      }
      if (!json) throw new GltfError('GLB container has no JSON chunk');
      return { json, bin, name: name ?? 'model' };
    }
  }
  const text = new TextDecoder().decode(bytes);
  if (text.trimStart().startsWith('{')) {
    return { json: parseJson(text), bin: undefined, name: name ?? 'model' };
  }
  throw new GltfError('File is not a GLB container or glTF JSON document');
}

function parseJson(text: string): Json {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new GltfError(`Invalid glTF JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function resolveBuffers(ctx: GltfContext): void {
  const buffers: Json[] = Array.isArray(ctx.gltf.buffers) ? ctx.gltf.buffers : [];
  ctx.buffers = buffers.map((buffer, index) => {
    const uri = buffer?.uri;
    if (typeof uri === 'string') {
      if (!uri.startsWith('data:')) {
        throw new GltfError(
          `Buffer ${index} points at the external file "${uri}". Re-export the model as .glb or with embedded buffers.`,
        );
      }
      return decodeDataUri(uri).bytes;
    }
    if (ctx.bin) return ctx.bin;
    throw new GltfError(`Buffer ${index} has no URI and no GLB binary chunk`);
  });
}

function decodeDataUri(uri: string): { mimeType: string; bytes: Uint8Array } {
  const comma = uri.indexOf(',');
  if (comma < 0) throw new GltfError('Malformed data URI');
  const header = uri.slice(5, comma);
  const payload = uri.slice(comma + 1);
  const mimeType = header.split(';')[0] || 'application/octet-stream';
  if (header.includes(';base64')) {
    return { mimeType, bytes: base64ToBytes(payload) };
  }
  return { mimeType, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
}

function base64ToBytes(input: string): Uint8Array {
  const binary = atob(input);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

// -------------------------------------------------------------- accessors

interface AccessorData {
  count: number;
  itemSize: number;
  /** Interleaved-free float values, normalized integers already scaled. */
  values: Float32Array;
  /** Raw integer values (indices), zero-filled for float accessors. */
  integers: Uint32Array;
}

function readAccessor(ctx: GltfContext, index: number): AccessorData {
  const gltf = ctx.gltf;
  const accessor = gltf.accessors?.[index];
  if (!accessor) throw new GltfError(`Accessor ${index} does not exist`);

  const itemSize = ITEM_SIZES[accessor.type] ?? 0;
  if (itemSize === 0) throw new GltfError(`Accessor ${index} has unsupported type ${accessor.type}`);
  const component = COMPONENT_TYPES[accessor.componentType];
  if (!component) throw new GltfError(`Accessor ${index} has unsupported componentType ${accessor.componentType}`);

  const count = Number(accessor.count ?? 0);
  const values = new Float32Array(count * itemSize);
  const integers = new Uint32Array(count * itemSize);

  if (accessor.bufferView !== undefined) {
    const bufferView = gltf.bufferViews?.[accessor.bufferView];
    if (!bufferView) throw new GltfError(`Accessor ${index} references a missing bufferView`);
    const buffer = ctx.buffers[bufferView.buffer];
    if (!buffer) throw new GltfError(`Accessor ${index} references a missing buffer`);
    const elementSize = component.size * itemSize;
    const stride = bufferView.byteStride && bufferView.byteStride > 0 ? bufferView.byteStride : elementSize;
    const base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < itemSize; c++) {
        const at = base + i * stride + c * component.size;
        if (at + component.size > buffer.byteLength) throw new GltfError(`Accessor ${index} overruns its buffer`);
        const raw = component.read(view, at);
        const normalized = accessor.normalized ? raw / component.norm : raw;
        values[i * itemSize + c] = normalized;
        integers[i * itemSize + c] = accessor.normalized ? Math.max(0, Math.round(raw)) : raw >>> 0;
      }
    }
  }

  const sparse = accessor.sparse;
  if (sparse) {
    const sparseIndices = readSparseComponent(ctx, sparse.indices, sparse.count);
    const sparseValues = readSparseComponent(ctx, sparse.values, sparse.count * itemSize);
    for (let i = 0; i < sparse.count; i++) {
      const target = sparseIndices[i];
      for (let c = 0; c < itemSize; c++) {
        values[target * itemSize + c] = sparseValues[i * itemSize + c];
      }
    }
  }

  return { count, itemSize, values, integers };
}

function readSparseComponent(ctx: GltfContext, view: Json, count: number): Float32Array {
  const out = new Float32Array(count);
  const bufferView = ctx.gltf.bufferViews?.[view.bufferView];
  const buffer = ctx.buffers[bufferView?.buffer ?? -1];
  if (!bufferView || !buffer) throw new GltfError('Sparse accessor references a missing buffer');
  const component = COMPONENT_TYPES[view.componentType];
  if (!component) throw new GltfError('Sparse accessor has an unsupported componentType');
  const data = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const base = (bufferView.byteOffset ?? 0) + (view.byteOffset ?? 0);
  for (let i = 0; i < count; i++) out[i] = component.read(data, base + i * component.size);
  return out;
}

// ---------------------------------------------------------------- materials

function buildMaterials(ctx: GltfContext): void {
  const gltf = ctx.gltf;
  const materials: Json[] = Array.isArray(gltf.materials) ? gltf.materials : [];
  ctx.materials = materials.map((material, index) => {
    const pbr = material?.pbrMetallicRoughness ?? {};
    const baseColor: number[] = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
    const emissive: number[] = Array.isArray(material?.emissiveFactor) ? material.emissiveFactor : [0, 0, 0];
    const emissiveStrength =
      typeof material?.extensions?.KHR_materials_emissive_strength?.emissiveStrength === 'number'
        ? material.extensions.KHR_materials_emissive_strength.emissiveStrength
        : 1;
    const alphaMode: string = material?.alphaMode ?? 'OPAQUE';
    const transparent = alphaMode === 'BLEND';
    const baseColorTexture = textureIdFor(ctx, pbr.baseColorTexture);
    const normalTexture = textureIdFor(ctx, material?.normalTexture);
    const metallicRoughnessTexture = textureIdFor(ctx, pbr.metallicRoughnessTexture);

    return {
      id: `gltf:${ctx.name}:mat:${index}`,
      name: typeof material?.name === 'string' && material.name.length > 0 ? material.name : `Material ${index}`,
      albedo: [baseColor[0] ?? 1, baseColor[1] ?? 1, baseColor[2] ?? 1, baseColor[3] ?? 1],
      metallic: typeof pbr.metallicFactor === 'number' ? pbr.metallicFactor : 1,
      roughness: typeof pbr.roughnessFactor === 'number' ? pbr.roughnessFactor : 1,
      emissive: [emissive[0] ?? 0, emissive[1] ?? 0, emissive[2] ?? 0, 1],
      emissiveStrength: emissiveStrength > 1 ? emissiveStrength - 1 : 0,
      albedoTexture: baseColorTexture,
      normalTexture,
      roughnessTexture: metallicRoughnessTexture,
      normalStrength: typeof material?.normalTexture?.scale === 'number' ? material.normalTexture.scale : 1,
      opacity: transparent ? baseColor[3] ?? 1 : 1,
      transparent,
      doubleSided: material?.doubleSided === true,
      unlit: material?.extensions?.KHR_materials_unlit !== undefined,
      castShadow: alphaMode !== 'BLEND',
      ao: 1,
    } satisfies ImportedMaterialJson;
  });
}

function textureIdFor(ctx: GltfContext, info: Json | undefined): string {
  if (!info || !Number.isInteger(info.index)) return '';
  if (info.texCoord !== undefined && info.texCoord !== 0) {
    warn(ctx, 'Only TEXCOORD_0 is supported — a texture reference on another UV set was ignored');
    return '';
  }
  const textureIndex = info.index as number;
  const cached = ctx.textureIndexById[textureIndex];
  if (cached) return cached;

  const texture = ctx.gltf.textures?.[textureIndex];
  const sourceIndex = texture?.source;
  const image = Number.isInteger(sourceIndex) ? ctx.gltf.images?.[sourceIndex] : undefined;
  const id = `gltf:${ctx.name}:tex:${textureIndex}`;
  if (!image) {
    warn(ctx, `Texture ${textureIndex} has no image source`);
    return '';
  }

  let bytes: Uint8Array | undefined;
  let mimeType = typeof image.mimeType === 'string' ? image.mimeType : 'image/png';
  if (typeof image.uri === 'string') {
    if (image.uri.startsWith('data:')) {
      const decoded = decodeDataUri(image.uri);
      bytes = decoded.bytes;
      if (decoded.mimeType.startsWith('image/')) mimeType = decoded.mimeType;
    } else {
      warn(ctx, `Image "${image.uri}" is an external file; only embedded textures are supported`);
      return '';
    }
  } else if (Number.isInteger(image.bufferView)) {
    const bufferView = ctx.gltf.bufferViews?.[image.bufferView];
    const buffer = ctx.buffers[bufferView?.buffer ?? -1];
    if (!bufferView || !buffer) {
      warn(ctx, `Image ${sourceIndex} references a missing bufferView`);
      return '';
    }
    const start = bufferView.byteOffset ?? 0;
    bytes = buffer.subarray(start, start + bufferView.byteLength);
  }
  if (!bytes || bytes.byteLength === 0) {
    warn(ctx, `Image ${sourceIndex} has no data`);
    return '';
  }

  ctx.textures.push({
    id,
    name: typeof image.name === 'string' ? image.name : `Texture ${textureIndex}`,
    mimeType,
    bytes,
    srgb: true,
  });
  ctx.textureIndexById[textureIndex] = id;
  return id;
}

// ------------------------------------------------------------------- meshes

function importPrimitive(
  ctx: GltfContext,
  meshIndex: number,
  primitiveIndex: number,
  primitive: Json,
  cache: Map<string, ImportedMesh>,
): ImportedMesh | null {
  const key = `${meshIndex}:${primitiveIndex}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const mode = primitive?.mode ?? 4;
  if (![4, 5, 6].includes(mode)) {
    warn(ctx, `Primitive ${key} uses mode ${mode} (points/lines) — skipped`);
    return null;
  }
  const attributes = primitive?.attributes ?? {};
  if (attributes.POSITION === undefined) {
    warn(ctx, `Primitive ${key} has no POSITION attribute — skipped`);
    return null;
  }

  const positions = readAccessor(ctx, attributes.POSITION).values;
  const vertexCount = positions.length / 3;
  const normalsAccessor = attributes.NORMAL !== undefined ? readAccessor(ctx, attributes.NORMAL).values : null;
  const uvAccessor = attributes.TEXCOORD_0 !== undefined ? readAccessor(ctx, attributes.TEXCOORD_0).values : null;
  const colorAccessor = attributes.COLOR_0 !== undefined ? readAccessor(ctx, attributes.COLOR_0) : null;

  const uvs = new Float32Array(vertexCount * 2);
  if (uvAccessor) {
    for (let i = 0; i < vertexCount; i++) {
      uvs[i * 2] = uvAccessor[i * (uvAccessor.length / vertexCount) + 0] ?? 0;
      uvs[i * 2 + 1] = uvAccessor[i * (uvAccessor.length / vertexCount) + 1] ?? 0;
    }
  }

  const colors = new Float32Array(vertexCount * 3).fill(1);
  if (colorAccessor) {
    const itemSize = colorAccessor.itemSize;
    for (let i = 0; i < vertexCount; i++) {
      colors[i * 3] = colorAccessor.values[i * itemSize] ?? 1;
      colors[i * 3 + 1] = colorAccessor.values[i * itemSize + 1] ?? 1;
      colors[i * 3 + 2] = colorAccessor.values[i * itemSize + 2] ?? 1;
    }
  }

  let indices: Uint32Array;
  if (primitive.index !== undefined) {
    const accessor = readAccessor(ctx, primitive.index);
    const raw = new Uint32Array(accessor.count);
    for (let i = 0; i < accessor.count; i++) raw[i] = accessor.integers[i] || accessor.values[i];
    indices = raw;
  } else {
    indices = new Uint32Array(vertexCount);
    for (let i = 0; i < vertexCount; i++) indices[i] = i;
  }
  if (mode !== 4) indices = convertTopology(indices, mode);

  const normals = normalsAccessor ? new Float32Array(normalsAccessor) : computeNormals(positions, indices);
  const bounds = AABB.fromArray(positions);

  const id = `gltf:${ctx.name}:mesh:${meshIndex}:${primitiveIndex}`;
  const mesh: ImportedMesh = {
    id,
    name: `${ctx.gltf.meshes?.[meshIndex]?.name ?? `Mesh ${meshIndex}`}${primitiveIndex > 0 ? ` #${primitiveIndex}` : ''}`,
    materialId:
      Number.isInteger(primitive.material) && ctx.materials[primitive.material]
        ? ctx.materials[primitive.material].id
        : ctx.materials[0]?.id ?? 'default',
    data: {
      positions,
      normals,
      uvs,
      colors,
      indices,
      bounds,
      name: `gltf:${ctx.name}:${meshIndex}:${primitiveIndex}`,
    },
  };
  cache.set(key, mesh);
  return mesh;
}

function convertTopology(indices: Uint32Array, mode: number): Uint32Array {
  const out: number[] = [];
  if (mode === 5) {
    for (let i = 0; i + 2 < indices.length; i++) {
      if (i % 2 === 0) out.push(indices[i], indices[i + 1], indices[i + 2]);
      else out.push(indices[i + 1], indices[i], indices[i + 2]);
    }
  } else {
    for (let i = 1; i + 1 < indices.length; i++) out.push(indices[0], indices[i], indices[i + 1]);
  }
  return new Uint32Array(out);
}

function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const index of [a, b, c]) {
      normals[index] += nx;
      normals[index + 1] += ny;
      normals[index + 2] += nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= length;
    normals[i + 1] /= length;
    normals[i + 2] /= length;
  }
  return normals;
}

// -------------------------------------------------------------------- nodes

function nodeTransform(node: Json): {
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
} {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) {
    return decomposeMatrix(node.matrix as number[]);
  }
  const t = Array.isArray(node.translation) ? node.translation : [0, 0, 0];
  const r = Array.isArray(node.rotation) ? node.rotation : [0, 0, 0, 1];
  const s = Array.isArray(node.scale) ? node.scale : [1, 1, 1];
  const q = new Quat(r[0] ?? 0, r[1] ?? 0, r[2] ?? 0, r[3] ?? 1);
  if (q.length() > 1e-6) q.normalize();
  else q.set(0, 0, 0, 1);
  return {
    position: [t[0] ?? 0, t[1] ?? 0, t[2] ?? 0],
    rotation: [q.x, q.y, q.z, q.w],
    scale: [s[0] ?? 1, s[1] ?? 1, s[2] ?? 1],
  };
}

/** Column-major 4x4 (glTF) → translation, rotation, scale. */
function decomposeMatrix(m: number[]): {
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
} {
  const position: [number, number, number] = [m[12] ?? 0, m[13] ?? 0, m[14] ?? 0];
  let sx = Math.hypot(m[0], m[1], m[2]);
  const sy = Math.hypot(m[4], m[5], m[6]);
  const sz = Math.hypot(m[8], m[9], m[10]);
  const det =
    m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[4] * (m[1] * m[10] - m[2] * m[9]) +
    m[8] * (m[1] * m[6] - m[2] * m[5]);
  if (det < 0) sx = -sx;

  const r00 = m[0] / (sx || 1);
  const r10 = m[1] / (sx || 1);
  const r20 = m[2] / (sx || 1);
  const r01 = m[4] / (sy || 1);
  const r11 = m[5] / (sy || 1);
  const r21 = m[6] / (sy || 1);
  const r02 = m[8] / (sz || 1);
  const r12 = m[9] / (sz || 1);
  const r22 = m[10] / (sz || 1);

  const trace = r00 + r11 + r22;
  let x = 0;
  let y = 0;
  let z = 0;
  let w = 1;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    w = 0.25 * s;
    x = (r21 - r12) / s;
    y = (r02 - r20) / s;
    z = (r10 - r01) / s;
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
    w = (r21 - r12) / s;
    x = 0.25 * s;
    y = (r01 + r10) / s;
    z = (r02 + r20) / s;
  } else if (r11 > r22) {
    const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
    w = (r02 - r20) / s;
    x = (r01 + r10) / s;
    y = 0.25 * s;
    z = (r12 + r21) / s;
  } else {
    const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
    w = (r10 - r01) / s;
    x = (r02 + r20) / s;
    y = (r12 + r21) / s;
    z = 0.25 * s;
  }
  return { position, rotation: [x, y, z, w], scale: [sx, sy, sz] };
}

// --------------------------------------------------------------- animations

function importAnimations(ctx: GltfContext, nodes: ImportedNode[]): ImportedAnimationClip[] {
  const gltf = ctx.gltf;
  const knownNodes = new Set(nodes.map((n) => n.index));
  const animations: ImportedAnimationClip[] = [];
  const list: Json[] = Array.isArray(gltf.animations) ? gltf.animations : [];

  list.forEach((animation, animationIndex) => {
    const name: string = typeof animation?.name === 'string' && animation.name.length > 0 ? animation.name : `Anim ${animationIndex}`;
    const perNode = new Map<number, AnimationTrackJson[]>();
    let maxDuration = 0;

    for (const channel of animation?.channels ?? []) {
      const path = channel?.target?.path;
      const nodeIndex = channel?.target?.node;
      if (!['translation', 'rotation', 'scale'].includes(path) || !Number.isInteger(nodeIndex)) continue;
      if (!knownNodes.has(nodeIndex)) continue;
      const sampler = animation?.samplers?.[channel.sampler];
      if (!sampler) continue;
      const input = readAccessor(ctx, sampler.input);
      const output = readAccessor(ctx, sampler.output);
      const interpolation: string = sampler.interpolation ?? 'LINEAR';
      const stride = interpolation === 'CUBICSPLINE' ? 3 : 1;
      const valueOffset = interpolation === 'CUBICSPLINE' ? 1 : 0;
      if (interpolation !== 'LINEAR') {
        warn(ctx, `${interpolation} interpolation is approximated with linear keys`);
      }

      const keys: KeyframeJson[] = [];
      for (let i = 0; i < input.count; i++) {
        const t = input.values[i];
        const base = (i * stride + valueOffset) * output.itemSize;
        const value: number[] = [];
        for (let c = 0; c < output.itemSize; c++) value.push(output.values[base + c]);
        keys.push({ t, v: value });
        maxDuration = Math.max(maxDuration, t);
      }
      const track: AnimationTrackJson = {
        channel: path === 'translation' ? 'position' : path === 'rotation' ? 'rotation' : 'scale',
        keys,
      };
      const bucket = perNode.get(nodeIndex) ?? [];
      bucket.push(track);
      perNode.set(nodeIndex, bucket);
    }

    for (const [nodeIndex, tracks] of perNode) {
      animations.push({
        id: `gltf:${ctx.name}:anim:${animationIndex}:node:${nodeIndex}`,
        name: `${name} · ${nodes.find((n) => n.index === nodeIndex)?.name ?? `Node ${nodeIndex}`}`,
        nodeIndex,
        clip: {
          id: `gltf:${ctx.name}:anim:${animationIndex}:node:${nodeIndex}`,
          name: `${name} · ${nodes.find((n) => n.index === nodeIndex)?.name ?? `Node ${nodeIndex}`}`,
          duration: maxDuration,
          loop: true,
          tracks,
        },
      });
    }
  });

  return animations;
}

// ----------------------------------------------------------------- helpers

function warn(ctx: GltfContext, message: string): void {
  if (!ctx.warnings.includes(message)) ctx.warnings.push(message);
}

function sanitize(name: string): string {
  const cleaned = name
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/[^a-z0-9-_]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return cleaned.length > 0 ? cleaned : 'model';
}

/** Convenience for tests/tools: convert an XYZ triple into a Vec3. */
export function vec3From(values: ArrayLike<number>, offset = 0): Vec3 {
  return new Vec3(values[offset], values[offset + 1], values[offset + 2]);
}
