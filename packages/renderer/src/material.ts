import { Color, Vec2 } from '@astra/math';
import { registerComponent, defineComponent, type ComponentClass } from '@astra/core';

/**
 * Metallic/roughness material. Values are authored in sRGB and stored linear.
 */
export interface MaterialJson {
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
  uvScale: [number, number];
  normalStrength: number;
  opacity: number;
  transparent: boolean;
  doubleSided: boolean;
  unlit: boolean;
  castShadow: boolean;
  ao: number;
}

export class Material {
  albedo = new Color(1, 1, 1, 1);
  metallic = 0;
  roughness = 0.55;
  emissive = new Color(0, 0, 0, 1);
  emissiveStrength = 0;
  albedoTexture = '';
  normalTexture = '';
  roughnessTexture = '';
  uvScale = new Vec2(1, 1);
  normalStrength = 1;
  opacity = 1;
  transparent = false;
  doubleSided = false;
  unlit = false;
  castShadow = true;
  ao = 1;

  constructor(
    public id: string,
    public name: string,
  ) {}

  clone(): Material {
    const m = new Material(this.id, this.name);
    m.albedo.copy(this.albedo);
    m.metallic = this.metallic;
    m.roughness = this.roughness;
    m.emissive.copy(this.emissive);
    m.emissiveStrength = this.emissiveStrength;
    m.albedoTexture = this.albedoTexture;
    m.normalTexture = this.normalTexture;
    m.roughnessTexture = this.roughnessTexture;
    m.uvScale.copy(this.uvScale);
    m.normalStrength = this.normalStrength;
    m.opacity = this.opacity;
    m.transparent = this.transparent;
    m.doubleSided = this.doubleSided;
    m.unlit = this.unlit;
    m.castShadow = this.castShadow;
    m.ao = this.ao;
    return m;
  }

  toJson(): MaterialJson {
    return {
      id: this.id,
      name: this.name,
      albedo: [this.albedo.r, this.albedo.g, this.albedo.b, this.albedo.a],
      metallic: this.metallic,
      roughness: this.roughness,
      emissive: [this.emissive.r, this.emissive.g, this.emissive.b, this.emissive.a],
      emissiveStrength: this.emissiveStrength,
      albedoTexture: this.albedoTexture,
      normalTexture: this.normalTexture,
      roughnessTexture: this.roughnessTexture,
      uvScale: [this.uvScale.x, this.uvScale.y],
      normalStrength: this.normalStrength,
      opacity: this.opacity,
      transparent: this.transparent,
      doubleSided: this.doubleSided,
      unlit: this.unlit,
      castShadow: this.castShadow,
      ao: this.ao,
    };
  }

  static fromJson(json: Partial<MaterialJson>): Material {
    const m = new Material(json.id ?? 'material', json.name ?? 'Material');
    if (json.albedo) m.albedo.set(json.albedo[0], json.albedo[1], json.albedo[2], json.albedo[3] ?? 1);
    m.metallic = json.metallic ?? 0;
    m.roughness = json.roughness ?? 0.55;
    if (json.emissive) m.emissive.set(json.emissive[0], json.emissive[1], json.emissive[2], json.emissive[3] ?? 1);
    m.emissiveStrength = json.emissiveStrength ?? 0;
    m.albedoTexture = json.albedoTexture ?? '';
    m.normalTexture = json.normalTexture ?? '';
    m.roughnessTexture = json.roughnessTexture ?? '';
    if (json.uvScale) m.uvScale.set(json.uvScale[0], json.uvScale[1]);
    m.normalStrength = json.normalStrength ?? 1;
    m.opacity = json.opacity ?? 1;
    m.transparent = json.transparent ?? false;
    m.doubleSided = json.doubleSided ?? false;
    m.unlit = json.unlit ?? false;
    m.castShadow = json.castShadow ?? true;
    m.ao = json.ao ?? 1;
    return m;
  }
}

function make(id: string, name: string, init: (m: Material) => void): Material {
  const m = new Material(id, name);
  init(m);
  return m;
}

export class MaterialLibrary {
  private materials = new Map<string, Material>();
  readonly fallback: Material;

  constructor() {
    this.fallback = make('default', 'Default', (m) => {
      m.albedo = Color.fromSrgbHex('#c8ccd4');
      m.roughness = 0.62;
      m.metallic = 0.02;
    });
    this.add(this.fallback);
    this.registerBuiltins();
  }

  private registerBuiltins(): void {
    const builtins = [
      make('metal', 'Brushed Steel', (m) => {
        m.albedo = Color.fromSrgbHex('#9aa3ad');
        m.metallic = 0.92;
        m.roughness = 0.34;
        m.albedoTexture = 'tex:brushed';
        m.uvScale.set(2, 2);
      }),
      make('gold', 'Gold', (m) => {
        m.albedo = Color.fromSrgbHex('#ffc861');
        m.metallic = 1;
        m.roughness = 0.22;
      }),
      make('copper', 'Copper', (m) => {
        m.albedo = Color.fromSrgbHex('#d0764a');
        m.metallic = 1;
        m.roughness = 0.3;
      }),
      make('darkmetal', 'Gunmetal', (m) => {
        m.albedo = Color.fromSrgbHex('#3b424c');
        m.metallic = 0.85;
        m.roughness = 0.42;
      }),
      make('concrete', 'Concrete', (m) => {
        m.albedo = Color.fromSrgbHex('#a9a9a5');
        m.roughness = 0.9;
        m.albedoTexture = 'tex:concrete';
        m.normalTexture = 'tex:concrete-normal';
        m.normalStrength = 0.8;
        m.uvScale.set(6, 6);
      }),
      make('floor', 'Deck Panel', (m) => {
        m.albedo = Color.fromSrgbHex('#8e969f');
        m.roughness = 0.52;
        m.metallic = 0.25;
        m.albedoTexture = 'tex:panel';
        m.normalTexture = 'tex:panel-normal';
        m.normalStrength = 0.9;
        m.uvScale.set(10, 10);
      }),
      make('rubber', 'Rubber', (m) => {
        m.albedo = Color.fromSrgbHex('#23262b');
        m.roughness = 0.95;
        m.metallic = 0;
      }),
      make('hazard', 'Hazard Paint', (m) => {
        m.albedo = Color.fromSrgbHex('#ffffff');
        m.roughness = 0.7;
        m.albedoTexture = 'tex:hazard';
        m.uvScale.set(2, 2);
      }),
      make('glass', 'Glass', (m) => {
        m.albedo = Color.fromSrgbHex('#bfe6ff');
        m.roughness = 0.08;
        m.metallic = 0;
        m.opacity = 0.28;
        m.transparent = true;
        m.doubleSided = true;
        m.castShadow = false;
      }),
      make('emit-orange', 'Emissive Orange', (m) => {
        m.albedo = Color.fromSrgbHex('#ff7a1a');
        m.emissive = Color.fromSrgbHex('#ff8a2b');
        m.emissiveStrength = 9;
        m.roughness = 0.4;
      }),
      make('emit-cyan', 'Emissive Cyan', (m) => {
        m.albedo = Color.fromSrgbHex('#39d9ff');
        m.emissive = Color.fromSrgbHex('#45dcff');
        m.emissiveStrength = 8;
        m.roughness = 0.35;
      }),
      make('emit-grid', 'Emissive Grid', (m) => {
        m.albedo = Color.fromSrgbHex('#ffb85c');
        m.emissive = Color.fromSrgbHex('#ff9d2e');
        m.emissiveStrength = 5;
        m.albedoTexture = 'tex:grid-emissive';
        m.uvScale.set(3, 3);
      }),
      make('checker', 'Checker (Editor)', (m) => {
        m.albedo = Color.fromSrgbHex('#ffffff');
        m.albedoTexture = 'tex:checker';
        m.roughness = 0.65;
      }),
      make('unlit-white', 'Unlit White', (m) => {
        m.albedo = Color.fromSrgbHex('#ffffff');
        m.unlit = true;
      }),
    ];
    for (const m of builtins) this.add(m);
  }

  add(material: Material): Material {
    this.materials.set(material.id, material);
    return material;
  }

  get(id: string | undefined): Material {
    if (!id) return this.fallback;
    return this.materials.get(id) ?? this.fallback;
  }

  has(id: string): boolean {
    return this.materials.has(id);
  }

  list(): Material[] {
    return [...this.materials.values()];
  }

  remove(id: string): boolean {
    if (id === 'default') return false;
    return this.materials.delete(id);
  }

  toJson(): MaterialJson[] {
    return this.list().map((m) => m.toJson());
  }

  loadJson(list: MaterialJson[] | undefined): void {
    if (!Array.isArray(list)) return;
    for (const json of list) {
      if (!json || typeof json.id !== 'string') continue;
      const existing = this.materials.get(json.id);
      const m = Material.fromJson(json);
      if (existing && existing.id === 'default') {
        // never let a scene replace the fallback identity, but accept its look
        existing.albedo.copy(m.albedo);
        existing.metallic = m.metallic;
        existing.roughness = m.roughness;
        continue;
      }
      this.materials.set(m.id, m);
    }
  }
}

// ---------------------------------------------------------------- components

export interface MeshRendererComponent {
  mesh: string;
  material: string;
  castShadow: boolean;
  receiveShadow: boolean;
  visible: boolean;
}

export const MeshRenderer = defineComponent<MeshRendererComponent>(
  'MeshRenderer',
  {
    mesh: { type: 'asset', assetType: 'mesh', default: 'primitive:cube', label: 'Mesh' },
    material: { type: 'asset', assetType: 'material', default: 'default', label: 'Material' },
    castShadow: { type: 'boolean', default: true, label: 'Cast Shadows' },
    receiveShadow: { type: 'boolean', default: true, label: 'Receive Shadows' },
    visible: { type: 'boolean', default: true, label: 'Visible' },
  },
  { label: 'Mesh Renderer' },
);

export interface CameraComponent {
  fov: number;
  near: number;
  far: number;
  primary: boolean;
}

export const CameraComponent = defineComponent<CameraComponent>(
  'Camera',
  {
    fov: { type: 'number', default: 55, min: 10, max: 140, step: 0.5, unit: '°', label: 'Field of View' },
    near: { type: 'number', default: 0.1, min: 0.001, max: 10, step: 0.01, label: 'Near' },
    far: { type: 'number', default: 1500, min: 10, max: 20000, step: 10, label: 'Far' },
    primary: { type: 'boolean', default: true, label: 'Primary' },
  },
  { label: 'Camera' },
);

export interface PointLightComponent {
  color: Color;
  intensity: number;
  range: number;
  enabled: boolean;
}

export const PointLight = defineComponent<PointLightComponent>(
  'PointLight',
  {
    color: { type: 'color', default: '#ffffff', label: 'Color' },
    intensity: { type: 'number', default: 24, min: 0, max: 500, step: 0.5, label: 'Intensity' },
    range: { type: 'number', default: 12, min: 0.1, max: 200, step: 0.1, label: 'Range' },
    enabled: { type: 'boolean', default: true, label: 'Enabled' },
  },
  { label: 'Point Light' },
);

export interface SpotLightComponent {
  color: Color;
  intensity: number;
  range: number;
  innerAngle: number;
  outerAngle: number;
  enabled: boolean;
}

export const SpotLight = defineComponent<SpotLightComponent>(
  'SpotLight',
  {
    color: { type: 'color', default: '#ffd9b0', label: 'Color' },
    intensity: { type: 'number', default: 60, min: 0, max: 800, step: 1, label: 'Intensity' },
    range: { type: 'number', default: 25, min: 0.1, max: 300, step: 0.5, label: 'Range' },
    innerAngle: { type: 'number', default: 18, min: 1, max: 89, step: 0.5, unit: '°', label: 'Inner Angle' },
    outerAngle: { type: 'number', default: 32, min: 2, max: 90, step: 0.5, unit: '°', label: 'Outer Angle' },
    enabled: { type: 'boolean', default: true, label: 'Enabled' },
  },
  { label: 'Spot Light' },
);

export function registerRendererComponents(): void {
  // defineComponent already registers, this exists so apps can force registration order.
  void MeshRenderer;
  void CameraComponent;
  void PointLight;
  void SpotLight;
}

export type AnyComponentClass = ComponentClass<any>;
