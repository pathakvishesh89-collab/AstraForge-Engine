#include "astra/render.hpp"

#include "astra/image.hpp"

#include <chrono>
#include <cmath>
#include <limits>
#include <thread>
#include <vector>

namespace astra {
namespace {

struct SurfaceVertex {
  Vec4 clip;
  Vec3 world;
  Vec3 normal;
  Vec2 uv;
};

struct Instance {
  Mat4 world;
  int mesh = -1;
  int material = -1;
};

AABB transformedBounds(const AABB& box, const Mat4& matrix) {
  AABB out;
  for (int i = 0; i < 8; i++) {
    const Vec3 corner{(i & 1) ? box.max.x : box.min.x, (i & 2) ? box.max.y : box.min.y, (i & 4) ? box.max.z : box.min.z};
    out.expand(matrix.transformPoint(corner));
  }
  return out;
}

void gatherInstances(const Scene& scene, const Node& node, const Mat4& parent, std::vector<Instance>& out) {
  const Mat4 world = parent * node.transform.matrix();
  if (node.mesh >= 0 && node.mesh < static_cast<int>(scene.meshes.size())) {
    out.push_back({world, node.mesh, node.material >= 0 ? node.material : 0});
  }
  for (const Node& child : node.children) gatherInstances(scene, child, world, out);
}

float srgbToLinear(uint8_t value) {
  const float c = static_cast<float>(value) / 255.0f;
  return c <= 0.04045f ? c / 12.92f : std::pow((c + 0.055f) / 1.055f, 2.4f);
}

Vec3 acesTonemap(const Vec3& x) {
  auto curve = [](float v) {
    const float a = 2.51f, b = 0.03f, c = 2.43f, d = 0.59f, e = 0.14f;
    return clampf((v * (a * v + b)) / (v * (c * v + d) + e), 0.0f, 1.0f);
  };
  return {curve(x.x), curve(x.y), curve(x.z)};
}

Vec3 skyColor(const Vec3& dir, const Scene& scene) {
  const Vec3 toSun = normalize(-scene.sun.direction);
  const float h = dir.y;
  const float up = std::pow(clampf(h, 0.0f, 1.0f), 0.42f);
  Vec3 col = lerp(scene.sky.horizon, scene.sky.zenith, up);
  const float below = 1.0f - clampf((h + 0.18f) / 0.20f, 0.0f, 1.0f);
  col = lerp(col, scene.sky.ground, below);
  const float sunDot = std::max(dot(dir, toSun), 0.0f);
  const float disk = std::pow(sunDot, 2000.0f) * 9.0f;
  const float glow = std::pow(sunDot, 64.0f) * 0.45f + std::pow(sunDot, 8.0f) * 0.10f;
  col += scene.sky.sunColor * (disk + glow) * scene.sky.sunGlow;
  return col;
}

struct ShadowMap {
  int size = 0;
  std::vector<float> depth;
  Mat4 matrix;
  bool valid = false;
};

struct ClipContext {
  const Scene& scene;
  const Camera& camera;
  const RenderOptions& options;
  Mat4 viewProj;
  Mat4 view;
  const ShadowMap* shadow = nullptr;
  Framebuffer* fb = nullptr;
  RenderStats stats;
};

inline Vec3 checkerTint(const Material& material, const Vec3& world, const Vec3& albedo) {
  if (material.checkerScale <= 0.0f) return albedo;
  const float u = std::floor(world.x * material.checkerScale);
  const float v = std::floor(world.z * material.checkerScale);
  const bool odd = (static_cast<int>(std::fabs(u) + std::fabs(v)) & 1) == 1;
  return odd ? albedo * 1.9f : albedo * 0.55f;
}

Vec3 shadeSurface(const ClipContext& ctx, const Material& material, const Vec3& world, const Vec3& normal,
                  const Vec2& uv) {
  const Scene& scene = ctx.scene;
  Vec3 n = normalize(normal);
  const Vec3 view = normalize(ctx.camera.position - world);
  if (dot(n, view) < 0.0f) n = -n;  // light back faces instead of rendering them black

  Vec3 albedo = material.albedo;
  if (material.albedoTexture >= 0 && material.albedoTexture < static_cast<int>(scene.textures.size())) {
    const Image& texture = scene.textures[static_cast<size_t>(material.albedoTexture)];
    if (!texture.empty()) {
      uint8_t rgba[4];
      sampleImage(texture, uv.x, uv.y, rgba);
      const Vec3 texel{srgbToLinear(rgba[0]), srgbToLinear(rgba[1]), srgbToLinear(rgba[2])};
      albedo = Vec3{albedo.x * texel.x, albedo.y * texel.y, albedo.z * texel.z};
    }
  }
  albedo = checkerTint(material, world, albedo);
  const Vec3 lightDir = normalize(-scene.sun.direction);

  float visibility = 1.0f;
  if (ctx.shadow && ctx.shadow->valid) {
    const Vec4 lightSpace = ctx.shadow->matrix * Vec4(world, 1.0f);
    const Vec3 ndc{lightSpace.x / lightSpace.w, lightSpace.y / lightSpace.w, lightSpace.z / lightSpace.w};
    const float u = ndc.x * 0.5f + 0.5f;
    const float v = ndc.y * 0.5f + 0.5f;
    if (u >= 0.0f && u <= 1.0f && v >= 0.0f && v <= 1.0f) {
      const float bias = 0.0016f + 0.0025f * (1.0f - std::max(dot(n, lightDir), 0.0f));
      const int texelX = static_cast<int>(u * ctx.shadow->size);
      const int texelY = static_cast<int>(v * ctx.shadow->size);
      float lit = 0.0f;
      int taps = 0;
      for (int dy = -1; dy <= 1; dy++) {
        for (int dx = -1; dx <= 1; dx++) {
          const int sx = std::min(std::max(texelX + dx, 0), ctx.shadow->size - 1);
          const int sy = std::min(std::max(texelY + dy, 0), ctx.shadow->size - 1);
          const float stored = ctx.shadow->depth[static_cast<size_t>(sy) * ctx.shadow->size + sx];
          lit += (ndc.z - bias) <= stored ? 1.0f : 0.0f;
          taps++;
        }
      }
      visibility = lit / static_cast<float>(taps);
      visibility = 0.12f + 0.88f * visibility;  // keep shadowed areas readable
    }
  }

  const float nDotL = std::max(dot(n, lightDir), 0.0f);
  const Vec3 halfVector = normalize(lightDir + view);
  const float nDotH = std::max(dot(n, halfVector), 0.0f);
  const float nDotV = std::max(dot(n, view), 0.001f);
  const float roughness = clampf(material.roughness, 0.04f, 1.0f);
  const float alpha = roughness * roughness;
  const float alpha2 = alpha * alpha;

  const float denom = nDotH * nDotH * (alpha2 - 1.0f) + 1.0f;
  const float distribution = alpha2 / (kPi * denom * denom);
  const float k = alpha * 0.5f;
  const float geo = (nDotL / (nDotL * (1.0f - k) + k)) * (nDotV / (nDotV * (1.0f - k) + k));
  const Vec3 f0 = lerp(Vec3{0.04f}, albedo, material.metallic);
  const Vec3 fresnel = f0 + (Vec3{1.0f} - f0) * std::pow(1.0f - std::max(dot(halfVector, view), 0.0f), 5.0f);
  const Vec3 specular = fresnel * (distribution * geo * 0.25f / std::max(nDotL * nDotV, 0.001f));
  const Vec3 diffuse = albedo * ((1.0f - material.metallic) / kPi);

  Vec3 color = (diffuse + specular) * scene.sun.color * (scene.sun.intensity * nDotL * visibility);

  const Vec3 ambientSky = scene.sky.zenith * 0.9f + scene.sky.sunColor * 0.18f;
  const Vec3 ambientGround = scene.sky.ground * 1.1f;
  const Vec3 ambient = lerp(ambientGround, ambientSky, n.y * 0.5f + 0.5f);
  color += ambient * albedo * (0.38f * (1.0f - material.metallic * 0.7f));

  // Environment specular: reflect the sky and weight by the Fresnel term at the
  // viewing angle. This is what makes metals read as metal without a probe.
  const Vec3 incident = normalize(world - ctx.camera.position);
  const Vec3 reflectionDir = incident - n * (2.0f * dot(incident, n));
  const Vec3 ambientFresnel = f0 + (Vec3{1.0f} - f0) * std::pow(1.0f - nDotV, 5.0f);
  color += skyColor(reflectionDir, scene) * ambientFresnel * (1.0f - roughness * 0.65f) * 0.9f;

  color += material.emissive * material.emissiveStrength;

  const float distance = length(world - ctx.camera.position);
  if (scene.fog.enabled && scene.fog.density > 0.0f) {
    const float fogAmount = 1.0f - std::exp(-scene.fog.density * distance);
    color = lerp(color, scene.fog.color, clampf(fogAmount, 0.0f, 0.9f));
  }
  return color;
}

void rasterizeDepthTriangle(const Vec3 ndc[3], float* depth, int width, int height, int& triangleCount) {
  const float area = (ndc[1].x - ndc[0].x) * (ndc[2].y - ndc[0].y) -
                     (ndc[2].x - ndc[0].x) * (ndc[1].y - ndc[0].y);
  if (std::fabs(area) < 1e-9f) return;
  triangleCount++;

  const float minXf = std::min({ndc[0].x, ndc[1].x, ndc[2].x});
  const float maxXf = std::max({ndc[0].x, ndc[1].x, ndc[2].x});
  const float minYf = std::min({ndc[0].y, ndc[1].y, ndc[2].y});
  const float maxYf = std::max({ndc[0].y, ndc[1].y, ndc[2].y});

  const int minX = std::max(0, static_cast<int>((minXf * 0.5f + 0.5f) * width));
  const int maxX = std::min(width - 1, static_cast<int>((maxXf * 0.5f + 0.5f) * width) + 1);
  const int minY = std::max(0, static_cast<int>((0.5f - maxYf * 0.5f) * height));
  const int maxY = std::min(height - 1, static_cast<int>((0.5f - minYf * 0.5f) * height) + 1);
  if (minX > maxX || minY > maxY) return;

  const float inverseArea = 1.0f / area;
  for (int y = minY; y <= maxY; y++) {
    const float ndcY = 1.0f - (static_cast<float>(y) + 0.5f) / static_cast<float>(height) * 2.0f;
    for (int x = minX; x <= maxX; x++) {
      const float ndcX = ((static_cast<float>(x) + 0.5f) / static_cast<float>(width)) * 2.0f - 1.0f;
      const float w0 = ((ndc[1].x - ndcX) * (ndc[2].y - ndcY) - (ndc[2].x - ndcX) * (ndc[1].y - ndcY)) * inverseArea;
      const float w1 = ((ndc[2].x - ndcX) * (ndc[0].y - ndcY) - (ndc[0].x - ndcX) * (ndc[2].y - ndcY)) * inverseArea;
      const float w2 = 1.0f - w0 - w1;
      if (w0 < 0.0f || w1 < 0.0f || w2 < 0.0f) continue;
      const float z = w0 * ndc[0].z + w1 * ndc[1].z + w2 * ndc[2].z;
      float& stored = depth[static_cast<size_t>(y) * width + x];
      if (z < stored) stored = z;
    }
  }
}

std::vector<SurfaceVertex> clipNear(const SurfaceVertex in[3]) {
  std::vector<SurfaceVertex> out;
  constexpr float kNear = 1e-4f;
  for (int i = 0; i < 3; i++) {
    const SurfaceVertex& a = in[i];
    const SurfaceVertex& b = in[(i + 1) % 3];
    const float da = a.clip.w - kNear;
    const float db = b.clip.w - kNear;
    if (da >= 0.0f) out.push_back(a);
    if ((da >= 0.0f) != (db >= 0.0f)) {
      const float t = da / (da - db);
      SurfaceVertex v;
      v.clip = Vec4{a.clip.x + (b.clip.x - a.clip.x) * t, a.clip.y + (b.clip.y - a.clip.y) * t,
                    a.clip.z + (b.clip.z - a.clip.z) * t, a.clip.w + (b.clip.w - a.clip.w) * t};
      v.world = lerp(a.world, b.world, t);
      v.normal = lerp(a.normal, b.normal, t);
      v.uv = Vec2{lerpf(a.uv.x, b.uv.x, t), lerpf(a.uv.y, b.uv.y, t)};
      out.push_back(v);
    }
  }
  return out;
}

void rasterizeMesh(ClipContext& ctx, const Mesh& mesh, const Mat4& model, const Mat4& viewProj, int materialIndex,
                   int bandY0, int bandY1) {
  Framebuffer& fb = *ctx.fb;
  const Material& material = ctx.scene.materials[static_cast<size_t>(std::max(materialIndex, 0))];

  std::vector<SurfaceVertex> transformed(mesh.vertices.size());
  for (size_t i = 0; i < mesh.vertices.size(); i++) {
    const Vertex& v = mesh.vertices[i];
    SurfaceVertex& out = transformed[i];
    out.world = model.transformPoint(v.position);
    out.clip = viewProj * Vec4(out.world, 1.0f);
    // Normals use the inverse-transpose of the upper 3x3; for uniformly scaled
    // nodes the model matrix is enough, so transform and renormalise.
    out.normal = normalize(model.transformDirection(v.normal));
    out.uv = v.uv;
  }

  for (size_t i = 0; i + 2 < mesh.indices.size(); i += 3) {
    SurfaceVertex tri[3] = {transformed[mesh.indices[i]], transformed[mesh.indices[i + 1]],
                            transformed[mesh.indices[i + 2]]};
    if (tri[0].clip.w <= 1e-4f && tri[1].clip.w <= 1e-4f && tri[2].clip.w <= 1e-4f) {
      ctx.stats.trianglesCulled++;
      continue;
    }
    std::vector<SurfaceVertex> polygon = clipNear(tri);
    if (polygon.size() < 3) {
      ctx.stats.trianglesCulled++;
      continue;
    }

    for (size_t k = 2; k < polygon.size(); k++) {
      SurfaceVertex a = polygon[0];
      SurfaceVertex b = polygon[k - 1];
      SurfaceVertex c = polygon[k];

      const Vec3 ndc[3] = {
          Vec3{a.clip.x / a.clip.w, a.clip.y / a.clip.w, a.clip.z / a.clip.w},
          Vec3{b.clip.x / b.clip.w, b.clip.y / b.clip.w, b.clip.z / b.clip.w},
          Vec3{c.clip.x / c.clip.w, c.clip.y / c.clip.w, c.clip.z / c.clip.w},
      };

      // NDC keeps y up, so a counter-clockwise (front facing) triangle has a
      // positive signed area; clockwise means back facing.
      const float area = (ndc[1].x - ndc[0].x) * (ndc[2].y - ndc[0].y) -
                         (ndc[2].x - ndc[0].x) * (ndc[1].y - ndc[0].y);
      if (area <= 0.0f) {
        ctx.stats.trianglesCulled++;
        continue;
      }

      SurfaceVertex poly[3] = {a, b, c};
      const float invW[3] = {1.0f / a.clip.w, 1.0f / b.clip.w, 1.0f / c.clip.w};

      const float minXf = std::min({ndc[0].x, ndc[1].x, ndc[2].x});
      const float maxXf = std::max({ndc[0].x, ndc[1].x, ndc[2].x});
      const float minYf = std::min({ndc[0].y, ndc[1].y, ndc[2].y});
      const float maxYf = std::max({ndc[0].y, ndc[1].y, ndc[2].y});
      const int minX = std::max(0, static_cast<int>((minXf * 0.5f + 0.5f) * fb.width));
      const int maxX = std::min(fb.width - 1, static_cast<int>((maxXf * 0.5f + 0.5f) * fb.width) + 1);
      int minY = std::max(0, static_cast<int>((0.5f - maxYf * 0.5f) * fb.height));
      int maxY = std::min(fb.height - 1, static_cast<int>((0.5f - minYf * 0.5f) * fb.height) + 1);
      if (minX > maxX || minY > maxY) continue;

      // Bands split the screen between worker threads. A triangle is counted by
      // exactly one band (the one containing its centroid) so the statistics add
      // up to the real drawn triangle count.
      const float centroidNdcY = (ndc[0].y + ndc[1].y + ndc[2].y) / 3.0f;
      const int centroidY = static_cast<int>((0.5f - centroidNdcY * 0.5f) * static_cast<float>(fb.height));
      if (centroidY >= bandY0 && centroidY < bandY1) ctx.stats.triangles++;
      minY = std::max(minY, bandY0);
      maxY = std::min(maxY, bandY1 - 1);
      if (minY > maxY) continue;
      const float inverseArea = 1.0f / area;

      for (int y = minY; y <= maxY; y++) {
        const float ndcY = 1.0f - (static_cast<float>(y) + 0.5f) / static_cast<float>(fb.height) * 2.0f;
        for (int x = minX; x <= maxX; x++) {
          const float ndcX = ((static_cast<float>(x) + 0.5f) / static_cast<float>(fb.width)) * 2.0f - 1.0f;
          const float w0 = ((ndc[1].x - ndcX) * (ndc[2].y - ndcY) - (ndc[2].x - ndcX) * (ndc[1].y - ndcY)) * inverseArea;
          const float w1 = ((ndc[2].x - ndcX) * (ndc[0].y - ndcY) - (ndc[0].x - ndcX) * (ndc[2].y - ndcY)) * inverseArea;
          const float w2 = 1.0f - w0 - w1;
          if (w0 < 0.0f || w1 < 0.0f || w2 < 0.0f) continue;

          const float z = w0 * ndc[0].z + w1 * ndc[1].z + w2 * ndc[2].z;
          const size_t index = static_cast<size_t>(y) * fb.width + x;
          if (z > fb.depth[index]) continue;

          const float perspective = w0 * invW[0] + w1 * invW[1] + w2 * invW[2];
          const float p0 = (w0 * invW[0]) / perspective;
          const float p1 = (w1 * invW[1]) / perspective;
          const float p2 = (w2 * invW[2]) / perspective;

          const Vec3 world = poly[0].world * p0 + poly[1].world * p1 + poly[2].world * p2;
          const Vec3 normal = poly[0].normal * p0 + poly[1].normal * p1 + poly[2].normal * p2;
          const Vec2 uv{poly[0].uv.x * p0 + poly[1].uv.x * p1 + poly[2].uv.x * p2,
                        poly[0].uv.y * p0 + poly[1].uv.y * p1 + poly[2].uv.y * p2};

          Vec3 color = shadeSurface(ctx, material, world, normal, uv);
          if (ctx.options.wireframe) {
            const float edge = std::min({w0, w1, w2});
            if (edge < 0.01f) color = Vec3{1.0f, 0.55f, 0.15f};
          }
          fb.depth[index] = z;
          fb.color[index * 3 + 0] = color.x;
          fb.color[index * 3 + 1] = color.y;
          fb.color[index * 3 + 2] = color.z;
          ctx.stats.pixelsShaded++;
        }
      }
    }
  }
}

void buildShadowMap(ShadowMap& shadow, ClipContext& ctx, const std::vector<Instance>& instances, int size) {
  const AABB bounds = shadowFocusBounds(ctx.scene);
  if (bounds.empty()) return;
  const Vec3 center = bounds.center();
  const float radius = std::max(length(bounds.size()) * 0.5f, 1.0f);
  const Vec3 lightDir = normalize(ctx.scene.sun.direction);
  const Vec3 eye = center - lightDir * (radius * 2.5f);
  Vec3 up{0, 1, 0};
  if (std::fabs(dot(normalize(-lightDir), up)) > 0.98f) up = Vec3{0, 0, 1};
  const Mat4 lightView = Mat4::lookAt(eye, center, up);
  const Mat4 lightProj = Mat4::orthographic(-radius * 1.15f, radius * 1.15f, -radius * 1.15f, radius * 1.15f,
                                            0.05f, radius * 5.0f);
  shadow.matrix = lightProj * lightView;
  shadow.size = size;
  shadow.depth.assign(static_cast<size_t>(size) * size, std::numeric_limits<float>::infinity());
  shadow.valid = true;

  for (const Instance& instance : instances) {
    const Mesh& mesh = ctx.scene.meshes[static_cast<size_t>(instance.mesh)];
    const Mat4 mvp = shadow.matrix * instance.world;
    std::vector<Vec3> clip(mesh.vertices.size());
    for (size_t i = 0; i < mesh.vertices.size(); i++) {
      const Vec4 c = mvp * Vec4(mesh.vertices[i].position, 1.0f);
      clip[i] = Vec3{c.x / std::max(c.w, 1e-4f), c.y / std::max(c.w, 1e-4f), c.z / std::max(c.w, 1e-4f)};
    }
    for (size_t i = 0; i + 2 < mesh.indices.size(); i += 3) {
      const Vec3 tri[3] = {clip[mesh.indices[i]], clip[mesh.indices[i + 1]], clip[mesh.indices[i + 2]]};
      int counted = 0;
      rasterizeDepthTriangle(tri, shadow.depth.data(), size, size, counted);
      ctx.stats.shadowTriangles += counted;
    }
  }
}

}  // namespace

AABB shadowFocusBounds(const Scene& scene) {
  const AABB all = scene.bounds();
  if (all.empty()) return all;
  const float sceneRadius = length(all.size()) * 0.5f;
  if (sceneRadius <= 1e-4f) return all;

  std::vector<Instance> instances;
  for (const Node& root : scene.roots) gatherInstances(scene, root, Mat4::identity(), instances);

  AABB focus;
  for (const Instance& instance : instances) {
    const Mesh& mesh = scene.meshes[static_cast<size_t>(instance.mesh)];
    if (mesh.bounds.empty()) continue;
    const AABB world = transformedBounds(mesh.bounds, instance.world);
    // Large surfaces (ground planes, skydomes) do not help the shadow frustum.
    if (length(world.size()) * 0.5f > sceneRadius * 0.4f) continue;
    focus.expand(world.min);
    focus.expand(world.max);
  }
  if (focus.empty()) return all;

  const Vec3 center = focus.center();
  const float radius = std::max(length(focus.size()) * 0.5f, 0.5f) * 1.7f;
  AABB out;
  out.expand(center - Vec3{radius, radius, radius});
  out.expand(center + Vec3{radius, radius, radius});
  out.min.x = std::max(out.min.x, all.min.x);
  out.min.z = std::max(out.min.z, all.min.z);
  out.max.x = std::min(out.max.x, all.max.x);
  out.max.z = std::min(out.max.z, all.max.z);
  return out;
}

Framebuffer downsampleFramebuffer(const Framebuffer& source, int width, int height) {
  Framebuffer out;
  out.resize(width, height);
  if (source.width <= 0 || source.height <= 0) return out;
  for (int y = 0; y < height; y++) {
    const int y0 = static_cast<int>(static_cast<float>(y) * source.height / height);
    const int y1 = std::max(y0 + 1, static_cast<int>(static_cast<float>(y + 1) * source.height / height));
    for (int x = 0; x < width; x++) {
      const int x0 = static_cast<int>(static_cast<float>(x) * source.width / width);
      const int x1 = std::max(x0 + 1, static_cast<int>(static_cast<float>(x + 1) * source.width / width));
      Vec3 sum{0, 0, 0};
      int count = 0;
      for (int sy = y0; sy < y1 && sy < source.height; sy++) {
        for (int sx = x0; sx < x1 && sx < source.width; sx++) {
          const size_t i = (static_cast<size_t>(sy) * source.width + sx) * 3;
          sum += Vec3{source.color[i], source.color[i + 1], source.color[i + 2]};
          count++;
        }
      }
      if (count > 0) sum = sum / static_cast<float>(count);
      const size_t index = (static_cast<size_t>(y) * width + x) * 3;
      out.color[index + 0] = sum.x;
      out.color[index + 1] = sum.y;
      out.color[index + 2] = sum.z;
      out.depth[static_cast<size_t>(y) * width + x] = 0.0f;
    }
  }
  return out;
}

void Framebuffer::resize(int w_arg, int h_arg) {
  width = std::max(w_arg, 1);
  height = std::max(h_arg, 1);
  color.assign(static_cast<size_t>(width) * height * 3, 0.0f);
  depth.assign(static_cast<size_t>(width) * height, std::numeric_limits<float>::infinity());
}

void Framebuffer::clear(const Vec3& colorValue) {
  for (size_t i = 0; i < color.size(); i += 3) {
    color[i + 0] = colorValue.x;
    color[i + 1] = colorValue.y;
    color[i + 2] = colorValue.z;
  }
  std::fill(depth.begin(), depth.end(), std::numeric_limits<float>::infinity());
}

Vec3 Framebuffer::pixel(int x, int y) const {
  if (x < 0 || y < 0 || x >= width || y >= height) return {};
  const size_t i = (static_cast<size_t>(y) * width + x) * 3;
  return {color[i], color[i + 1], color[i + 2]};
}

void orbitCamera(Camera& camera, float yawDegrees, float pitchDegrees, float distance) {
  const float yaw = radians(yawDegrees);
  const float pitch = radians(clampf(pitchDegrees, -85.0f, 85.0f));
  camera.position = Vec3{camera.target.x + std::cos(pitch) * std::sin(yaw) * distance,
                         camera.target.y + std::sin(pitch) * distance,
                         camera.target.z + std::cos(pitch) * std::cos(yaw) * distance};
}

RenderStats renderScene(const Scene& scene, const Camera& camera, Framebuffer& target,
                        const RenderOptions& options) {
  const auto start = std::chrono::steady_clock::now();
  if (target.width <= 0 || target.height <= 0) target.resize(1280, 720);

  ClipContext ctx{scene, camera, options, Mat4::identity(), Mat4::identity(), nullptr, &target, {}};
  const float aspect = static_cast<float>(target.width) / static_cast<float>(target.height);
  ctx.view = camera.view();
  ctx.viewProj = camera.projection(aspect) * ctx.view;

  std::vector<Instance> instances;
  for (const Node& root : scene.roots) gatherInstances(scene, root, Mat4::identity(), instances);

  ShadowMap shadow;
  if (options.shadows && scene.post.shadows) {
    buildShadowMap(shadow, ctx, instances, std::max(options.shadowMapSize, 128));
    ctx.shadow = &shadow;
  }

  // Worker count: explicit request, otherwise hardware concurrency (capped).
  int threads = options.threads;
  if (threads <= 0) threads = static_cast<int>(std::thread::hardware_concurrency());
  threads = std::max(1, std::min(threads, 16));
  threads = std::min(threads, target.height);
  if (options.wireframe) threads = 1;  // wireframe writes lines; keep it deterministic
  ctx.stats.threadsUsed = threads;

  auto bandRange = [&](int band, int bands, int& y0, int& y1) {
    y0 = static_cast<int>(static_cast<long long>(target.height) * band / bands);
    y1 = static_cast<int>(static_cast<long long>(target.height) * (band + 1) / bands);
  };

  // Sky background (also the clear for every pixel; shading overwrites covered ones).
  const Vec3 forward = normalize(camera.target - camera.position);
  Vec3 right = normalize(cross(forward, camera.up));
  if (length(right) < kEpsilon) right = Vec3{1, 0, 0};
  const Vec3 up = cross(right, forward);
  const float tanHalf = std::tan(radians(camera.fovYDegrees) * 0.5f);

  auto fillSky = [&](int y0, int y1) {
    for (int y = y0; y < y1; y++) {
      const float ndcY = 1.0f - (static_cast<float>(y) + 0.5f) / static_cast<float>(target.height) * 2.0f;
      for (int x = 0; x < target.width; x++) {
        const float ndcX = ((static_cast<float>(x) + 0.5f) / static_cast<float>(target.width)) * 2.0f - 1.0f;
        const Vec3 dir = normalize(forward + right * (ndcX * aspect * tanHalf) + up * (ndcY * tanHalf));
        const Vec3 color = skyColor(dir, scene);
        const size_t i = (static_cast<size_t>(y) * target.width + x) * 3;
        target.color[i + 0] = color.x;
        target.color[i + 1] = color.y;
        target.color[i + 2] = color.z;
      }
    }
  };

  auto rasterAll = [&](ClipContext& context, int y0, int y1) {
    for (const Instance& instance : instances) {
      const Mesh& mesh = scene.meshes[static_cast<size_t>(instance.mesh)];
      rasterizeMesh(context, mesh, instance.world, context.viewProj, instance.material, y0, y1);
    }
  };

  if (threads <= 1) {
    fillSky(0, target.height);
    rasterAll(ctx, 0, target.height);
  } else {
    std::vector<ClipContext> contexts;
    contexts.reserve(static_cast<size_t>(threads));
    for (int i = 0; i < threads; i++) {
      contexts.push_back(ctx);
      contexts.back().stats = {};
    }
    std::vector<std::thread> workers;
    workers.reserve(static_cast<size_t>(threads));
    for (int i = 0; i < threads; i++) {
      int y0 = 0, y1 = 0;
      bandRange(i, threads, y0, y1);
      ClipContext* context = &contexts[static_cast<size_t>(i)];
      workers.emplace_back([context, &fillSky, &rasterAll, y0, y1]() {
        fillSky(y0, y1);
        rasterAll(*context, y0, y1);
      });
    }
    for (std::thread& worker : workers) worker.join();
    for (const ClipContext& partial : contexts) {
      ctx.stats.triangles += partial.stats.triangles;
      ctx.stats.trianglesCulled += partial.stats.trianglesCulled;
      ctx.stats.shadowTriangles += partial.stats.shadowTriangles;
      ctx.stats.pixelsShaded += partial.stats.pixelsShaded;
    }
  }

  const auto end = std::chrono::steady_clock::now();
  ctx.stats.milliseconds = std::chrono::duration<double, std::milli>(end - start).count();
  return ctx.stats;
}

namespace {

// Bright-pass + separable Gaussian blur at quarter resolution. Cheap, stable and
// enough to make emissive surfaces and sun-facing highlights glow like a real
// HDR pipeline instead of clamping to a flat colour.
std::vector<Vec3> buildBloom(const Framebuffer& fb, float threshold, int& outWidth, int& outHeight) {
  outWidth = std::max(1, fb.width / 4);
  outHeight = std::max(1, fb.height / 4);
  std::vector<Vec3> bright(static_cast<size_t>(outWidth) * outHeight);
  for (int y = 0; y < outHeight; y++) {
    for (int x = 0; x < outWidth; x++) {
      Vec3 sum{0, 0, 0};
      int count = 0;
      for (int dy = 0; dy < 4; dy++) {
        const int sy = std::min(fb.height - 1, y * 4 + dy);
        for (int dx = 0; dx < 4; dx++) {
          const int sx = std::min(fb.width - 1, x * 4 + dx);
          const size_t i = (static_cast<size_t>(sy) * fb.width + sx) * 3;
          sum += Vec3{fb.color[i], fb.color[i + 1], fb.color[i + 2]};
          count++;
        }
      }
      sum = sum / static_cast<float>(std::max(count, 1));
      const float luma = dot(sum, Vec3{0.2126f, 0.7152f, 0.0722f});
      const float contribution = std::max(luma - threshold, 0.0f);
      bright[static_cast<size_t>(y) * outWidth + x] = sum * (contribution > 0.0f ? contribution / std::max(luma, 1e-4f) : 0.0f);
    }
  }

  const float weights[5] = {0.227027f, 0.194594f, 0.121621f, 0.054054f, 0.016216f};
  std::vector<Vec3> temp(bright.size());
  for (int y = 0; y < outHeight; y++) {
    for (int x = 0; x < outWidth; x++) {
      Vec3 sum = bright[static_cast<size_t>(y) * outWidth + x] * weights[0];
      for (int k = 1; k < 5; k++) {
        const int xr = std::min(outWidth - 1, x + k);
        const int xl = std::max(0, x - k);
        sum += bright[static_cast<size_t>(y) * outWidth + xr] * weights[k];
        sum += bright[static_cast<size_t>(y) * outWidth + xl] * weights[k];
      }
      temp[static_cast<size_t>(y) * outWidth + x] = sum;
    }
  }
  std::vector<Vec3> blurred(bright.size());
  for (int y = 0; y < outHeight; y++) {
    for (int x = 0; x < outWidth; x++) {
      Vec3 sum = temp[static_cast<size_t>(y) * outWidth + x] * weights[0];
      for (int k = 1; k < 5; k++) {
        const int yd = std::min(outHeight - 1, y + k);
        const int yu = std::max(0, y - k);
        sum += temp[static_cast<size_t>(yd) * outWidth + x] * weights[k];
        sum += temp[static_cast<size_t>(yu) * outWidth + x] * weights[k];
      }
      blurred[static_cast<size_t>(y) * outWidth + x] = sum;
    }
  }
  return blurred;
}

Vec3 sampleBloom(const std::vector<Vec3>& bloom, int width, int height, float u, float v) {
  const float fx = clampf(u * static_cast<float>(width) - 0.5f, 0.0f, static_cast<float>(width - 1));
  const float fy = clampf(v * static_cast<float>(height) - 0.5f, 0.0f, static_cast<float>(height - 1));
  const int x0 = static_cast<int>(fx);
  const int y0 = static_cast<int>(fy);
  const int x1 = std::min(x0 + 1, width - 1);
  const int y1 = std::min(y0 + 1, height - 1);
  const float tx = fx - static_cast<float>(x0);
  const float ty = fy - static_cast<float>(y0);
  const Vec3 a = bloom[static_cast<size_t>(y0) * width + x0];
  const Vec3 b = bloom[static_cast<size_t>(y0) * width + x1];
  const Vec3 c = bloom[static_cast<size_t>(y1) * width + x0];
  const Vec3 d = bloom[static_cast<size_t>(y1) * width + x1];
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

}  // namespace

std::vector<uint8_t> resolveToLdr(const Framebuffer& fb, const PostSettings& post) {
  std::vector<uint8_t> out(static_cast<size_t>(fb.width) * fb.height * 3);
  int bloomWidth = 0;
  int bloomHeight = 0;
  std::vector<Vec3> bloom;
  if (post.bloom && post.bloomIntensity > 0.0f && fb.width > 8 && fb.height > 8) {
    bloom = buildBloom(fb, post.bloomThreshold, bloomWidth, bloomHeight);
  }
  const float invGamma = 1.0f / 2.2f;
  for (int y = 0; y < fb.height; y++) {
    for (int x = 0; x < fb.width; x++) {
      const size_t i = (static_cast<size_t>(y) * fb.width + x) * 3;
      Vec3 color{fb.color[i], fb.color[i + 1], fb.color[i + 2]};
      if (!bloom.empty()) {
        const float u = (static_cast<float>(x) + 0.5f) / static_cast<float>(fb.width);
        const float v = (static_cast<float>(y) + 0.5f) / static_cast<float>(fb.height);
        color += sampleBloom(bloom, bloomWidth, bloomHeight, u, v) * post.bloomIntensity;
      }
      color = color * post.exposure;
      color = acesTonemap(color);

      const float luma = dot(color, Vec3{0.2126f, 0.7152f, 0.0722f});
      color = lerp(Vec3{luma}, color, post.saturation);
      color = (color - Vec3{0.5f}) * post.contrast + Vec3{0.5f};

      const float dx = (static_cast<float>(x) / fb.width - 0.5f) * 2.0f;
      const float dy = (static_cast<float>(y) / fb.height - 0.5f) * 2.0f;
      const float radius = std::sqrt(dx * dx + dy * dy) * 0.72f;
      const float vignette = 1.0f - post.vignette * clampf(radius * radius, 0.0f, 1.0f);
      color = color * vignette;

      out[i + 0] = static_cast<uint8_t>(clampf(std::pow(clampf(color.x, 0.0f, 1.0f), invGamma), 0.0f, 1.0f) * 255.0f + 0.5f);
      out[i + 1] = static_cast<uint8_t>(clampf(std::pow(clampf(color.y, 0.0f, 1.0f), invGamma), 0.0f, 1.0f) * 255.0f + 0.5f);
      out[i + 2] = static_cast<uint8_t>(clampf(std::pow(clampf(color.z, 0.0f, 1.0f), invGamma), 0.0f, 1.0f) * 255.0f + 0.5f);
    }
  }
  return out;
}

}  // namespace astra
