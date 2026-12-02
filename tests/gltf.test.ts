import { describe, expect, it } from 'vitest';
import { GltfError, parseGltf } from '@astra/importer';
import {
  base64ToBytes,
  deserializeMeshData,
  serializeMeshData,
} from '@astra/runtime';
import {
  buildTriangleFixture,
  buildTriangleGlb,
  bytesToBase64,
  padTo4,
} from './helpers/glb';

describe('glTF importer', () => {
  it('parses a GLB container into meshes, materials, nodes and clips', () => {
    const model = parseGltf(buildTriangleGlb(), { name: 'Fixture.glb' });

    expect(model.name).toBe('fixture');
    expect(model.stats).toMatchObject({
      nodes: 1,
      meshes: 1,
      materials: 1,
      animations: 1,
      skinnedNodes: 0,
    });
    expect(model.stats.vertices).toBe(3);
    expect(model.stats.triangles).toBe(1);

    const mesh = model.meshes[0];
    expect(mesh.id).toBe('gltf:fixture:mesh:0:0');
    expect([...mesh.data.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect([...mesh.data.indices]).toEqual([0, 1, 2]);
    expect(mesh.data.bounds.min.x).toBe(0);
    expect(mesh.data.bounds.max.x).toBe(1);
    expect(mesh.data.bounds.max.y).toBe(1);

    // Normals are generated when the file omits them, and must be unit length.
    for (let i = 0; i < mesh.data.normals.length; i += 3) {
      const length = Math.hypot(mesh.data.normals[i], mesh.data.normals[i + 1], mesh.data.normals[i + 2]);
      expect(length).toBeCloseTo(1, 5);
    }

    const material = model.materials[0];
    expect(material.albedo).toEqual([0.5, 0.6, 0.7, 1]);
    expect(material.metallic).toBeCloseTo(0.2);
    expect(material.roughness).toBeCloseTo(0.75);
    expect(material.doubleSided).toBe(true);
    expect(mesh.materialId).toBe(material.id);

    const node = model.nodes[0];
    expect(node.name).toBe('Triangle');
    expect(node.position).toEqual([1, 2, 3]);
    expect(node.meshIds).toEqual([mesh.id]);

    expect(model.animations).toHaveLength(1);
    const clip = model.animations[0].clip;
    expect(clip.duration).toBe(1);
    expect(clip.tracks[0].channel).toBe('position');
    expect(clip.tracks[0].keys).toHaveLength(2);
    expect(clip.tracks[0].keys[1].v).toEqual([2, 0, 0]);
  });

  it('parses .gltf JSON with an embedded base64 buffer', () => {
    const { json, bin } = buildTriangleFixture();
    const doc = {
      ...json,
      buffers: [
        {
          byteLength: bin.byteLength,
          uri: `data:application/octet-stream;base64,${bytesToBase64(bin)}`,
        },
      ],
    };
    const model = parseGltf(JSON.stringify(doc), { name: 'inline.gltf' });
    expect(model.stats.meshes).toBe(1);
    expect(model.meshes[0].data.indices.length).toBe(3);
  });

  it('rejects external buffers with an actionable message', () => {
    const { json } = buildTriangleFixture();
    const doc = { ...json, buffers: [{ byteLength: 76, uri: 'panel.bin' }] };
    expect(() => parseGltf(JSON.stringify(doc), { name: 'external.gltf' })).toThrowError(GltfError);
    expect(() => parseGltf(JSON.stringify(doc), { name: 'external.gltf' })).toThrowError(/external file/);
  });

  it('decomposes matrix node transforms into TRS', () => {
    const { json, bin } = buildTriangleFixture();
    // Column-major translate(4,5,6) * scale(2,2,2)
    const matrix = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 4, 5, 6, 1];
    const doc = {
      ...json,
      buffers: [{ byteLength: bin.byteLength, uri: `data:application/octet-stream;base64,${bytesToBase64(bin)}` }],
      nodes: [{ name: 'Scaled', mesh: 0, matrix }],
    };
    const model = parseGltf(JSON.stringify(doc), { name: 'matrix.gltf' });
    const node = model.nodes[0];
    expect(node.position).toEqual([4, 5, 6]);
    expect(node.scale[0]).toBeCloseTo(2);
    expect(node.scale[1]).toBeCloseTo(2);
    expect(node.scale[2]).toBeCloseTo(2);
    expect(Math.hypot(...node.rotation)).toBeCloseTo(1, 5);
  });

  it('converts triangle strips to triangle lists', () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
    const indices = new Uint16Array([0, 1, 2, 3]);
    const bin = new Uint8Array(48 + 8);
    bin.set(new Uint8Array(positions.buffer), 0);
    bin.set(new Uint8Array(indices.buffer), 48);
    const doc = {
      asset: { version: '2.0' },
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 5 }] }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' },
        { bufferView: 1, componentType: 5123, count: 4, type: 'SCALAR' },
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 48 },
        { buffer: 0, byteOffset: 48, byteLength: 8 },
      ],
      buffers: [{ byteLength: bin.byteLength, uri: `data:application/octet-stream;base64,${bytesToBase64(bin)}` }],
    };
    const model = parseGltf(JSON.stringify(doc), { name: 'strip.gltf' });
    const triangleIndices = [...model.meshes[0].data.indices];
    expect(triangleIndices).toHaveLength(6);
    expect(triangleIndices.slice(0, 3)).toEqual([0, 1, 2]);
    expect(triangleIndices.slice(3, 6)).toEqual([2, 1, 3]);
  });
});

describe('imported mesh bundling', () => {
  it('round-trips geometry through the scene bundle format', () => {
    const model = parseGltf(buildTriangleGlb(), { name: 'roundtrip.glb' });
    const serialized = serializeMeshData(model.meshes[0].id, model.meshes[0].data);
    expect(serialized.vertexCount).toBe(3);
    expect(serialized.id).toBe('gltf:roundtrip:mesh:0:0');

    const restored = deserializeMeshData(serialized);
    expect([...restored.positions]).toEqual([...model.meshes[0].data.positions]);
    expect([...restored.normals]).toEqual([...model.meshes[0].data.normals]);
    expect([...restored.indices]).toEqual([0, 1, 2]);
    expect(restored.bounds.max.x).toBeCloseTo(model.meshes[0].data.bounds.max.x);

    // Base64 helpers survive arbitrary binary payloads.
    expect([...base64ToBytes('AAEC+v8=')]).toEqual([0, 1, 2, 250, 255]);
    expect(serializeMeshData('x', restored).positions).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });
});
