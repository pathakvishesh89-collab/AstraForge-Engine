/**
 * Minimal glTF 2.0 binary fixture used by the importer and smoke tests:
 * one triangle, one PBR material, one node and one translation animation.
 */

export function buildTriangleGlb(): ArrayBuffer {
  const { json, bin } = buildTriangleFixture();
  const jsonBytes = padTo4(new TextEncoder().encode(JSON.stringify(json)), 0x20);
  const binBytes = padTo4(bin, 0);
  const total = 12 + 8 + jsonBytes.byteLength + 8 + binBytes.byteLength;
  const buffer = new ArrayBuffer(total);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buffer, 20, jsonBytes.byteLength).set(jsonBytes);
  const binHeader = 20 + jsonBytes.byteLength;
  view.setUint32(binHeader, binBytes.byteLength, true);
  view.setUint32(binHeader + 4, 0x004e4942, true);
  new Uint8Array(buffer, binHeader + 8, binBytes.byteLength).set(binBytes);
  return buffer;
}

export function buildTriangleFixture(): { json: any; bin: Uint8Array } {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const indices = new Uint16Array([0, 1, 2]);
  const times = new Float32Array([0, 1]);
  const translations = new Float32Array([0, 0, 0, 2, 0, 0]);

  const bin = new Uint8Array(76);
  bin.set(new Uint8Array(positions.buffer), 0);
  bin.set(new Uint8Array(indices.buffer), 36);
  bin.set(new Uint8Array(times.buffer), 44);
  bin.set(new Uint8Array(translations.buffer), 52);

  const json = {
    asset: { version: '2.0', generator: 'AstraForge test fixture' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Triangle', mesh: 0, translation: [1, 2, 3] }],
    meshes: [
      {
        name: 'Panel',
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 4 }],
      },
    ],
    materials: [
      {
        name: 'Paint',
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [0.5, 0.6, 0.7, 1],
          metallicFactor: 0.2,
          roughnessFactor: 0.75,
        },
      },
    ],
    animations: [
      {
        name: 'Slide',
        samplers: [{ input: 2, output: 3, interpolation: 'LINEAR' }],
        channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
      },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
      { bufferView: 2, componentType: 5126, count: 2, type: 'SCALAR' },
      { bufferView: 3, componentType: 5126, count: 2, type: 'VEC3' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
      { buffer: 0, byteOffset: 44, byteLength: 8 },
      { buffer: 0, byteOffset: 52, byteLength: 24 },
    ],
    buffers: [{ byteLength: 76 }],
  };
  return { json, bin };
}

export function padTo4(bytes: Uint8Array, filler: number): Uint8Array {
  const remainder = bytes.byteLength % 4;
  if (remainder === 0) return bytes;
  const out = new Uint8Array(bytes.byteLength + (4 - remainder));
  out.set(bytes);
  out.fill(filler, bytes.byteLength);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
