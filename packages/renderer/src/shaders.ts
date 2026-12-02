/**
 * GLSL ES 3.00 sources. Kept in one module so the whole pipeline can be audited
 * in a single place.
 */

export const fullscreenVS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const overlayVS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const overlayFS = /* glsl */ `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  fragColor = vColor;
}
`;

export const skyFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;

uniform mat4 uInvViewProj;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundColor;
uniform vec3 uSunColor;
uniform vec3 uSunDirection;
uniform float uSunSize;
uniform float uHaze;
uniform float uIntensity;

void main() {
  vec2 ndc = vUV * 2.0 - 1.0;
  vec4 p0 = uInvViewProj * vec4(ndc, -1.0, 1.0);
  vec4 p1 = uInvViewProj * vec4(ndc, 1.0, 1.0);
  vec3 dir = normalize(p1.xyz / p1.w - p0.xyz / p0.w);

  float h = dir.y;
  float up = pow(clamp(h, 0.0, 1.0), 0.42);
  vec3 col = mix(uSkyHorizon, uSkyTop, up);
  // smoothstep requires edge0 < edge1: 0 at the horizon, 1 below it.
  col = mix(col, uGroundColor, 1.0 - smoothstep(-0.18, 0.02, h));

  float sunDot = max(dot(dir, uSunDirection), 0.0);
  float disk = smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.4, sunDot);
  float glow = pow(sunDot, 48.0) * 0.5 + pow(sunDot, 8.0) * 0.18;
  col += uSunColor * (disk * 7.0 + glow);

  float horizon = 1.0 - smoothstep(0.0, 0.32, abs(h));
  vec3 flatDir = normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5));
  vec3 flatSun = normalize(vec3(uSunDirection.x, 0.0, uSunDirection.z) + vec3(1e-5));
  float sunSide = max(dot(flatDir, flatSun) * 0.5 + 0.5, 0.0);
  col += uSunColor * horizon * uHaze * 0.28 * sunSide;

  // dither to break up gradient banding
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  fragColor = vec4(max(col, 0.0) * uIntensity, 1.0);
}
`;

export const pbrVS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec3 aColor;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat3 uNormalMatrix;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUV;
out vec3 vColor;

void main() {
  vec4 world = uModel * vec4(aPosition, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize(uNormalMatrix * aNormal);
  vUV = aUV;
  vColor = aColor;
  gl_Position = uViewProj * world;
}
`;

export const pbrFS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUV;
in vec3 vColor;

out vec4 fragColor;

uniform vec3 uCameraPos;

uniform vec4 uAlbedo;
uniform vec3 uEmissive;
uniform float uEmissiveStrength;
uniform float uMetallic;
uniform float uRoughness;
uniform float uAO;
uniform float uOpacity;
uniform vec2 uUVScale;
uniform float uNormalStrength;
uniform int uFlags;

uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uRoughnessTex;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform float uAmbientIntensity;

#define MAX_POINT_LIGHTS 16
uniform int uPointCount;
uniform vec4 uPointPos[MAX_POINT_LIGHTS];
uniform vec4 uPointColor[MAX_POINT_LIGHTS];

#define MAX_SPOT_LIGHTS 8
uniform int uSpotCount;
uniform vec4 uSpotPos[MAX_SPOT_LIGHTS];
uniform vec4 uSpotDir[MAX_SPOT_LIGHTS];
uniform vec4 uSpotColor[MAX_SPOT_LIGHTS];

uniform bool uShadowEnabled;
uniform sampler2D uShadowMap;
uniform mat4 uLightViewProj;
uniform float uShadowBias;
uniform float uShadowSoftness;

uniform bool uFogEnabled;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogHeight;
uniform float uFogFalloff;

const float PI = 3.14159265359;

float D_GGX(float NoH, float a) {
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-7);
}

float V_SmithGGXCorrelated(float NoV, float NoL, float a) {
  float a2 = a * a;
  float ggxV = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
  float ggxL = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / (ggxV + ggxL + 1e-5);
}

vec3 F_Schlick(vec3 f0, float VoH) {
  return f0 + (vec3(1.0) - f0) * pow(1.0 - VoH, 5.0);
}

float shadowFactor(vec3 worldPos, vec3 N, float NoL) {
  if (!uShadowEnabled) return 1.0;
  vec4 lp = uLightViewProj * vec4(worldPos + N * 0.035, 1.0);
  vec3 proj = lp.xyz / lp.w;
  proj = proj * 0.5 + 0.5;
  if (proj.z > 1.0 || proj.z < 0.0) return 1.0;
  if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0) return 1.0;
  float bias = uShadowBias + 0.0022 * (1.0 - NoL);
  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float radius = uShadowSoftness;
  float sum = 0.0;
  for (int y = -1; y <= 1; ++y) {
    for (int x = -1; x <= 1; ++x) {
      float d = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel * radius).r;
      sum += (proj.z - bias) > d ? 0.0 : 1.0;
    }
  }
  return sum / 9.0;
}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCameraPos - vWorldPos);

  vec2 uv = vUV * uUVScale;
  vec3 albedo = uAlbedo.rgb * vColor;
  float alpha = uAlbedo.a * uOpacity;
  if ((uFlags & 1) != 0) {
    vec4 t = texture(uAlbedoTex, uv);
    albedo *= t.rgb;
    alpha *= t.a;
  }

  float metallic = clamp(uMetallic, 0.0, 1.0);
  float roughness = clamp(uRoughness, 0.045, 1.0);
  if ((uFlags & 4) != 0) {
    roughness = clamp(texture(uRoughnessTex, uv).g * roughness, 0.045, 1.0);
  }

  if ((uFlags & 2) != 0) {
    vec3 dp1 = dFdx(vWorldPos);
    vec3 dp2 = dFdy(vWorldPos);
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 T = normalize(dp1 * duv2.y - dp2 * duv1.y);
    vec3 B = normalize(cross(N, T));
    vec3 nTex = texture(uNormalTex, uv).xyz * 2.0 - 1.0;
    nTex.xy *= uNormalStrength;
    N = normalize(mat3(T, B, N) * nTex);
  }

  if ((uFlags & 8) != 0) {
    // unlit / debug shading
    fragColor = vec4(albedo * (1.0 + uEmissiveStrength), alpha);
    return;
  }

  vec3 F0 = mix(vec3(0.04), albedo, metallic);
  vec3 Lo = vec3(0.0);
  float NoV = max(dot(N, V), 1e-4);

  // Directional sun
  vec3 L = normalize(-uSunDir);
  float NoL = max(dot(N, L), 0.0);
  if (NoL > 0.0) {
    vec3 H = normalize(V + L);
    float NoH = max(dot(N, H), 0.0);
    float VoH = max(dot(V, H), 0.0);
    float a = roughness * roughness;
    float D = D_GGX(NoH, a);
    float Vis = V_SmithGGXCorrelated(NoV, NoL, a);
    vec3 F = F_Schlick(F0, VoH);
    vec3 spec = D * Vis * F;
    vec3 kd = (vec3(1.0) - F) * (1.0 - metallic);
    float shadow = shadowFactor(vWorldPos, N, NoL);
    Lo += (kd * albedo / PI + spec) * uSunColor * NoL * shadow;
  }

  // Point lights
  for (int i = 0; i < MAX_POINT_LIGHTS; ++i) {
    if (i >= uPointCount) break;
    vec3 toLight = uPointPos[i].xyz - vWorldPos;
    float dist = length(toLight);
    float range = max(uPointPos[i].w, 1e-3);
    if (dist > range) continue;
    vec3 Lp = toLight / max(dist, 1e-4);
    float NoLp = max(dot(N, Lp), 0.0);
    if (NoLp <= 0.0) continue;
    float window = clamp(1.0 - pow(dist / range, 4.0), 0.0, 1.0);
    float atten = (window * window) / (dist * dist + 0.15);
    vec3 H = normalize(V + Lp);
    float NoH = max(dot(N, H), 0.0);
    float VoH = max(dot(V, H), 0.0);
    float a = roughness * roughness;
    vec3 radiance = uPointColor[i].rgb * atten;
    vec3 F = F_Schlick(F0, VoH);
    vec3 spec = D_GGX(NoH, a) * V_SmithGGXCorrelated(NoV, NoLp, a) * F;
    vec3 kd = (vec3(1.0) - F) * (1.0 - metallic);
    Lo += (kd * albedo / PI + spec) * radiance * NoLp;
  }

  // Spot lights
  for (int i = 0; i < MAX_SPOT_LIGHTS; ++i) {
    if (i >= uSpotCount) break;
    vec3 toLight = uSpotPos[i].xyz - vWorldPos;
    float dist = length(toLight);
    float range = max(uSpotPos[i].w, 1e-3);
    if (dist > range) continue;
    vec3 Lp = toLight / max(dist, 1e-4);
    float cosA = dot(-Lp, normalize(uSpotDir[i].xyz));
    float cone = smoothstep(uSpotColor[i].w, uSpotDir[i].w, cosA);
    if (cone <= 0.0) continue;
    float NoLp = max(dot(N, Lp), 0.0);
    if (NoLp <= 0.0) continue;
    float window = clamp(1.0 - pow(dist / range, 4.0), 0.0, 1.0);
    float atten = (window * window) / (dist * dist + 0.15);
    vec3 H = normalize(V + Lp);
    float NoH = max(dot(N, H), 0.0);
    float VoH = max(dot(V, H), 0.0);
    float a = roughness * roughness;
    vec3 radiance = uSpotColor[i].rgb * atten * cone;
    vec3 F = F_Schlick(F0, VoH);
    vec3 spec = D_GGX(NoH, a) * V_SmithGGXCorrelated(NoV, NoLp, a) * F;
    vec3 kd = (vec3(1.0) - F) * (1.0 - metallic);
    Lo += (kd * albedo / PI + spec) * radiance * NoLp;
  }

  // Hemisphere ambient + cheap environment specular
  vec3 ambientDiffuse = mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5) * albedo * uAmbientIntensity;
  vec3 R = reflect(-V, N);
  vec3 envSpec = mix(uAmbientGround, uAmbientSky, clamp(R.y * 0.5 + 0.5, 0.0, 1.0));
  float fresnel = pow(1.0 - NoV, 5.0);
  vec3 specAmbient = envSpec * mix(F0, vec3(1.0), fresnel) * (1.0 - roughness * 0.72) * uAmbientIntensity;
  vec3 color = Lo + (ambientDiffuse + specAmbient) * uAO;
  color += uEmissive * uEmissiveStrength;

  // Exponential-squared distance fog with optional height falloff
  if (uFogEnabled) {
    float dist = length(uCameraPos - vWorldPos);
    float heightFactor = uFogFalloff > 0.0 ? exp(-uFogFalloff * max(vWorldPos.y - uFogHeight, 0.0)) : 1.0;
    float amount = 1.0 - exp(-pow(dist * uFogDensity * (0.35 + 0.65 * heightFactor), 2.0));
    color = mix(color, uFogColor, clamp(amount, 0.0, 1.0));
  }

  fragColor = vec4(color, alpha);
}
`;

export const shadowVS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uModel;
uniform mat4 uLightViewProj;
void main() {
  gl_Position = uLightViewProj * uModel * vec4(aPosition, 1.0);
}
`;

export const shadowFS = /* glsl */ `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(1.0);
}
`;

export const gridVS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aXZ;
uniform mat4 uViewProj;
uniform vec2 uCenter;
out vec3 vWorld;
void main() {
  vec3 world = vec3(aXZ.x + uCenter.x, 0.0, aXZ.y + uCenter.y);
  vWorld = world;
  gl_Position = uViewProj * vec4(world, 1.0);
}
`;

export const gridFS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
out vec4 fragColor;
uniform vec3 uCameraPos;
uniform vec3 uLineColor;
uniform vec3 uMajorColor;
uniform float uOpacity;
uniform float uFadeStart;
uniform float uFadeEnd;

float gridLine(vec2 p, float spacing) {
  vec2 coord = p / spacing;
  vec2 deriv = max(fwidth(coord), vec2(1e-6));
  vec2 g = abs(fract(coord - 0.5) - 0.5) / deriv;
  return 1.0 - min(min(g.x, g.y), 1.0);
}

void main() {
  vec2 p = vWorld.xz;
  float minor = gridLine(p, 1.0) * 0.28;
  float major = gridLine(p, 10.0) * 0.75;
  float dist = length(vWorld - uCameraPos);
  float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dist);
  float a = max(minor, major) * fade * uOpacity;
  vec3 col = mix(uLineColor, uMajorColor, major);

  if (abs(p.y) < 0.03) {
    col = vec3(0.62, 0.20, 0.22);
    a = max(a, 0.5 * fade * uOpacity);
  }
  if (abs(p.x) < 0.03) {
    col = vec3(0.22, 0.34, 0.62);
    a = max(a, 0.5 * fade * uOpacity);
  }
  if (a < 0.003) discard;
  fragColor = vec4(col, a);
}
`;

export const bloomPrefilterFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uSource;
uniform float uThreshold;
uniform float uSoftKnee;

vec3 prefilter(vec3 c) {
  float brightness = max(c.r, max(c.g, c.b));
  float knee = uThreshold * uSoftKnee + 1e-5;
  float soft = clamp(brightness - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  float contribution = max(soft, brightness - uThreshold) / max(brightness, 1e-5);
  return c * contribution;
}

void main() {
  fragColor = vec4(prefilter(texture(uSource, vUV).rgb), 1.0);
}
`;

export const downsampleFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uSource;
uniform vec2 uTexel;

void main() {
  vec3 sum = texture(uSource, vUV + uTexel * vec2(-0.5, -0.5)).rgb;
  sum += texture(uSource, vUV + uTexel * vec2(0.5, -0.5)).rgb;
  sum += texture(uSource, vUV + uTexel * vec2(-0.5, 0.5)).rgb;
  sum += texture(uSource, vUV + uTexel * vec2(0.5, 0.5)).rgb;
  fragColor = vec4(sum * 0.25, 1.0);
}
`;

export const upsampleFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uWeight;

void main() {
  vec2 t = uTexel;
  vec3 sum = texture(uSource, vUV).rgb * 4.0;
  sum += texture(uSource, vUV + vec2(t.x, 0.0)).rgb * 2.0;
  sum += texture(uSource, vUV - vec2(t.x, 0.0)).rgb * 2.0;
  sum += texture(uSource, vUV + vec2(0.0, t.y)).rgb * 2.0;
  sum += texture(uSource, vUV - vec2(0.0, t.y)).rgb * 2.0;
  sum += texture(uSource, vUV + vec2(t.x, t.y)).rgb;
  sum += texture(uSource, vUV + vec2(-t.x, t.y)).rgb;
  sum += texture(uSource, vUV + vec2(t.x, -t.y)).rgb;
  sum += texture(uSource, vUV + vec2(-t.x, -t.y)).rgb;
  fragColor = vec4((sum / 16.0) * uWeight, 1.0);
}
`;

export const compositeFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomIntensity;
uniform float uExposure;
uniform float uVignette;
uniform float uSaturation;
uniform float uContrast;
uniform int uToneMapping;

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 toSRGB(vec3 c) {
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(c, vec3(0.0031308)));
}

void main() {
  vec3 color = texture(uScene, vUV).rgb;
  vec3 bloom = texture(uBloom, vUV).rgb;
  color += bloom * uBloomIntensity;
  color *= uExposure;

  if (uToneMapping == 0) color = acesFilm(color);
  else if (uToneMapping == 1) color = color / (1.0 + color);
  else color = clamp(color, 0.0, 1.0);

  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luma), color, uSaturation);
  color = (color - 0.5) * uContrast + 0.5;

  vec2 q = vUV - 0.5;
  float vignette = 1.0 - uVignette * dot(q, q) * 1.6;
  color *= clamp(vignette, 0.0, 1.0);

  fragColor = vec4(toSRGB(clamp(color, 0.0, 1.0)), 1.0);
}
`;

export const fxaaFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uSource;
uniform vec2 uTexel;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec3 rgbM = texture(uSource, vUV).rgb;
  float lM = luma(rgbM);
  float lNW = luma(texture(uSource, vUV + uTexel * vec2(-1.0, -1.0)).rgb);
  float lNE = luma(texture(uSource, vUV + uTexel * vec2(1.0, -1.0)).rgb);
  float lSW = luma(texture(uSource, vUV + uTexel * vec2(-1.0, 1.0)).rgb);
  float lSE = luma(texture(uSource, vUV + uTexel * vec2(1.0, 1.0)).rgb);

  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < 0.035) {
    fragColor = vec4(rgbM, 1.0);
    return;
  }

  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * (1.0 / 32.0), 1.0 / 128.0);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uTexel;

  vec3 rgbA = 0.5 * (
    texture(uSource, vUV + dir * (1.0 / 3.0 - 0.5)).rgb +
    texture(uSource, vUV + dir * (2.0 / 3.0 - 0.5)).rgb
  );
  vec3 rgbB = rgbA * 0.5 + 0.25 * (
    texture(uSource, vUV + dir * -0.5).rgb +
    texture(uSource, vUV + dir * 0.5).rgb
  );
  float lB = luma(rgbB);
  fragColor = vec4((lB < lMin || lB > lMax) ? rgbA : rgbB, 1.0);
}
`;

export const depthDebugFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uDepth;
uniform float uNear;
uniform float uFar;
void main() {
  float d = texture(uDepth, vUV).r;
  float linear = (2.0 * uNear * uFar) / (uFar + uNear - (d * 2.0 - 1.0) * (uFar - uNear));
  float v = clamp(linear / uFar, 0.0, 1.0);
  fragColor = vec4(vec3(pow(v, 0.35)), 1.0);
}
`;
