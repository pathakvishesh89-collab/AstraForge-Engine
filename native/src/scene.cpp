#include "astra/scene.hpp"

#include <cctype>
#include <cstdlib>
#include <cstdio>
#include <fstream>
#include <map>
#include <sstream>
#include <tuple>

namespace astra {

void Mesh::recomputeBounds() {
  bounds = AABB{};
  for (const Vertex& v : vertices) bounds.expand(v.position);
}

int Scene::addMesh(Mesh mesh) {
  mesh.recomputeBounds();
  meshes.push_back(std::move(mesh));
  return static_cast<int>(meshes.size()) - 1;
}

int Scene::addTexture(Image image) {
  textures.push_back(std::move(image));
  return static_cast<int>(textures.size()) - 1;
}

int Scene::addMaterial(Material material) {
  materials.push_back(std::move(material));
  return static_cast<int>(materials.size()) - 1;
}

Node& Scene::addRoot(const std::string& name) {
  roots.push_back(Node{name, {}, -1, -1, {}});
  return roots.back();
}

static void accumulateBounds(const Node& node, const Mat4& parent, const std::vector<Mesh>& meshes, AABB& out) {
  const Mat4 world = parent * node.transform.matrix();
  if (node.mesh >= 0 && node.mesh < static_cast<int>(meshes.size())) {
    out.expand(meshes[static_cast<size_t>(node.mesh)].bounds.transformed(world));
  }
  for (const Node& child : node.children) accumulateBounds(child, world, meshes, out);
}

AABB Scene::bounds() const {
  AABB out;
  for (const Node& root : roots) accumulateBounds(root, Mat4::identity(), meshes, out);
  return out;
}

// ------------------------------------------------------------- primitives

Mesh makeCube(float size) {
  const float h = size * 0.5f;
  Mesh mesh;
  mesh.name = "Cube";
  struct Face {
    Vec3 normal;
    Vec3 corners[4];
  };
  const Vec3 p[8] = {
      {-h, -h, -h}, {h, -h, -h}, {h, h, -h}, {-h, h, -h},
      {-h, -h, h},  {h, -h, h},  {h, h, h},  {-h, h, h},
  };
  const Face faces[6] = {
      {{0, 0, 1}, {p[4], p[5], p[6], p[7]}},
      {{0, 0, -1}, {p[1], p[0], p[3], p[2]}},
      {{1, 0, 0}, {p[5], p[1], p[2], p[6]}},
      {{-1, 0, 0}, {p[0], p[4], p[7], p[3]}},
      {{0, 1, 0}, {p[7], p[6], p[2], p[3]}},
      {{0, -1, 0}, {p[0], p[1], p[5], p[4]}},
  };
  const Vec2 uvs[4] = {{0, 1}, {1, 1}, {1, 0}, {0, 0}};
  for (const Face& face : faces) {
    const uint32_t base = static_cast<uint32_t>(mesh.vertices.size());
    for (int i = 0; i < 4; i++) mesh.vertices.push_back({face.corners[i], face.normal, uvs[i]});
    mesh.indices.insert(mesh.indices.end(), {base, base + 1, base + 2, base, base + 2, base + 3});
  }
  mesh.recomputeBounds();
  return mesh;
}

Mesh makeSphere(float radius, int segments, int rings) {
  Mesh mesh;
  mesh.name = "Sphere";
  for (int ring = 0; ring <= rings; ring++) {
    const float v = static_cast<float>(ring) / static_cast<float>(rings);
    const float phi = v * kPi;
    for (int seg = 0; seg <= segments; seg++) {
      const float u = static_cast<float>(seg) / static_cast<float>(segments);
      const float theta = u * 2.0f * kPi;
      const Vec3 n{std::sin(phi) * std::cos(theta), std::cos(phi), std::sin(phi) * std::sin(theta)};
      mesh.vertices.push_back({n * radius, n, {u, 1.0f - v}});
    }
  }
  for (int ring = 0; ring < rings; ring++) {
    for (int seg = 0; seg < segments; seg++) {
      const uint32_t a = static_cast<uint32_t>(ring * (segments + 1) + seg);
      const uint32_t b = a + static_cast<uint32_t>(segments + 1);
      mesh.indices.insert(mesh.indices.end(), {a, a + 1, b, a + 1, b + 1, b});
    }
  }
  mesh.recomputeBounds();
  return mesh;
}

Mesh makePlane(float width, float depth, int tiles) {
  Mesh mesh;
  mesh.name = "Plane";
  if (tiles < 1) tiles = 1;
  for (int z = 0; z <= tiles; z++) {
    for (int x = 0; x <= tiles; x++) {
      const float u = static_cast<float>(x) / static_cast<float>(tiles);
      const float v = static_cast<float>(z) / static_cast<float>(tiles);
      mesh.vertices.push_back({{(u - 0.5f) * width, 0.0f, (v - 0.5f) * depth}, {0, 1, 0}, {u, v}});
    }
  }
  for (int z = 0; z < tiles; z++) {
    for (int x = 0; x < tiles; x++) {
      const uint32_t a = static_cast<uint32_t>(z * (tiles + 1) + x);
      const uint32_t b = a + static_cast<uint32_t>(tiles + 1);
      mesh.indices.insert(mesh.indices.end(), {a, b, a + 1, a + 1, b, b + 1});
    }
  }
  mesh.recomputeBounds();
  return mesh;
}

Mesh makeTorus(float major, float minor, int majorSegments, int minorSegments) {
  Mesh mesh;
  mesh.name = "Torus";
  for (int i = 0; i <= majorSegments; i++) {
    const float u = static_cast<float>(i) / static_cast<float>(majorSegments);
    const float theta = u * 2.0f * kPi;
    for (int j = 0; j <= minorSegments; j++) {
      const float v = static_cast<float>(j) / static_cast<float>(minorSegments);
      const float phi = v * 2.0f * kPi;
      const Vec3 center{std::cos(theta) * major, 0.0f, std::sin(theta) * major};
      const Vec3 normal{std::cos(theta) * std::cos(phi), std::sin(phi), std::sin(theta) * std::cos(phi)};
      mesh.vertices.push_back({center + normal * minor, normal, {u, v}});
    }
  }
  for (int i = 0; i < majorSegments; i++) {
    for (int j = 0; j < minorSegments; j++) {
      const uint32_t a = static_cast<uint32_t>(i * (minorSegments + 1) + j);
      const uint32_t b = a + static_cast<uint32_t>(minorSegments + 1);
      mesh.indices.insert(mesh.indices.end(), {a, a + 1, b, a + 1, b + 1, b});
    }
  }
  mesh.recomputeBounds();
  return mesh;
}

Mesh makeCylinder(float radius, float height, int segments) {
  Mesh mesh;
  mesh.name = "Cylinder";
  const float hy = height * 0.5f;
  for (int seg = 0; seg <= segments; seg++) {
    const float u = static_cast<float>(seg) / static_cast<float>(segments);
    const float theta = u * 2.0f * kPi;
    const Vec3 n{std::cos(theta), 0.0f, std::sin(theta)};
    mesh.vertices.push_back({{n.x * radius, -hy, n.z * radius}, n, {u, 1}});
    mesh.vertices.push_back({{n.x * radius, hy, n.z * radius}, n, {u, 0}});
  }
  for (int seg = 0; seg < segments; seg++) {
    const uint32_t a = static_cast<uint32_t>(seg * 2);
    mesh.indices.insert(mesh.indices.end(), {a, a + 1, a + 2, a + 1, a + 3, a + 2});
  }
  // Caps.
  for (int cap = 0; cap < 2; cap++) {
    const float y = cap == 0 ? -hy : hy;
    const Vec3 n{0.0f, cap == 0 ? -1.0f : 1.0f, 0.0f};
    const uint32_t center = static_cast<uint32_t>(mesh.vertices.size());
    mesh.vertices.push_back({{0, y, 0}, n, {0.5f, 0.5f}});
    for (int seg = 0; seg <= segments; seg++) {
      const float theta = static_cast<float>(seg) / static_cast<float>(segments) * 2.0f * kPi;
      mesh.vertices.push_back({{std::cos(theta) * radius, y, std::sin(theta) * radius}, n,
                               {std::cos(theta) * 0.5f + 0.5f, std::sin(theta) * 0.5f + 0.5f}});
    }
    for (int seg = 0; seg < segments; seg++) {
      const uint32_t a = center + 1 + static_cast<uint32_t>(seg);
      const uint32_t b = a + 1;
      if (cap == 0) mesh.indices.insert(mesh.indices.end(), {center, a, b});
      else mesh.indices.insert(mesh.indices.end(), {center, b, a});
    }
  }
  mesh.recomputeBounds();
  return mesh;
}

// ------------------------------------------------------------------- OBJ

namespace {

void computeSmoothNormals(Mesh& mesh) {
  for (Vertex& v : mesh.vertices) v.normal = Vec3{0, 0, 0};
  for (size_t i = 0; i + 2 < mesh.indices.size(); i += 3) {
    Vertex& a = mesh.vertices[mesh.indices[i]];
    Vertex& b = mesh.vertices[mesh.indices[i + 1]];
    Vertex& c = mesh.vertices[mesh.indices[i + 2]];
    const Vec3 n = cross(b.position - a.position, c.position - a.position);
    a.normal += n;
    b.normal += n;
    c.normal += n;
  }
  for (Vertex& v : mesh.vertices) v.normal = normalize(v.normal);
}

int resolveIndex(int raw, size_t count) {
  if (raw > 0) return raw - 1;
  if (raw < 0) return static_cast<int>(count) + raw;
  return -1;
}

}  // namespace

ObjImportResult loadObj(const std::string& text, const std::string& name) {
  ObjImportResult result;
  result.mesh.name = name;

  std::vector<Vec3> positions;
  std::vector<Vec3> normals;
  std::vector<Vec2> uvs;
  std::map<std::tuple<int, int, int>, uint32_t> cache;
  bool sawNormal = false;
  size_t objects = 0;

  auto vertexFor = [&](int p, int t, int n) -> uint32_t {
    const auto key = std::make_tuple(p, t, n);
    const auto it = cache.find(key);
    if (it != cache.end()) return it->second;
    Vertex v;
    if (p >= 0 && p < static_cast<int>(positions.size())) v.position = positions[static_cast<size_t>(p)];
    if (n >= 0 && n < static_cast<int>(normals.size())) {
      v.normal = normals[static_cast<size_t>(n)];
      sawNormal = true;
    }
    if (t >= 0 && t < static_cast<int>(uvs.size())) v.uv = uvs[static_cast<size_t>(t)];
    const uint32_t index = static_cast<uint32_t>(result.mesh.vertices.size());
    result.mesh.vertices.push_back(v);
    cache[key] = index;
    return index;
  };

  std::istringstream stream(text);
  std::string line;
  size_t lineNumber = 0;
  while (std::getline(stream, line)) {
    lineNumber++;
    if (!line.empty() && line.back() == '\r') line.pop_back();
    std::istringstream parts(line);
    std::string tag;
    if (!(parts >> tag)) continue;
    if (tag == "v") {
      Vec3 p;
      if (!(parts >> p.x >> p.y >> p.z)) {
        result.error = "malformed vertex on line " + std::to_string(lineNumber);
        return result;
      }
      positions.push_back(p);
    } else if (tag == "vn") {
      Vec3 n;
      if (!(parts >> n.x >> n.y >> n.z)) {
        result.error = "malformed normal on line " + std::to_string(lineNumber);
        return result;
      }
      normals.push_back(n);
    } else if (tag == "vt") {
      Vec2 uv;
      if (!(parts >> uv.x >> uv.y)) {
        result.error = "malformed texcoord on line " + std::to_string(lineNumber);
        return result;
      }
      uvs.push_back(uv);
    } else if (tag == "o" || tag == "g") {
      objects++;
    } else if (tag == "f") {
      std::vector<uint32_t> face;
      std::string token;
      while (parts >> token) {
        int p = 0, t = -1, n = -1;
        const size_t firstSlash = token.find('/');
        const std::string pText = firstSlash == std::string::npos ? token : token.substr(0, firstSlash);
        p = resolveIndex(std::atoi(pText.c_str()), positions.size());
        if (firstSlash != std::string::npos) {
          const size_t secondSlash = token.find('/', firstSlash + 1);
          const std::string tText =
              secondSlash == std::string::npos ? token.substr(firstSlash + 1)
                                               : token.substr(firstSlash + 1, secondSlash - firstSlash - 1);
          if (!tText.empty()) t = resolveIndex(std::atoi(tText.c_str()), uvs.size());
          if (secondSlash != std::string::npos) {
            n = resolveIndex(std::atoi(token.substr(secondSlash + 1).c_str()), normals.size());
          }
        }
        if (p < 0 || p >= static_cast<int>(positions.size())) {
          result.error = "face references a missing vertex on line " + std::to_string(lineNumber);
          return result;
        }
        face.push_back(vertexFor(p, t, n));
      }
      for (size_t i = 2; i < face.size(); i++) {
        result.mesh.indices.push_back(face[0]);
        result.mesh.indices.push_back(face[i - 1]);
        result.mesh.indices.push_back(face[i]);
      }
    }
  }

  if (result.mesh.vertices.empty() || result.mesh.indices.empty()) {
    result.error = "no faces found";
    return result;
  }
  if (!sawNormal) computeSmoothNormals(result.mesh);
  result.mesh.recomputeBounds();
  result.ok = true;
  result.objects = objects;
  return result;
}

ObjImportResult loadObjFile(const std::string& path) {
  std::ifstream file(path, std::ios::binary);
  if (!file) {
    ObjImportResult result;
    result.error = "could not open " + path;
    return result;
  }
  std::ostringstream buffer;
  buffer << file.rdbuf();
  std::string name = path;
  const size_t slash = name.find_last_of("/\\");
  if (slash != std::string::npos) name = name.substr(slash + 1);
  return loadObj(buffer.str(), name);
}

}  // namespace astra
