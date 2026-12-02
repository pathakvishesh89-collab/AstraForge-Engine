// AstraForge native — self-contained test suite (no gtest, no dependencies).

#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

#include "astra/image.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"

using namespace astra;

namespace {

int g_checks = 0;
int g_failures = 0;

void report(bool condition, const char* expression, int line) {
  g_checks++;
  if (!condition) {
    g_failures++;
    std::printf("  FAIL line %d: %s\n", line, expression);
  }
}

#define CHECK(expr) report((expr), #expr, __LINE__)

#define CHECK_NEAR(a, b, eps)                                                     \
  do {                                                                            \
    const double va = static_cast<double>(a);                                     \
    const double vb = static_cast<double>(b);                                     \
    report(std::fabs(va - vb) <= (eps), #a " ~= " #b, __LINE__);                  \
    if (std::fabs(va - vb) > (eps)) std::printf("       got %.6f vs %.6f\n", va, vb); \
  } while (0)

bool allFinite(const Mesh& mesh) {
  for (const Vertex& v : mesh.vertices) {
    if (!std::isfinite(v.position.x) || !std::isfinite(v.position.y) || !std::isfinite(v.position.z)) return false;
  }
  return true;
}

void testMath() {
  std::printf("math\n");
  const Quat q = Quat::axisAngle({0, 1, 0}, radians(90.0f));
  const Vec3 rotated = q.rotate({1, 0, 0});
  CHECK_NEAR(rotated.z, -1.0f, 1e-4);
  CHECK_NEAR(rotated.x, 0.0f, 1e-4);

  const Mat4 m = q.toMat4();
  const Vec3 byMatrix = m.transformDirection({1, 0, 0});
  CHECK_NEAR(byMatrix.z, rotated.z, 1e-4);

  CHECK_NEAR(dot(normalize(Vec3{3, 4, 0}), Vec3{1, 0, 0}), 0.6, 1e-4);

  const Quat a = Quat::axisAngle({0, 1, 0}, 0.0f);
  const Quat b = Quat::axisAngle({0, 1, 0}, radians(120.0f));
  const Quat half = Quat::slerp(a, b, 0.5f);
  const Vec3 halfRotated = half.rotate({1, 0, 0});
  CHECK_NEAR(halfRotated.z, -std::sin(radians(60.0f)), 1e-3);

  // Projection: a point on the view axis lands in the centre of the screen.
  const Mat4 view = Mat4::lookAt({0, 0, 5}, {0, 0, 0}, {0, 1, 0});
  const Mat4 proj = Mat4::perspective(radians(60.0f), 16.0f / 9.0f, 0.1f, 100.0f);
  const Vec4 clip = proj * (view * Vec4{0, 0, 0, 1});
  CHECK(clip.w > 0.0f);
  CHECK_NEAR(clip.x / clip.w, 0.0f, 1e-5);
  CHECK_NEAR(clip.y / clip.w, 0.0f, 1e-5);
  CHECK(clip.z / clip.w > 0.0f && clip.z / clip.w < 1.0f);

  // A point far to the right projects to positive NDC x.
  const Vec4 right = proj * (view * Vec4{2, 0, 0, 1});
  CHECK(right.x / right.w > 0.0f);

  // Ray/box.
  const AABB box{{-1, -1, -1}, {1, 1, 1}};
  CHECK_NEAR(intersectRayAABB({0, 0, 5}, {0, 0, -1}, box), 4.0f, 1e-4);
  CHECK(intersectRayAABB({0, 0, 5}, {0, 0, 1}, box) < 0.0f);
  CHECK(intersectRayAABB({5, 0, 0}, {-1, 0, 0}, box) > 0.0f);

  // Node transforms compose through the hierarchy.
  const Mat4 parent = Mat4::translate({1, 0, 0});
  const Mat4 child = Mat4::translate({0, 2, 0});
  CHECK_NEAR((parent * child).transformPoint({0, 0, 0}).y, 2.0f, 1e-5);
  CHECK_NEAR((parent * child).transformPoint({0, 0, 0}).x, 1.0f, 1e-5);
}

void testPrimitives() {
  std::printf("primitives\n");
  const Mesh cube = makeCube(2.0f);
  CHECK(cube.vertices.size() == 24);
  CHECK(cube.indices.size() == 36);
  CHECK_NEAR(cube.bounds.min.x, -1.0f, 1e-5);
  CHECK_NEAR(cube.bounds.max.y, 1.0f, 1e-5);
  CHECK(allFinite(cube));

  const Mesh sphere = makeSphere(2.0f, 32, 16);
  CHECK(!sphere.vertices.empty());
  CHECK(allFinite(sphere));
  CHECK_NEAR(sphere.bounds.max.y, 2.0f, 1e-3);
  for (const Vertex& v : sphere.vertices) {
    CHECK_NEAR(length(v.normal), 1.0f, 1e-3);
    break;
  }

  const Mesh plane = makePlane(10.0f, 6.0f, 4);
  CHECK_NEAR(plane.bounds.max.x, 5.0f, 1e-4);
  CHECK_NEAR(plane.bounds.max.z, 3.0f, 1e-4);
  CHECK(plane.indices.size() == 4u * 4u * 6u);

  const Mesh torus = makeTorus(1.0f, 0.25f, 32, 12);
  CHECK(allFinite(torus));
  CHECK_NEAR(torus.bounds.max.y, 0.25f, 1e-3);

  const Mesh cylinder = makeCylinder(0.5f, 2.0f, 24);
  CHECK(allFinite(cylinder));
  CHECK_NEAR(cylinder.bounds.max.y, 1.0f, 1e-4);
}

void testObj() {
  std::printf("obj import\n");
  const std::string quad = R"OBJ(
# square
v -1 0 -1
v  1 0 -1
v  1 0  1
v -1 0  1
vt 0 0
vt 1 0
vt 1 1
vt 0 1
f 1/1 2/2 3/3 4/4
)OBJ";
  const ObjImportResult result = loadObj(quad, "quad.obj");
  CHECK(result.ok);
  CHECK(result.mesh.indices.size() == 6);
  CHECK(result.mesh.vertices.size() == 4);
  CHECK_NEAR(result.mesh.bounds.max.x, 1.0f, 1e-5);

  // Negative indices + missing normals → generated, unit length.
  const std::string tri = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1\n";
  const ObjImportResult generated = loadObj(tri, "tri.obj");
  CHECK(generated.ok);
  CHECK(generated.mesh.indices.size() == 3);
  for (const Vertex& v : generated.mesh.vertices) {
    CHECK_NEAR(length(v.normal), 1.0f, 1e-4);
    break;
  }

  const ObjImportResult broken = loadObj("v 0 0 0\nf 1 2 3\n", "broken.obj");
  CHECK(!broken.ok);
  CHECK(!broken.error.empty());

  const ObjImportResult empty = loadObj("", "empty.obj");
  CHECK(!empty.ok);
}

void testPng() {
  std::printf("png encoder\n");
  CHECK(crc32(reinterpret_cast<const uint8_t*>("123456789"), 9) == 0xCBF43926u);
  CHECK(adler32(reinterpret_cast<const uint8_t*>("Wikipedia"), 9) == 0x11E60398u);

  const int w = 8, h = 4;
  std::vector<uint8_t> pixels(static_cast<size_t>(w) * h * 3);
  for (size_t i = 0; i < pixels.size(); i++) pixels[i] = static_cast<uint8_t>(i * 7);
  const std::vector<uint8_t> png = encodePng(w, h, pixels);
  CHECK(png.size() > 32);
  CHECK(png[0] == 0x89 && png[1] == 'P' && png[2] == 'N' && png[3] == 'G');
  CHECK(png[12] == 'I' && png[13] == 'H' && png[14] == 'D' && png[15] == 'R');
  const uint32_t width = (static_cast<uint32_t>(png[16]) << 24) | (static_cast<uint32_t>(png[17]) << 16) |
                         (static_cast<uint32_t>(png[18]) << 8) | png[19];
  const uint32_t height = (static_cast<uint32_t>(png[20]) << 24) | (static_cast<uint32_t>(png[21]) << 16) |
                          (static_cast<uint32_t>(png[22]) << 8) | png[23];
  CHECK(width == static_cast<uint32_t>(w));
  CHECK(height == static_cast<uint32_t>(h));
  CHECK(png[24] == 8 && png[25] == 2);
}

void testRasterizer() {
  std::printf("rasterizer\n");
  Scene scene;
  const int mesh = scene.addMesh(makeCube(2.0f));
  scene.addMaterial(Material{});

  Node& cube = scene.addRoot("Cube");
  cube.mesh = mesh;
  cube.material = 0;
  cube.transform.scale = Vec3{0.8f, 0.8f, 0.8f};

  Camera camera;
  camera.position = Vec3{0, 0, 6};
  camera.target = Vec3{0, 0, 0};

  Framebuffer fb;
  fb.resize(160, 90);
  const RenderStats stats = renderScene(scene, camera, fb);
  CHECK(stats.triangles > 0);
  CHECK(stats.pixelsShaded > 100);

  const Vec3 center = fb.pixel(80, 45);
  CHECK(center.x > 0.05f || center.y > 0.05f || center.z > 0.05f);
  const float centerDepth = fb.depth[static_cast<size_t>(45) * fb.width + 80];
  CHECK(std::isfinite(centerDepth));
  const float cornerDepth = fb.depth[2];
  CHECK(std::isinf(cornerDepth));

  // Depth ordering: a near green cube must occlude a far red one.
  Scene layered;
  const int cubeMesh = layered.addMesh(makeCube(2.0f));
  const int green = layered.addMaterial(Material{"Near", Vec3{0.05f, 1.0f, 0.05f}, 0.0f, 0.9f, Vec3{0.1f, 3.0f, 0.1f}, 1.0f});
  const int red = layered.addMaterial(Material{"Far", Vec3{1.0f, 0.05f, 0.05f}, 0.0f, 0.9f, Vec3{3.0f, 0.1f, 0.1f}, 1.0f});
  Node& nearCube = layered.addRoot("Near");
  nearCube.mesh = cubeMesh;
  nearCube.material = green;
  nearCube.transform.position = Vec3{0, 0, 0};
  Node& farCube = layered.addRoot("Far");
  farCube.mesh = cubeMesh;
  farCube.material = red;
  farCube.transform.position = Vec3{0, 0, -3};

  Framebuffer layeredFb;
  layeredFb.resize(120, 68);
  renderScene(layered, camera, layeredFb);
  const Vec3 layeredCenter = layeredFb.pixel(60, 34);
  CHECK(layeredCenter.y > layeredCenter.x);
}

void testShadowsAndPost() {
  std::printf("shadows + post\n");
  Scene scene;
  const int plane = scene.addMesh(makePlane(20, 20, 1));
  const int cube = scene.addMesh(makeCube(1.0f));
  const int deck = scene.addMaterial(Material{"Deck", Vec3{0.5f, 0.5f, 0.5f}, 0.0f, 0.9f});
  const int solid = scene.addMaterial(Material{"Solid", Vec3{0.9f, 0.9f, 0.9f}, 0.0f, 0.5f});
  Node& ground = scene.addRoot("Ground");
  ground.mesh = plane;
  ground.material = deck;
  Node& block = scene.addRoot("Block");
  block.mesh = cube;
  block.material = solid;
  block.transform.position = Vec3{0, 1.2f, 0};
  scene.sun.direction = normalize(Vec3{-0.45f, -0.8f, -0.4f});
  scene.sun.intensity = 3.0f;

  Camera camera;
  camera.position = Vec3{5.5f, 4.5f, 6.5f};
  camera.target = Vec3{0, 0.5f, 0};

  Framebuffer withShadows;
  withShadows.resize(200, 120);
  RenderOptions options;
  options.shadows = true;
  renderScene(scene, camera, withShadows, options);

  Framebuffer withoutShadows;
  withoutShadows.resize(200, 120);
  options.shadows = false;
  renderScene(scene, camera, withoutShadows, options);

  int darker = 0;
  for (size_t i = 0; i < withShadows.color.size(); i++) {
    if (withShadows.color[i] + 1e-4f < withoutShadows.color[i]) darker++;
  }
  CHECK(darker > 200);

  const std::vector<uint8_t> ldr = resolveToLdr(withShadows, scene.post);
  CHECK(ldr.size() == static_cast<size_t>(200) * 120 * 3);
  bool varied = false;
  for (size_t i = 3; i < ldr.size(); i++) {
    if (ldr[i] != ldr[0]) {
      varied = true;
      break;
    }
  }
  CHECK(varied);
  for (uint8_t value : ldr) CHECK(value <= 255);
}

void testSceneBounds() {
  std::printf("scene graph\n");
  Scene scene;
  const int mesh = scene.addMesh(makeCube(2.0f));
  scene.addMaterial(Material{});
  Node& parent = scene.addRoot("Parent");
  parent.transform.position = Vec3{10, 0, 0};
  Node child;
  child.name = "Child";
  child.mesh = mesh;
  child.material = 0;
  child.transform.position = Vec3{0, 0, 4};
  parent.children.push_back(child);

  const AABB bounds = scene.bounds();
  CHECK_NEAR(bounds.min.x, 9.0f, 1e-4);
  CHECK_NEAR(bounds.max.x, 11.0f, 1e-4);
  CHECK_NEAR(bounds.min.z, 3.0f, 1e-4);
  CHECK_NEAR(bounds.max.z, 5.0f, 1e-4);
}

}  // namespace

int main() {
  std::printf("AstraForge native tests\n");
  testMath();
  testPrimitives();
  testObj();
  testPng();
  testRasterizer();
  testShadowsAndPost();
  testSceneBounds();

  std::printf("\n%d checks, %d failure(s)\n", g_checks, g_failures);
  return g_failures == 0 ? 0 : 1;
}
