/**
 * Serialisation of imported geometry.
 *
 * Scenes keep every mesh they reference inside the scene bundle so a saved
 * project stays self-contained: primitives are rebuilt by id, imported glTF
 * geometry travels as base64 typed arrays.
 */

import { AABB } from '@astra/math';
import type { MeshData } from '@astra/renderer';

export interface SerializedMeshData {
  id: string;
  name: string;
  positions: string;
  normals: string;
  uvs: string;
  colors: string;
  indices: string;
  vertexCount: number;
}

export function serializeMeshData(id: string, data: MeshData): SerializedMeshData {
  return {
    id,
    name: data.name,
    positions: bytesToBase64(new Uint8Array(data.positions.buffer, data.positions.byteOffset, data.positions.byteLength)),
    normals: bytesToBase64(new Uint8Array(data.normals.buffer, data.normals.byteOffset, data.normals.byteLength)),
    uvs: bytesToBase64(new Uint8Array(data.uvs.buffer, data.uvs.byteOffset, data.uvs.byteLength)),
    colors: bytesToBase64(new Uint8Array(data.colors.buffer, data.colors.byteOffset, data.colors.byteLength)),
    indices: bytesToBase64(new Uint8Array(data.indices.buffer, data.indices.byteOffset, data.indices.byteLength)),
    vertexCount: data.positions.length / 3,
  };
}

export function deserializeMeshData(json: SerializedMeshData): MeshData {
  const positions = float32FromBase64(json.positions);
  return {
    positions,
    normals: float32FromBase64(json.normals),
    uvs: float32FromBase64(json.uvs),
    colors: float32FromBase64(json.colors),
    indices: uint32FromBase64(json.indices),
    bounds: AABB.fromArray(positions),
    name: json.name,
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(input: string): Uint8Array {
  const binary = atob(input);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function float32FromBase64(input: string): Float32Array {
  const bytes = base64ToBytes(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer);
}

export function uint32FromBase64(input: string): Uint32Array {
  const bytes = base64ToBytes(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Uint32Array(copy.buffer);
}
