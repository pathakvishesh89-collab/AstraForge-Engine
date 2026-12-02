// AstraForge native — scene representation and asset building.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "astra/image.hpp"
#include "astra/math.hpp"

namespace astra {

struct Vertex {
  Vec3 position;
  Vec3 normal;
  Vec2 uv;
};

struct Mesh {
  std::string name;
  std::vector<Vertex> vertices;
  std::vector<uint32_t> indices;
  AABB bounds;

  void recomputeBounds();
  size_t triangleCount() const { return indices.size() / 3; }
};

struct Material {
  std::string name = "Default";
  Vec3 albedo{0.78f, 0.79f, 0.82f};
  float metallic = 0.0f;
  float roughness = 0.55f;
  Vec3 emissive{0, 0, 0};
  float emissiveStrength = 0.0f;
  float opacity = 1.0f;
  /** > 0 draws a procedural checker in UV space at this scale (used by the ground). */
  float checkerScale = 0.0f;
  /** Index into Scene::textures sampled as the base colour (sRGB); -1 = none. */
  int albedoTexture = -1;
};

struct Node {
  std::string name;
  Transform transform;
  int mesh = -1;
  int material = -1;
  std::string primitive;  // editor tag: "cube", "sphere", "plane", ... (kept so scenes round-trip)
  std::vector<Node> children;
};

struct DirectionalLight {
  Vec3 direction = normalize(Vec3{-0.45f, -0.72f, -0.53f});
  Vec3 color{1.0f, 0.94f, 0.86f};
  float intensity = 3.1f;
};

struct SkySettings {
  Vec3 zenith{0.045f, 0.078f, 0.145f};
  Vec3 horizon{0.42f, 0.55f, 0.68f};
  Vec3 ground{0.05f, 0.055f, 0.065f};
  Vec3 sunColor{1.0f, 0.88f, 0.72f};
  float sunSize = 0.985f;
  float sunGlow = 1.0f;
};

struct FogSettings {
  bool enabled = true;
  Vec3 color{0.36f, 0.45f, 0.55f};
  float density = 0.010f;
};

struct PostSettings {
  bool shadows = true;
  bool bloom = true;
  float bloomThreshold = 1.15f;
  float bloomIntensity = 0.75f;
  float exposure = 1.05f;
  float vignette = 0.28f;
  float saturation = 1.06f;
  float contrast = 1.04f;
};

struct Scene {
  std::string name = "Untitled";
  std::vector<Node> roots;
  std::vector<Mesh> meshes;
  std::vector<Material> materials;
  std::vector<Image> textures;
  DirectionalLight sun;
  SkySettings sky;
  FogSettings fog;
  PostSettings post;

  int addMesh(Mesh mesh);
  int addMaterial(Material material);
  int addTexture(Image image);
  Node& addRoot(const std::string& name);
  AABB bounds() const;
};

// Procedural primitives (same set the editor ships).
Mesh makeCube(float size = 1.0f);
Mesh makeSphere(float radius = 0.5f, int segments = 48, int rings = 24);
Mesh makePlane(float width = 1.0f, float depth = 1.0f, int tiles = 1);
Mesh makeTorus(float major = 0.5f, float minor = 0.15f, int majorSegments = 48, int minorSegments = 20);
Mesh makeCylinder(float radius = 0.5f, float height = 1.0f, int segments = 40);

// Wavefront OBJ import: v / vn / vt / f (triangles, quads and n-gons; negative
// indices; per-object grouping merged into one mesh).
struct ObjImportResult {
  bool ok = false;
  std::string error;
  Mesh mesh;
  size_t objects = 0;
};

ObjImportResult loadObj(const std::string& text, const std::string& name = "obj");
ObjImportResult loadObjFile(const std::string& path);

}  // namespace astra
