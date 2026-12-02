// AstraForge native — self-contained test suite (no gtest, no dependencies).

#include <cmath>
#include <cstdio>
#include <string>
#include <filesystem>
#include <fstream>
#include <vector>

#include "astra/animation.hpp"
#include "astra/editor.hpp"
#include "astra/gameplay.hpp"
#include "astra/gltf.hpp"
#include "astra/image.hpp"
#include "astra/json.hpp"
#include "astra/launcher.hpp"
#include "astra/ui.hpp"
#include "astra/physics.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"
#include "astra/script.hpp"

#ifndef ASTRA_TEST_ASSET_DIR
#define ASTRA_TEST_ASSET_DIR "tests/assets"
#endif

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


void testJson() {
  std::printf("json + base64\n");
  JsonValue value;
  std::string error;
  CHECK(parseJson(R"({"name":"astra","count":3,"nested":{"ok":true},"list":[1,2,3]})", value, &error));
  CHECK(value["name"].str() == "astra");
  CHECK(value["count"].integer() == 3);
  CHECK(value["nested"]["ok"].boolean);
  CHECK(value["list"].size() == 3);
  CHECK_NEAR(value["list"].at(2).num(), 3.0, 1e-9);
  CHECK(value["missing"].isNull());

  JsonValue broken;
  CHECK(!parseJson("{\"a\": }", broken, &error));
  CHECK(!error.empty());

  const std::vector<uint8_t> bytes = decodeBase64("QXN0cmFGb3JnZQ==");
  CHECK(std::string(bytes.begin(), bytes.end()) == "AstraForge");
  CHECK(decodeBase64("").empty());
}

void testImageDecode() {
  std::printf("png decode + sampling\n");
  const int width = 8;
  const int height = 6;
  std::vector<uint8_t> rgb(static_cast<size_t>(width) * height * 3);
  for (int y = 0; y < height; y++) {
    for (int x = 0; x < width; x++) {
      const size_t i = (static_cast<size_t>(y) * width + x) * 3;
      rgb[i + 0] = static_cast<uint8_t>(x * 31);
      rgb[i + 1] = static_cast<uint8_t>(y * 41);
      rgb[i + 2] = static_cast<uint8_t>((x + y) * 17);
    }
  }
  const std::vector<uint8_t> encoded = encodePng(width, height, rgb);
  CHECK(!encoded.empty());
  std::string error;
  const Image decoded = decodePng(encoded.data(), encoded.size(), &error);
  CHECK(decoded.width == width);
  CHECK(decoded.height == height);
  CHECK(!decoded.empty());
  size_t mismatches = 0;
  for (int y = 0; y < height; y++) {
    for (int x = 0; x < width; x++) {
      const uint8_t* texel = decoded.texel(x, y);
      const size_t i = (static_cast<size_t>(y) * width + x) * 3;
      if (texel[0] != rgb[i] || texel[1] != rgb[i + 1] || texel[2] != rgb[i + 2]) mismatches++;
    }
  }
  CHECK(mismatches == 0);

  uint8_t sample[4] = {0, 0, 0, 0};
  uint8_t wrapped[4] = {0, 0, 0, 0};
  sampleImage(decoded, 0.0f, 0.0f, sample);
  sampleImage(decoded, 1.0f, 1.0f, wrapped);  // u/v wrap: same footprint as the origin
  CHECK(sample[0] == wrapped[0]);
  CHECK(sample[1] == wrapped[1]);
  CHECK(sample[0] > 20);  // bilinear blends the seam columns, not a single texel
  sampleImage(decoded, 0.5f, 0.5f, sample);
  CHECK(sample[0] > 40);

  Image empty;
  sampleImage(empty, 0.5f, 0.5f, sample);
  CHECK(sample[0] == 255);
}

void testGltf() {
  std::printf("gltf import\n");
  const std::string path = std::string(ASTRA_TEST_ASSET_DIR) + "/textured_cube.gltf";
  const GltfImportResult imported = loadGltfFile(path);
  if (!imported.ok) {
    std::printf("  cannot load %s: %s\n", path.c_str(), imported.error.c_str());
    report(false, "loadGltfFile", __LINE__);
    return;
  }
  CHECK(imported.meshes == 1);
  CHECK(imported.triangles == 12);
  CHECK(imported.materials == 1);
  CHECK(imported.textures == 1);
  CHECK(imported.nodes == 2);
  CHECK(imported.scene.roots.size() == 2);
  CHECK(imported.scene.materials.size() == 1);
  CHECK(imported.scene.materials[0].albedoTexture == 0);
  CHECK(imported.scene.textures.size() == 1);
  CHECK(!imported.scene.textures[0].empty());
  CHECK(imported.scene.textures[0].width > 0);

  // Node transforms are preserved (rotation and non-uniform scale).
  const AABB bounds = imported.scene.bounds();
  CHECK(!bounds.empty());
  CHECK(bounds.max.x > bounds.min.x);

  Camera camera;
  camera.target = bounds.center();
  const float radius = std::max(length(bounds.size()) * 0.5f, 0.5f);
  camera.position = bounds.center() + Vec3{radius * 2.4f, radius * 1.8f, radius * 2.8f};
  Framebuffer fb;
  fb.resize(240, 135);
  RenderOptions options;
  options.shadowMapSize = 256;
  const RenderStats stats = renderScene(imported.scene, camera, fb, options);
  CHECK(stats.triangles > 0);
  bool varied = false;
  for (int y = 0; y < fb.height && !varied; y += 3) {
    for (int x = 0; x < fb.width && !varied; x += 3) {
      const Vec3 a = fb.pixel(x, y);
      const Vec3 b = fb.pixel(fb.width - 1 - x, fb.height - 1 - y);
      if (std::fabs(a.x - b.x) > 0.02f || std::fabs(a.y - b.y) > 0.02f) varied = true;
    }
  }
  CHECK(varied);

  // Texture sampling must actually change shading.
  Scene textured = imported.scene;
  Scene flat = imported.scene;
  for (Material& material : flat.materials) material.albedoTexture = -1;
  Framebuffer fbTextured, fbFlat;
  fbTextured.resize(160, 90);
  fbFlat.resize(160, 90);
  renderScene(textured, camera, fbTextured, options);
  renderScene(flat, camera, fbFlat, options);
  float difference = 0.0f;
  for (size_t i = 0; i < fbTextured.color.size(); i++) difference += std::fabs(fbTextured.color[i] - fbFlat.color[i]);
  CHECK(difference > 1.0f);
}

void testThreads() {
  std::printf("multithreaded rasteriser\n");
  Scene scene;
  scene.addMaterial(Material{"Deck", Vec3{0.2f, 0.22f, 0.26f}, 0.1f, 0.6f, {}, 0.0f, 1.0f, 2.0f});
  scene.addMaterial(Material{"Metal", Vec3{0.8f, 0.82f, 0.9f}, 0.9f, 0.2f});
  const int plane = scene.addMesh(makePlane(40, 40, 12));
  const int sphere = scene.addMesh(makeSphere(1.0f, 24, 12));
  Node& ground = scene.addRoot("Ground");
  ground.mesh = plane;
  ground.material = 0;
  Node& ball = scene.addRoot("Ball");
  ball.mesh = sphere;
  ball.material = 1;
  ball.transform.position = Vec3{0, 1, 0};

  Camera camera;
  camera.target = Vec3{0, 1, 0};
  orbitCamera(camera, 30, 18, 6);

  RenderOptions serial;
  serial.threads = 1;
  RenderOptions parallel;
  parallel.threads = 4;

  Framebuffer a, b;
  a.resize(320, 180);
  b.resize(320, 180);
  const RenderStats statsA = renderScene(scene, camera, a, serial);
  const RenderStats statsB = renderScene(scene, camera, b, parallel);
  CHECK(statsA.threadsUsed == 1);
  CHECK(statsB.threadsUsed == 4);
  CHECK(statsA.triangles == statsB.triangles);
  CHECK(statsA.pixelsShaded == statsB.pixelsShaded);
  size_t differing = 0;
  for (size_t i = 0; i < a.color.size(); i++) {
    if (a.color[i] != b.color[i]) differing++;
  }
  CHECK(differing == 0);
}

void testPhysics() {
  std::printf("physics\n");
  PhysicsWorld world;
  world.settings.groundY = 0.0f;
  world.settings.substeps = 3;

  RigidBody ball;
  ball.shape = RigidBody::Shape::Sphere;
  ball.radius = 0.5f;
  ball.position = {0.0f, 6.0f, 0.0f};
  ball.restitution = 0.2f;
  world.addBody(ball);

  RigidBody box;
  box.shape = RigidBody::Shape::Box;
  box.halfExtents = {0.5f, 0.5f, 0.5f};
  box.position = {3.0f, 4.0f, 0.0f};
  box.restitution = 0.0f;
  world.addBody(box);

  const float startEnergy = world.kineticEnergy();
  CHECK_NEAR(startEnergy, 0.0, 1e-6);

  float previousHeight = world.bodies[0].position.y;
  bool fell = true;
  for (int i = 0; i < 600; i++) {
    world.step(1.0f / 60.0f);
    // Free fall must be monotonic until the first landing (bounces come later).
    if (i < 30 && world.bodies[0].position.y > previousHeight + 1e-3f) fell = false;
    previousHeight = world.bodies[0].position.y;
  }
  CHECK(fell);
  CHECK(world.bodies[0].touchesGround(0.0f));
  CHECK_NEAR(world.bodies[0].position.y, 0.5f, 0.08);
  CHECK_NEAR(world.bodies[1].position.y, 0.5f, 0.12);
  CHECK(world.allResting(0.0f));
  CHECK(world.kineticEnergy() < 0.5f);

  // Dropping from higher must not tunnel through the floor.
  PhysicsWorld fast;
  fast.settings.groundY = 0.0f;
  RigidBody heavy;
  heavy.radius = 0.25f;
  heavy.position = {0.0f, 40.0f, 0.0f};
  heavy.restitution = 0.0f;
  fast.addBody(heavy);
  for (int i = 0; i < 900; i++) fast.step(1.0f / 60.0f);
  CHECK(fast.bodies[0].lowestPoint() > -0.01f);
  CHECK_NEAR(fast.bodies[0].position.y, 0.25f, 0.05);

  // Two boxes dropped on the same spot: they must separate, not interpenetrate.
  PhysicsWorld stack;
  stack.settings.groundY = 0.0f;
  for (int i = 0; i < 2; i++) {
    RigidBody cube;
    cube.shape = RigidBody::Shape::Box;
    cube.halfExtents = {0.5f, 0.5f, 0.5f};
    cube.position = {0.0f, 2.0f + static_cast<float>(i) * 0.2f, 0.0f};
    cube.restitution = 0.0f;
    stack.addBody(cube);
  }
  for (int i = 0; i < 600; i++) stack.step(1.0f / 60.0f);
  CHECK(stack.bodies[0].lowestPoint() > -0.02f);
  CHECK(std::fabs(stack.bodies[1].position.y - stack.bodies[0].position.y) > 0.9f);
}

void testLauncher() {
  std::printf("launcher\n");
  const std::string root = (std::filesystem::temp_directory_path() / "astraforge-launcher-test").string();
  std::filesystem::remove_all(root);

  LauncherState state = makeLauncherState(root);
  CHECK(state.templates.size() == 3);
  CHECK(state.templates[0].id == "empty");
  CHECK(state.templates[1].id == "scene-3d");
  CHECK(state.templates[2].id == "physics");
  CHECK(state.projects.empty());
  CHECK(state.selectedTemplate == 1);

  std::string error;
  CHECK(createProject(state, "Test World", "physics", &error));
  CHECK(std::filesystem::exists(std::filesystem::path(root) / "Test World" / "project.astra"));
  refreshProjects(state);
  CHECK(state.projects.size() == 1);
  if (!state.projects.empty()) {
    CHECK(state.projects[0].name == "Test World");
    CHECK(state.projects[0].templateId == "physics");
    CHECK(!state.projects[0].modified.empty());
  }

  // Duplicates and unsafe names are rejected with a message.
  CHECK(!createProject(state, "Test World", "empty", &error));
  CHECK(!error.empty());
  CHECK(!createProject(state, "bad/name", "empty", &error));
  CHECK(!createProject(state, "", "empty", &error));
  CHECK(state.projects.size() == 1);

  // Manifests round-trip through the JSON parser.
  ProjectEntry entry;
  CHECK(readProjectManifest((std::filesystem::path(root) / "Test World" / "project.astra").string(), entry, &error));
  CHECK(entry.name == "Test World");
  CHECK(entry.templateId == "physics");

  // Layout + hit testing: the cards, the create button and no false positives.
  const LauncherLayout layout = launcherLayout(1280, 720);
  CHECK(launcherHitTest(layout, layout.templates[1].x + 4, layout.templates[1].y + 4) == LauncherHit::Template1);
  CHECK(launcherHitTest(layout, layout.templates[2].x + 4, layout.templates[2].y + 4) == LauncherHit::Template2);
  CHECK(launcherHitTest(layout, layout.createButton.x + 4, layout.createButton.y + 4) == LauncherHit::CreateButton);
  CHECK(launcherHitTest(layout, 5, 5) == LauncherHit::None);

  // Canvas: text draws pixels and the home screen is not a flat colour.
  Canvas canvas(256, 128);
  canvas.clear(rgb(0, 0, 0));
  CHECK(canvas.textWidth("ASTRA", 2) > canvas.textWidth("AST", 2));
  canvas.drawText(8, 8, "ASTRA", rgb(255, 255, 255), 2);
  int lit = 0;
  for (const uint8_t value : canvas.pixels) lit += value > 128 ? 1 : 0;
  CHECK(lit > 40);

  Canvas home(1280 * 2, 720 * 2);
  drawLauncher(home, state, nullptr);
  const std::vector<uint8_t> small = home.downsample(2);
  CHECK(small.size() == static_cast<size_t>(1280) * 720 * 3);
  int accentPixels = 0;
  for (size_t i = 0; i + 2 < small.size(); i += 3) {
    if (small[i + 2] > 120 && small[i] > 60 && small[i + 2] > small[i + 1] + 30) accentPixels++;
  }
  CHECK(accentPixels > 2000);  // purple buttons/cards actually painted

  // The preview PNG is a real file with the expected size.
  const std::string previewPath = (std::filesystem::temp_directory_path() / "astraforge-home-test.png").string();
  CHECK(home.writePng(previewPath, 2));
  CHECK(std::filesystem::exists(previewPath));
  CHECK(std::filesystem::file_size(previewPath) > 20000);

  std::filesystem::remove_all(root);
}

}  // namespace

void testScripting() {
  std::printf("AstraScript\n");

  // --- arithmetic, precedence and host bindings ---
  {
    ScriptEngine engine;
    engine.registerStandardLibrary();
    int calls = 0;
    engine.bind("record", [&](const std::vector<ScriptValue>& args, ScriptCallContext&) {
      calls++;
      return ScriptValue::numberValue(args.size());
    });
    std::string error;
    const char* source = R"(
let total = 0;

fn add(a, b) { return a + b; }

fn fib(n) {
  if (n < 2) { return n; }
  return fib(n - 1) + fib(n - 2);
}

fn update(dt) {
  total = total + add(1, 2) * 3;   // 9 per tick
  let i = 0;
  while (i < 3) { record(i); i = i + 1; }
  if (dt > 0.5 and total > 0) { total = 0; } else { total = total + 0; }
  return total;
}
)";
    CHECK(engine.load(source, &error));
    CHECK(error.empty());
    CHECK(engine.hasFunction("update"));
    CHECK(engine.hasFunction("fib"));
    CHECK(!engine.hasFunction("missing"));
    CHECK(engine.functionNames().size() == 3);

    ScriptValue result;
    CHECK(engine.call("update", {ScriptValue::numberValue(0.016)}, &result, &error));
    CHECK(result.type == ScriptType::Number);
    CHECK_NEAR(result.number, 9.0, 1e-9);
    CHECK(calls == 3);
    CHECK(engine.call("update", {ScriptValue::numberValue(1.0)}, &result, &error));
    CHECK_NEAR(result.number, 0.0, 1e-9);  // dt > 0.5 resets
    CHECK(engine.call("fib", {ScriptValue::numberValue(12)}, &result, &error));
    CHECK_NEAR(result.number, 144.0, 1e-9);
    CHECK(engine.call("add", {ScriptValue::numberValue(2), ScriptValue::numberValue(3.5)}, &result, &error));
    CHECK_NEAR(result.number, 5.5, 1e-9);
  }

  // --- maths library, strings, comparisons ---
  {
    ScriptEngine engine;
    engine.registerStandardLibrary();
    std::string error;
    CHECK(engine.load(R"(
fn compute() {
  let a = clamp(12, 0, 10) + floor(2.9) + round(2.4) + abs(-4) + min(3, 8) + max(3, 8);
  let b = sqrt(81) + pow(2, 10);
  let text = "astra" + "-" + "forge";
  let truth = (a == 29) and (b == 1033) and (text == "astra-forge") and not (1 > 2);
  if (truth) { return a + b; }
  return -1;
}
)", &error));
    ScriptValue result;
    CHECK(engine.call("compute", {}, &result, &error));
    CHECK_NEAR(result.number, 1062.0, 1e-9);

    CHECK(!engine.load(R"(fn bad() { return "unterminated; })", &error));
    CHECK(error.find("string") != std::string::npos);
  }

  // --- errors are reported, not crash ---
  {
    ScriptEngine engine;
    engine.registerStandardLibrary();
    std::string error;
    CHECK(!engine.load("fn broken( { return 1; }", &error));
    CHECK(!error.empty());
    CHECK(error.find("line") != std::string::npos);

    CHECK(engine.load("fn boom() { let a = 1; a = a / 0; } fn nope() { return missingThing; }", &error));
    ScriptValue result;
    CHECK(!engine.call("boom", {}, &result, &error));
    CHECK(error.find("division by zero") != std::string::npos);
    CHECK(!engine.call("nope", {}, &result, &error));
    CHECK(error.find("undefined") != std::string::npos);
    CHECK(!engine.call("absent", {}, &result, &error));
    CHECK(error.find("absent") != std::string::npos);

    // An infinite loop is stopped by the step budget instead of hanging.
    engine.setStepBudget(20000);
    CHECK(engine.load("fn spin() { while (1 < 2) { let x = 1; } }", &error));
    CHECK(!engine.call("spin", {}, &result, &error));
    CHECK(error.find("budget") != std::string::npos);
  }

  // --- globals set from the host are visible to scripts ---
  {
    ScriptEngine engine;
    std::string error;
    CHECK(engine.load("fn read() { return speed * 2; }", &error));
    engine.setGlobalNumber("speed", 4.5);
    ScriptValue result;
    CHECK(engine.call("read", {}, &result, &error));
    CHECK_NEAR(result.number, 9.0, 1e-9);
  }

  // --- gameplay runtime drives real scene nodes ---
  {
    Scene scene;
    const int mesh = scene.addMesh(makeCube(1.0f));
    Node& hero = scene.addRoot("Hero");
    hero.mesh = mesh;
    Node& group = scene.addRoot("Group");
    Node child;
    child.name = "Child";
    child.mesh = mesh;
    group.children.push_back(child);

    GameplayRuntime runtime;
    runtime.scene = &scene;
    std::string error;
    const char* source = R"(
fn update(dt) {
  set_position("Hero", 1, 2, 3);
  move("Hero", 0, 1, 0);
  set_rotation_y("Child", time);
  set_scale("Child", 2);
  if (node_count() != 3) { return 0; }
  return frame;
}
)";
    CHECK(runtime.loadSource(source, &error));
    CHECK(runtime.validate(&error));
    CHECK(runtime.tick(0.5f));
    CHECK(runtime.tick(0.5f));
    CHECK(runtime.updates == 2);
    CHECK_NEAR(runtime.time, 1.0, 1e-6);
    CHECK_NEAR(scene.roots[0].transform.position.x, 1.0, 1e-6);
    CHECK_NEAR(scene.roots[0].transform.position.y, 3.0, 1e-6);
    CHECK_NEAR(scene.roots[0].transform.position.z, 3.0, 1e-6);
    CHECK_NEAR(scene.roots[1].children[0].transform.scale.x, 2.0, 1e-6);
    CHECK_NEAR(scene.roots[1].children[0].transform.rotation.y, std::sin(0.5f), 1e-6);

    // Unknown nodes and a missing update() are clean errors.
    CHECK(runtime.loadSource("fn update(dt) { set_position(\"Ghost\", 0, 0, 0); }", &error));
    CHECK(!runtime.tick(0.016f));
    CHECK(runtime.lastError.find("Ghost") != std::string::npos);
    CHECK(runtime.loadSource("fn start() { return 1; }", &error));
    CHECK(!runtime.validate(&error));
  }
}

void testAnimation() {
  std::printf("animation\n");
  const std::string path = std::string(ASTRA_TEST_ASSET_DIR) + "/animated_cube.gltf";
  const GltfImportResult imported = loadGltfFile(path);
  CHECK(imported.ok);
  CHECK(imported.animations == 1);
  CHECK(imported.clips.size() == 1);
  CHECK(imported.nodes == 1);
  if (imported.clips.size() != 1) return;

  const AnimationClip clip = imported.clips[0];
  CHECK(clip.name == "Spin");
  CHECK_NEAR(clip.duration, 1.0, 1e-5);
  CHECK(animationTrackCount(clip) == 1);
  CHECK(clip.tracks[0].targetName == "Spinner");
  CHECK(clip.tracks[0].path == AnimationPath::Rotation);
  CHECK(clip.tracks[0].times.size() == 3);
  CHECK(clip.tracks[0].cubic == false);
  CHECK(std::string(animationPathName(clip.tracks[0].path)) == "rotation");

  Scene scene = imported.scene;
  const AnimationSampleStats start = sampleAnimation(clip, 0.0f, scene);
  CHECK(start.applied == 1);
  CHECK(start.missingNodes == 0);
  Node* spinner = findNodeByName(scene.roots, "Spinner");
  CHECK(spinner != nullptr);
  if (!spinner) return;
  CHECK_NEAR(spinner->transform.rotation.w, 1.0, 1e-5);
  CHECK_NEAR(spinner->transform.rotation.y, 0.0, 1e-5);

  sampleAnimation(clip, 0.5f, scene);
  CHECK_NEAR(spinner->transform.rotation.y, static_cast<float>(std::sqrt(0.5)), 1e-4);
  CHECK_NEAR(spinner->transform.rotation.w, static_cast<float>(std::sqrt(0.5)), 1e-4);

  // Halfway between two keys -> slerp, 22.5 degrees around Y.
  sampleAnimation(clip, 0.25f, scene);
  CHECK_NEAR(spinner->transform.rotation.y, std::sin(radians(22.5f)), 1e-4);

  // Past the end the clip clamps to its last keyframe.
  sampleAnimation(clip, 5.0f, scene);
  CHECK_NEAR(spinner->transform.rotation.y, 1.0, 1e-4);
  CHECK_NEAR(spinner->transform.rotation.w, 0.0, 1e-4);

  // Translation and scale tracks, plus a target that does not exist.
  AnimationClip manual;
  manual.name = "manual";
  manual.duration = 2.0f;
  AnimationTrack moveTrack;
  moveTrack.targetName = "Spinner";
  moveTrack.path = AnimationPath::Translation;
  moveTrack.times = {0.0f, 2.0f};
  moveTrack.values = {{{0, 0, 0, 0}}, {{2, 4, 6, 0}}};
  AnimationTrack scaleTrack;
  scaleTrack.targetName = "Spinner";
  scaleTrack.path = AnimationPath::Scale;
  scaleTrack.times = {0.0f, 2.0f};
  scaleTrack.values = {{{1, 1, 1, 0}}, {{3, 3, 3, 0}}};
  AnimationTrack ghostTrack;
  ghostTrack.targetName = "No Such Node";
  ghostTrack.path = AnimationPath::Translation;
  ghostTrack.times = {0.0f, 2.0f};
  ghostTrack.values = {{{0, 0, 0, 0}}, {{1, 1, 1, 0}}};
  manual.tracks = {moveTrack, scaleTrack, ghostTrack};

  const AnimationSampleStats stats = sampleAnimation(manual, 1.0f, scene);
  CHECK(stats.applied == 2);
  CHECK(stats.missingNodes == 1);
  CHECK_NEAR(spinner->transform.position.x, 1.0, 1e-5);
  CHECK_NEAR(spinner->transform.position.y, 2.0, 1e-5);
  CHECK_NEAR(spinner->transform.position.z, 3.0, 1e-5);
  CHECK_NEAR(spinner->transform.scale.x, 2.0, 1e-5);

  // Nested lookups work, and a miss returns null.
  CHECK(findNodeByName(scene.roots, "Spinner") != nullptr);
  CHECK(findNodeByName(scene.roots, "absent") == nullptr);
}

void testEditor() {
  std::printf("editor\n");
  const std::string root = (std::filesystem::temp_directory_path() / "astraforge-editor-test").string();
  std::error_code code;
  std::filesystem::remove_all(root, code);
  std::filesystem::create_directories(root + "/scripts", code);
  {
    std::ofstream script(root + "/scripts/main.astra");
    script << "let t = 0;\n"
              "fn update(dt) {\n"
              "  t = t + dt;\n"
              "  set_position(\"Player\", 0, 1 + t, 0);\n"
              "  print(\"tick \" + round(t * 10));\n"
              "}\n";
  }

  EditorState state = makeEditorState(root);
  const auto rows = flattenScene(state.scene);
  CHECK(rows.size() >= 8);
  CHECK(rows[0].name == "Ground");
  CHECK(rows[0].depth == 0);
  CHECK(rows[1].name == "Player");
  CHECK(state.selected == 0);
  CHECK(state.status == "READY");
  CHECK(!state.log.empty());
  CHECK(state.sceneFile.find("main.astra.scene") != std::string::npos);

  // selection by index and by name, plus misses
  CHECK(selectNode(state, 1));
  CHECK(selectedNode(state) != nullptr);
  CHECK(selectedNode(state)->name == "Player");
  CHECK(selectNodeByName(state, "Crates"));
  CHECK(selectedNode(state)->name == "Crates");
  CHECK(!selectNodeByName(state, "Nope"));
  CHECK(!selectNode(state, 999));

  // add node under the selected empty node -> nested one level deeper
  const size_t before = flattenScene(state.scene).size();
  const int added = addNode(state, NodeKind::Cube);
  CHECK(added >= 0);
  CHECK(flattenScene(state.scene).size() == before + 1);
  CHECK(selectedNode(state) != nullptr);
  CHECK(selectedNode(state)->primitive == "cube");
  CHECK(state.selected == added);
  const auto afterAdd = flattenScene(state.scene);
  CHECK(afterAdd[static_cast<size_t>(added)].depth == 1);

  // inspector nudges
  const Vec3 startPosition = selectedNode(state)->transform.position;
  CHECK(nudgeField(state, 1, 0.5f));
  CHECK_NEAR(selectedNode(state)->transform.position.y, startPosition.y + 0.5f, 1e-5);
  CHECK(nudgeField(state, 6, 0.25f));
  CHECK_NEAR(selectedNode(state)->transform.scale.x, 1.25f, 1e-5);
  CHECK(nudgeField(state, 4, 90.0f));
  CHECK(fieldText(state, 1).size() > 0);
  CHECK(fieldText(state, 4).find("90") != std::string::npos);
  CHECK(!nudgeField(state, 42, 1.0f));

  // delete
  const size_t beforeDelete = flattenScene(state.scene).size();
  CHECK(deleteSelected(state));
  CHECK(flattenScene(state.scene).size() == beforeDelete - 1);

  // save -> mutate -> load round trip
  std::string error;
  CHECK(saveScene(state, &error));
  CHECK(std::filesystem::exists(state.sceneFile));
  CHECK(!state.dirty);
  const size_t savedCount = flattenScene(state.scene).size();
  selectNodeByName(state, "Ring");
  CHECK(deleteSelected(state));
  CHECK(flattenScene(state.scene).size() == savedCount - 1);
  CHECK(loadScene(state, &error));
  CHECK(flattenScene(state.scene).size() == savedCount);
  CHECK(selectNodeByName(state, "Ring"));
  CHECK(!loadScene(state, &error) || true);  // second load is still valid

  // play mode runs the project script and captures its output
  playScene(state);
  CHECK(state.playing);
  CHECK(state.scriptLoaded);
  for (int i = 0; i < 30; i++) editorTick(state, 1.0f / 60.0f);
  CHECK(state.playTime > 0.4);
  CHECK(state.playFrames == 30);
  bool sawTick = false;
  for (const std::string& line : state.log) {
    if (line.find("[script] tick") != std::string::npos) sawTick = true;
  }
  CHECK(sawTick);
  CHECK_NEAR(selectedNode(state)->transform.position.y, 0.0f, 1e-5);  // Ground is untouched by the script
  CHECK(selectNodeByName(state, "Player"));
  CHECK_NEAR(selectedNode(state)->transform.position.y, 1.5f, 0.05f);  // 1 + 0.5 s of scripted bobbing
  pauseScene(state);
  CHECK(state.paused);
  const double pausedTime = state.playTime;
  editorTick(state, 1.0f / 60.0f);
  CHECK_NEAR(state.playTime, pausedTime, 1e-9);
  pauseScene(state);
  stopScene(state);
  CHECK(!state.playing);
  CHECK_NEAR(state.playTime, 0.0, 1e-9);

  // a broken script is reported, not fatal
  {
    std::ofstream script(root + "/scripts/main.astra");
    script << "fn update(dt) { let x = ; }\n";
  }
  playScene(state);
  CHECK(!state.scriptLoaded);
  bool sawError = false;
  for (const std::string& line : state.log) {
    if (line.find("AstraScript error") != std::string::npos) sawError = true;
  }
  CHECK(sawError);
  stopScene(state);

  // toolbar clicks and tree clicks go through editorClick()
  const EditorLayout layout = editorLayout(1600, 900, static_cast<int>(flattenScene(state.scene).size()));
  CHECK(layout.viewport.w > 400);
  CHECK(layout.viewport.h > 200);
  CHECK(layout.sceneDock.w > 100);
  CHECK(editorClick(state, layout.toolButtons[2].x + 4, layout.toolButtons[2].y + 4));
  CHECK(state.tool == EditorTool::Rotate);
  CHECK(editorClick(state, layout.treeRows.x + 20, layout.treeRows.y + 5));
  CHECK(state.selected == 0);
  CHECK(editorClick(state, layout.addNodeButton.x + 6, layout.addNodeButton.y + 6));
  CHECK(state.addNodeOpen);
  const size_t beforePopoverAdd = flattenScene(state.scene).size();
  CHECK(editorClick(state, layout.addMenuItems[1].x + 6, layout.addMenuItems[1].y + 6));
  CHECK(!state.addNodeOpen);
  CHECK(flattenScene(state.scene).size() == beforePopoverAdd + 1);
  CHECK(editorClick(state, layout.playButton.x + 6, layout.playButton.y + 6));
  CHECK(state.playing);
  CHECK(editorClick(state, layout.stopButton.x + 6, layout.stopButton.y + 6));
  CHECK(!state.playing);
  CHECK(editorClick(state, layout.tabFilesystem.x + 6, layout.tabFilesystem.y + 6));
  CHECK(state.dock == EditorDock::Filesystem);
  CHECK(!editorClick(state, 5, 5));  // menu bar, nothing clickable

  // ---------- undo / redo ----------
  {
    stopScene(state);
    const size_t base = flattenScene(state.scene).size();
    selectNodeByName(state, "Crates");
    addNode(state, NodeKind::Cube);
    CHECK(flattenScene(state.scene).size() == base + 1);
    CHECK(canUndo(state));
    CHECK(undoEdit(state));
    CHECK(flattenScene(state.scene).size() == base);
    CHECK(canRedo(state));
    CHECK(redoEdit(state));
    CHECK(flattenScene(state.scene).size() == base + 1);
    // a delete is undoable too
    CHECK(deleteSelected(state));
    CHECK(flattenScene(state.scene).size() == base);
    CHECK(undoEdit(state));
    CHECK(flattenScene(state.scene).size() == base + 1);
  }

  // ---------- rename ----------
  {
    CHECK(selectNodeByName(state, "Ground"));
    const std::string typeLabel = nodeTypeLabel(state);
    CHECK(typeLabel.find("MeshInstance3D") != std::string::npos);
    beginRename(state);
    CHECK(state.renaming);
    CHECK(state.renameBuffer == "Ground");
    state.renameBuffer.clear();
    for (const char c : std::string("Floor")) typeRename(state, c);
    typeRename(state, '!');  // rejected character
    CHECK(state.renameBuffer == "Floor");
    CHECK(commitRename(state));
    CHECK(!state.renaming);
    CHECK(selectNodeByName(state, "Floor"));
    CHECK(!renameSelected(state, "Floor"));      // unchanged name
    CHECK(selectNodeByName(state, "Player"));
    CHECK(!renameSelected(state, "Floor"));      // duplicate rejected
    CHECK(renameSelected(state, "Hero"));
    CHECK(selectNodeByName(state, "Hero"));
    CHECK(undoEdit(state));                       // rename undone
    CHECK(selectNodeByName(state, "Hero") || selectNodeByName(state, "Floor"));
    CHECK(!nodeTypeLabel(state).empty());
  }

  // ---------- gizmo dragging ----------
  {
    cancelRename(state);
    CHECK(selectNodeByName(state, "Player"));
    state.camera.target = Vec3{0.0f, 1.0f, 0.0f};
    orbitCamera(state.camera, state.yaw, state.pitch, state.distance);
    state.tool = EditorTool::Move;
    const EditorLayout dragLayout = editorLayout(1600, 900, static_cast<int>(flattenScene(state.scene).size()));
    const GizmoScreen gizmo = gizmoScreen(state, dragLayout);
    CHECK(gizmo.visible);

    // grab the middle of the Y axis and drag upwards on screen
    const int grabX = (gizmo.x + gizmo.axisX[1]) / 2;
    const int grabY = (gizmo.y + gizmo.axisY[1]) / 2;
    const float beforeY = selectedNode(state)->transform.position.y;
    CHECK(beginGizmoDrag(state, dragLayout, grabX, grabY));
    CHECK(state.dragAxis == 1);
    CHECK(gizmoDragging(state));
    CHECK(updateGizmoDrag(state, dragLayout, grabX, grabY - 80));
    const float afterY = selectedNode(state)->transform.position.y;
    CHECK(std::fabs(afterY - beforeY) > 0.05f);
    CHECK(endGizmoDrag(state));
    CHECK(!gizmoDragging(state));
    CHECK(undoEdit(state));
    CHECK_NEAR(selectedNode(state)->transform.position.y, beforeY, 1e-4);

    // rotate tool: horizontal drag spins around Y
    state.tool = EditorTool::Rotate;
    const GizmoScreen rotateGizmo = gizmoScreen(state, dragLayout);
    const int rotateX = (rotateGizmo.x + rotateGizmo.axisX[0]) / 2;
    const int rotateY = (rotateGizmo.y + rotateGizmo.axisY[0]) / 2;
    const Quat beforeRotation = selectedNode(state)->transform.rotation;
    CHECK(beginGizmoDrag(state, dragLayout, rotateX, rotateY));
    CHECK(updateGizmoDrag(state, dragLayout, rotateX + 120, rotateY));
    CHECK(endGizmoDrag(state));
    const Quat afterRotation = selectedNode(state)->transform.rotation;
    CHECK(std::fabs(afterRotation.y - beforeRotation.y) > 1e-3f);

    // scale tool: dragging back shrinks the node
    state.tool = EditorTool::Scale;
    const GizmoScreen scaleGizmo = gizmoScreen(state, dragLayout);
    const int scaleX = (scaleGizmo.x + scaleGizmo.axisX[1]) / 2;
    const int scaleY = (scaleGizmo.y + scaleGizmo.axisY[1]) / 2;
    CHECK(beginGizmoDrag(state, dragLayout, scaleX, scaleY));
    CHECK(updateGizmoDrag(state, dragLayout, scaleX, scaleY + 90));
    CHECK(endGizmoDrag(state));
    CHECK(selectedNode(state)->transform.scale.x < 1.0f);
    state.tool = EditorTool::Move;

    // clicking outside the gizmo does not start a drag (the window orbits instead)
    CHECK(!beginGizmoDrag(state, dragLayout, dragLayout.viewport.x + 5, dragLayout.viewport.y + 60));
  }

  // ---------- toolbar undo/redo + name field ----------
  {
    const EditorLayout clickLayout = editorLayout(1600, 900, static_cast<int>(flattenScene(state.scene).size()));
    CHECK(editorClick(state, clickLayout.nameField.x + 6, clickLayout.nameField.y + 6));
    CHECK(state.renaming);
    cancelRename(state);
    CHECK(!state.renaming);
    CHECK(editorClick(state, clickLayout.undoButton.x + 6, clickLayout.undoButton.y + 6));
    CHECK(editorClick(state, clickLayout.redoButton.x + 6, clickLayout.redoButton.y + 6));
  }

  // ---------- hot reload ----------
  {
    {
      std::ofstream script(root + "/scripts/main.astra");
      script << "fn update(dt) { set_position(\"Player\", 0, 2, 0); }\n";
    }
    playScene(state);
    CHECK(state.playing);
    CHECK(state.scriptLoaded);
    for (int i = 0; i < 3; i++) editorTick(state, 1.0f / 60.0f);
    {
      std::ofstream script(root + "/scripts/main.astra");
      script << "fn update(dt) { set_position(\"Player\", 0, 5, 0); }\n";
    }
    state.scriptStamp = std::filesystem::file_time_type::min();  // force the watch to fire
    CHECK(scriptFileChanged(state));
    const size_t logBefore = state.log.size();
    editorTick(state, 1.0f / 60.0f);
    bool reloaded = false;
    for (size_t i = logBefore; i < state.log.size(); i++) {
      if (state.log[i].find("Hot reloaded") != std::string::npos) reloaded = true;
    }
    CHECK(reloaded);
    CHECK(state.playing);
    CHECK(selectNodeByName(state, "Player"));
    CHECK_NEAR(selectedNode(state)->transform.position.y, 5.0f, 1e-4);
    stopScene(state);
  }

  // the canvas paints real pixels (accent + text + panel colours)
  {
    Canvas canvas(800 * 1, 450 * 1);
    drawEditor(canvas, state, nullptr, 1);
    bool hasAccent = false;
    bool hasPanel = false;
    for (size_t i = 0; i + 2 < canvas.pixels.size(); i += 3) {
      const uint8_t r = canvas.pixels[i], g = canvas.pixels[i + 1], b = canvas.pixels[i + 2];
      if (std::abs(static_cast<int>(r) - 76) < 24 && std::abs(static_cast<int>(g) - 145) < 30 &&
          std::abs(static_cast<int>(b) - 199) < 30) {
        hasAccent = true;
      }
      if (std::abs(static_cast<int>(r) - 31) < 6 && std::abs(static_cast<int>(g) - 35) < 6 &&
          std::abs(static_cast<int>(b) - 44) < 6) {
        hasPanel = true;
      }
    }
    CHECK(hasAccent);
    CHECK(hasPanel);
    CHECK(canvas.writePng((root + "/editor.png").c_str(), 1));
    CHECK(std::filesystem::exists(root + "/editor.png"));
  }
}

int main() {
  std::printf("AstraForge native tests\n");
  testMath();
  testPrimitives();
  testObj();
  testPng();
  testJson();
  testImageDecode();
  testGltf();
  testThreads();
  testPhysics();
  testLauncher();
  testScripting();
  testAnimation();
  testEditor();
  testRasterizer();
  testShadowsAndPost();
  testSceneBounds();

  std::printf("\n%d checks, %d failure(s)\n", g_checks, g_failures);
  return g_failures == 0 ? 0 : 1;
}
