import { Color, Vec3 } from '@astra/math';

export interface SkySettings {
  sunDirection: Vec3;
  sunColor: Color;
  sunIntensity: number;
  skyTop: Color;
  skyHorizon: Color;
  groundColor: Color;
  sunSize: number;
  ambient: number;
  /** 0..1 cloud coverage contributor for the procedural sky. */
  haze: number;
}

export interface FogSettings {
  enabled: boolean;
  color: Color;
  density: number;
  /** Exponential height falloff, 0 disables height fog. */
  height: number;
  heightFalloff: number;
}

export interface ShadowSettings {
  enabled: boolean;
  /** Distance from the camera covered by the single cascade. */
  distance: number;
  bias: number;
  normalBias: number;
  /** PCF kernel radius in shadow-map texels. */
  softness: number;
}

export interface PostSettings {
  bloom: boolean;
  bloomIntensity: number;
  bloomThreshold: number;
  exposure: number;
  vignette: number;
  fxaa: boolean;
  toneMapping: 'aces' | 'reinhard' | 'linear';
  saturation: number;
  contrast: number;
}

export interface SceneSettings {
  sky: SkySettings;
  fog: FogSettings;
  shadows: ShadowSettings;
  post: PostSettings;
  gravity: Vec3;
  background: 'sky' | 'color';
  backgroundColor: Color;
  /** Global multiplier applied to all realtime lights. */
  lightIntensity: number;
}

export function createDefaultSceneSettings(): SceneSettings {
  return {
    sky: {
      sunDirection: new Vec3(-0.45, -0.72, -0.53).normalize(),
      sunColor: Color.fromSrgbHex('#ffd9a8'),
      sunIntensity: 4.2,
      skyTop: Color.fromSrgbHex('#12233f'),
      skyHorizon: Color.fromSrgbHex('#8fb2c9'),
      groundColor: Color.fromSrgbHex('#2b3038'),
      sunSize: 0.022,
      ambient: 0.55,
      haze: 0.35,
    },
    fog: {
      enabled: true,
      color: Color.fromSrgbHex('#7f97ab'),
      density: 0.0075,
      height: 0,
      heightFalloff: 0.35,
    },
    shadows: {
      enabled: true,
      distance: 55,
      bias: 0.0009,
      normalBias: 0.02,
      softness: 1.35,
    },
    post: {
      bloom: true,
      bloomIntensity: 0.55,
      bloomThreshold: 1.05,
      exposure: 1.0,
      vignette: 0.28,
      fxaa: true,
      toneMapping: 'aces',
      saturation: 1.04,
      contrast: 1.02,
    },
    gravity: new Vec3(0, -19.62, 0),
    background: 'sky',
    backgroundColor: Color.fromSrgbHex('#0b1018'),
    lightIntensity: 1,
  };
}

export function cloneSceneSettings(s: SceneSettings): SceneSettings {
  return {
    sky: {
      sunDirection: s.sky.sunDirection.clone(),
      sunColor: s.sky.sunColor.clone(),
      sunIntensity: s.sky.sunIntensity,
      skyTop: s.sky.skyTop.clone(),
      skyHorizon: s.sky.skyHorizon.clone(),
      groundColor: s.sky.groundColor.clone(),
      sunSize: s.sky.sunSize,
      ambient: s.sky.ambient,
      haze: s.sky.haze,
    },
    fog: {
      enabled: s.fog.enabled,
      color: s.fog.color.clone(),
      density: s.fog.density,
      height: s.fog.height,
      heightFalloff: s.fog.heightFalloff,
    },
    shadows: { ...s.shadows },
    post: { ...s.post },
    gravity: s.gravity.clone(),
    background: s.background,
    backgroundColor: s.backgroundColor.clone(),
    lightIntensity: s.lightIntensity,
  };
}

export function settingsToJson(s: SceneSettings): Record<string, unknown> {
  const col = (c: Color) => [c.r, c.g, c.b, c.a];
  const vec = (v: Vec3) => [v.x, v.y, v.z];
  return {
    sky: {
      sunDirection: vec(s.sky.sunDirection),
      sunColor: col(s.sky.sunColor),
      sunIntensity: s.sky.sunIntensity,
      skyTop: col(s.sky.skyTop),
      skyHorizon: col(s.sky.skyHorizon),
      groundColor: col(s.sky.groundColor),
      sunSize: s.sky.sunSize,
      ambient: s.sky.ambient,
      haze: s.sky.haze,
    },
    fog: {
      enabled: s.fog.enabled,
      color: col(s.fog.color),
      density: s.fog.density,
      height: s.fog.height,
      heightFalloff: s.fog.heightFalloff,
    },
    shadows: { ...s.shadows },
    post: { ...s.post },
    gravity: vec(s.gravity),
    background: s.background,
    backgroundColor: col(s.backgroundColor),
    lightIntensity: s.lightIntensity,
  };
}

export function settingsFromJson(json: any): SceneSettings {
  const base = createDefaultSceneSettings();
  if (!json || typeof json !== 'object') return base;
  const col = (a: any, fallback: Color) =>
    Array.isArray(a) ? new Color(a[0] ?? fallback.r, a[1] ?? fallback.g, a[2] ?? fallback.b, a[3] ?? 1) : fallback.clone();
  const vec = (a: any, fallback: Vec3) =>
    Array.isArray(a) ? new Vec3(a[0] ?? fallback.x, a[1] ?? fallback.y, a[2] ?? fallback.z) : fallback.clone();
  const sky = json.sky ?? {};
  const fog = json.fog ?? {};
  const shadows = json.shadows ?? {};
  const post = json.post ?? {};
  return {
    sky: {
      sunDirection: vec(sky.sunDirection, base.sky.sunDirection).normalize(),
      sunColor: col(sky.sunColor, base.sky.sunColor),
      sunIntensity: numOr(sky.sunIntensity, base.sky.sunIntensity),
      skyTop: col(sky.skyTop, base.sky.skyTop),
      skyHorizon: col(sky.skyHorizon, base.sky.skyHorizon),
      groundColor: col(sky.groundColor, base.sky.groundColor),
      sunSize: numOr(sky.sunSize, base.sky.sunSize),
      ambient: numOr(sky.ambient, base.sky.ambient),
      haze: numOr(sky.haze, base.sky.haze),
    },
    fog: {
      enabled: boolOr(fog.enabled, base.fog.enabled),
      color: col(fog.color, base.fog.color),
      density: numOr(fog.density, base.fog.density),
      height: numOr(fog.height, base.fog.height),
      heightFalloff: numOr(fog.heightFalloff, base.fog.heightFalloff),
    },
    shadows: {
      enabled: boolOr(shadows.enabled, base.shadows.enabled),
      distance: numOr(shadows.distance, base.shadows.distance),
      bias: numOr(shadows.bias, base.shadows.bias),
      normalBias: numOr(shadows.normalBias, base.shadows.normalBias),
      softness: numOr(shadows.softness, base.shadows.softness),
    },
    post: {
      bloom: boolOr(post.bloom, base.post.bloom),
      bloomIntensity: numOr(post.bloomIntensity, base.post.bloomIntensity),
      bloomThreshold: numOr(post.bloomThreshold, base.post.bloomThreshold),
      exposure: numOr(post.exposure, base.post.exposure),
      vignette: numOr(post.vignette, base.post.vignette),
      fxaa: boolOr(post.fxaa, base.post.fxaa),
      toneMapping: post.toneMapping ?? base.post.toneMapping,
      saturation: numOr(post.saturation, base.post.saturation),
      contrast: numOr(post.contrast, base.post.contrast),
    },
    gravity: vec(json.gravity, base.gravity),
    background: json.background === 'color' ? 'color' : 'sky',
    backgroundColor: col(json.backgroundColor, base.backgroundColor),
    lightIntensity: numOr(json.lightIntensity, base.lightIntensity),
  };
}

function numOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
