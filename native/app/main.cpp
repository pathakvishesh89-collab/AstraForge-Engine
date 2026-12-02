// AstraForge native — command line renderer.
//
//   astraforge --out frame.png --width 1600 --height 900
//   astraforge --obj model.obj --out model.png --yaw 35 --pitch 18
//
// Renders the built-in demo scene (or an imported OBJ) on the CPU and writes a
// PNG. No GPU, driver or window system required.

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <string>

#include "astra/image.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"

using namespace astra;

namespace {

struct Options {
  int width = 1600;
  int height = 900;
  std::string out = "astraforge-frame.png";
  std::string obj;
  std::string scene = "forge";
  float yaw = 38.0f;
  float pitch = 20.0f;
  float distance = 12.5f;
  bool wireframe = false;
  bool shadows = true;
  bool info = false;
  int ssaa = 2;
};

void usage() {
  std::cout << "AstraForge native renderer\n"
            << "  --out <file.png>      output image (default astraforge-frame.png)\n"
            << "  --width <px>          default 1600\n"
            << "  --height <px>         default 900\n"
            << "  --scene <name>        forge | empty (default forge)\n"
            << "  --obj <file.obj>      import an OBJ mesh into the scene\n"
            << "  --yaw <deg>           camera orbit yaw (default 38)\n"
            << "  --pitch <deg>         camera orbit pitch (default 20)\n"
            << "  --distance <units>    camera distance (default 12.5)\n"
            << "  --ssaa <1|2|3>        supersampling factor (default 2)\n"
            << "  --wireframe           draw triangle edges\n"
            << "  --no-shadows          disable the shadow map\n"
            << "  --info                print engine/capability information and exit\n";
}

bool parseArgs(int argc, char** argv, Options& options) {
  for (int i = 1; i < argc; i++) {
    const std::string arg = argv[i];
    auto next = [&](const char* name) -> std::string {
      if (i + 1 >= argc) {
        std::cerr << "missing value for " << name << "\n";
        std::exit(2);
      }
      return argv[++i];
    };
    if (arg == "--out") options.out = next("--out");
    else if (arg == "--width") options.width = std::atoi(next("--width").c_str());
    else if (arg == "--height") options.height = std::atoi(next("--height").c_str());
    else if (arg == "--scene") options.scene = next("--scene");
    else if (arg == "--obj") options.obj = next("--obj");
    else if (arg == "--yaw") options.yaw = static_cast<float>(std::atof(next("--yaw").c_str()));
    else if (arg == "--pitch") options.pitch = static_cast<float>(std::atof(next("--pitch").c_str()));
    else if (arg == "--distance") options.distance = static_cast<float>(std::atof(next("--distance").c_str()));
    else if (arg == "--ssaa") options.ssaa = std::atoi(next("--ssaa").c_str());
    else if (arg == "--wireframe") options.wireframe = true;
    else if (arg == "--no-shadows") options.shadows = false;
    else if (arg == "--info") options.info = true;
    else if (arg == "--help" || arg == "-h") {
      usage();
      std::exit(0);
    } else {
      std::cerr << "unknown argument: " << arg << "\n";
      usage();
      return false;
    }
  }
  return true;
}

// The demo level: a checkerboard deck, a metal sphere, a gold torus, an emissive
// cylinder and a row of instanced cubes — enough to exercise shadows, metals,
// emissive surfaces and the sky/fog stack.
Scene buildForgeScene() {
  Scene scene;
  scene.name = "Astra Forge";

  const int deck = scene.addMaterial(Material{"Deck", Vec3{0.2f, 0.225f, 0.27f}, 0.05f, 0.58f, {}, 0.0f, 1.0f, 0.5f});
  const int steel = scene.addMaterial(Material{"Brushed Steel", Vec3{0.78f, 0.8f, 0.86f}, 0.6f, 0.4f});
  const int gold = scene.addMaterial(Material{"Gold", Vec3{1.0f, 0.79f, 0.36f}, 1.0f, 0.2f});
  const int core = scene.addMaterial(Material{"Energy Core", Vec3{0.08f, 0.09f, 0.11f}, 0.1f, 0.3f,
                                               Vec3{1.0f, 0.42f, 0.08f}, 3.2f});
  const int rubber = scene.addMaterial(Material{"Crate", Vec3{0.44f, 0.38f, 0.32f}, 0.2f, 0.55f});

  const int planeMesh = scene.addMesh(makePlane(400.0f, 400.0f, 80));
  const int sphereMesh = scene.addMesh(makeSphere(1.0f, 64, 32));
  const int torusMesh = scene.addMesh(makeTorus(1.0f, 0.32f, 64, 24));
  const int cylinderMesh = scene.addMesh(makeCylinder(0.55f, 1.9f, 48));
  const int cubeMesh = scene.addMesh(makeCube(1.0f));

  Node& ground = scene.addRoot("Deck");
  ground.mesh = planeMesh;
  ground.material = deck;

  Node& hero = scene.addRoot("Hero Sphere");
  hero.mesh = sphereMesh;
  hero.material = steel;
  hero.transform.position = Vec3{0.0f, 1.05f, 0.0f};
  hero.transform.scale = Vec3{1.05f, 1.05f, 1.05f};

  Node& ring = scene.addRoot("Gold Ring");
  ring.mesh = torusMesh;
  ring.material = gold;
  ring.transform.position = Vec3{-2.9f, 0.75f, 0.6f};
  ring.transform.rotation = Quat::euler(radians(58.0f), radians(18.0f), 0.0f);
  ring.transform.scale = Vec3{0.8f, 0.8f, 0.8f};

  Node& pillar = scene.addRoot("Energy Core");
  pillar.mesh = cylinderMesh;
  pillar.material = core;
  pillar.transform.position = Vec3{2.55f, 0.95f, -1.1f};

  Node& crateParent = scene.addRoot("Crates");
  for (int i = 0; i < 5; i++) {
    Node crate;
    crate.name = "Crate " + std::to_string(i + 1);
    crate.mesh = cubeMesh;
    crate.material = i % 2 == 0 ? rubber : steel;
    const float angle = static_cast<float>(i) * 0.9f;
    crate.transform.position = Vec3{std::cos(angle) * 3.4f, 0.42f, std::sin(angle) * 3.4f - 1.4f};
    crate.transform.rotation = Quat::axisAngle({0, 1, 0}, angle);
    crate.transform.scale = Vec3{0.8f, 0.8f, 0.8f};
    crateParent.children.push_back(crate);
  }

  // Sun sits low and slightly in front of the default camera so it is visible
  // in frame and throws long shadows toward the viewer.
  scene.sun.direction = normalize(Vec3{0.52f, -0.34f, 0.78f});
  scene.sun.color = Vec3{1.0f, 0.86f, 0.68f};
  scene.sun.intensity = 3.1f;
  scene.sky.zenith = Vec3{0.085f, 0.125f, 0.22f};
  scene.sky.horizon = Vec3{0.6f, 0.65f, 0.72f};
  scene.sky.ground = Vec3{0.09f, 0.095f, 0.11f};
  scene.sky.sunGlow = 1.35f;
  scene.fog.enabled = true;
  scene.fog.color = Vec3{0.5f, 0.55f, 0.63f};
  scene.fog.density = 0.014f;
  scene.post.exposure = 1.0f;
  return scene;
}

Scene buildObjScene(const std::string& path) {
  Scene scene;
  scene.name = "OBJ Import";
  const ObjImportResult imported = loadObjFile(path);
  if (!imported.ok) {
    std::cerr << "OBJ import failed: " << imported.error << "\n";
    std::exit(3);
  }
  const int meshIndex = scene.addMesh(imported.mesh);
  const int material = scene.addMaterial(Material{"Imported", Vec3{0.68f, 0.72f, 0.8f}, 0.15f, 0.42f});
  Node& root = scene.addRoot(imported.mesh.name);
  root.mesh = meshIndex;
  root.material = material;
  const AABB bounds = imported.mesh.bounds;
  const float radius = std::max(length(bounds.size()) * 0.5f, 0.5f);
  root.transform.scale = Vec3{1.0f / radius, 1.0f / radius, 1.0f / radius};
  Node& ground = scene.addRoot("Deck");
  ground.mesh = scene.addMesh(makePlane(40, 40, 20));
  ground.material = scene.addMaterial(Material{"Deck", Vec3{0.14f, 0.15f, 0.17f}, 0.0f, 0.7f, {}, 0.0f, 1.0f, 10.0f});
  scene.fog.density = 0.012f;
  return scene;
}

}  // namespace

int main(int argc, char** argv) {
  Options options;
  if (!parseArgs(argc, argv, options)) return 2;

  if (options.info) {
    std::cout << "{\n"
              << "  \"engine\": \"AstraForge native\",\n"
              << "  \"renderer\": \"software rasterizer (HDR forward, PCF shadow map, ACES)\",\n"
              << "  \"cxx\": " << __cplusplus << ",\n"
              << "  \"platform\": \"" <<
#if defined(_WIN32)
                 "windows"
#elif defined(__linux__)
                 "linux"
#elif defined(__APPLE__)
                 "macos"
#else
                 "unknown"
#endif
              << "\",\n"
              << "  \"import\": [\"obj\"]\n"
              << "}\n";
    return 0;
  }

  Scene scene = options.obj.empty() ? buildForgeScene() : buildObjScene(options.obj);
  if (options.scene == "empty") {
    Scene empty;
    empty.name = "Empty";
    empty.materials.push_back(Material{});
    scene = empty;
  }

  const AABB bounds = scene.bounds();
  Camera camera;
  camera.target = bounds.empty() ? Vec3{0, 1, 0} : Vec3{bounds.center().x, std::max(bounds.center().y, 0.8f), bounds.center().z};
  orbitCamera(camera, options.yaw, options.pitch, options.distance);

  const int ssaa = std::max(1, std::min(options.ssaa, 3));
  Framebuffer framebuffer;
  framebuffer.resize(options.width * ssaa, options.height * ssaa);

  RenderOptions renderOptions;
  renderOptions.shadows = options.shadows;
  renderOptions.wireframe = options.wireframe;

  const RenderStats stats = renderScene(scene, camera, framebuffer, renderOptions);
  const Framebuffer resolved =
      ssaa > 1 ? downsampleFramebuffer(framebuffer, options.width, options.height) : framebuffer;
  const std::vector<uint8_t> ldr = resolveToLdr(resolved, scene.post);

  if (!writePng(options.out, resolved.width, resolved.height, ldr)) {
    std::cerr << "could not write " << options.out << "\n";
    return 4;
  }

  std::printf("AstraForge native — %s\n", scene.name.c_str());
  std::printf("  frame      %dx%d (ssaa x%d) -> %s\n", resolved.width, resolved.height, ssaa, options.out.c_str());
  std::printf("  triangles  %d drawn, %d culled, %d in shadow pass\n", stats.triangles, stats.trianglesCulled,
              stats.shadowTriangles);
  std::printf("  pixels     %d shaded\n", stats.pixelsShaded);
  std::printf("  cpu frame  %.1f ms\n", stats.milliseconds);
  return 0;
}
