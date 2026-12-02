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
#include <filesystem>
#include <iostream>
#include <string>

#include "astra/gltf.hpp"
#include "astra/emblem.hpp"
#include "astra/launcher.hpp"
#include "astra/editor.hpp"
#include "astra/gameplay.hpp"
#include "astra/gpu.hpp"
#include "astra/physics.hpp"
#include "astra/image.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"

using namespace astra;
namespace fs = std::filesystem;

namespace {

constexpr const char* kEngineVersion = "1.6.0";

struct Options {
  int width = 1600;
  int height = 900;
  std::string out = "astraforge-frame.png";
  std::string obj;
  std::string gltf;
  std::string texture;
  std::string scene = "forge";
  float yaw = 38.0f;
  float pitch = 20.0f;
  float distance = 12.5f;
  bool wireframe = false;
  bool shadows = true;
  bool info = false;
  int ssaa = 2;
  int threads = 0;
  bool gpu = false;
  bool gpuFallback = false;
  float simulate = 0.0f;
  std::string home;
  std::string newProject;
  std::string projectsDir;
  std::string templateId;
  std::string script;
  float seconds = 3.0f;
  float animateTime = -1.0f;
  std::string editorOut;
  std::string editorProject;
  std::string editorSelect;
  std::string editorTool;
  bool editorPlay = false;
  float editorSeconds = 0.0f;
};

void usage() {
  std::cout << "AstraForge native renderer\n"
            << "  --out <file.png>      output image (default astraforge-frame.png)\n"
            << "  --width <px>          default 1600\n"
            << "  --height <px>         default 900\n"
            << "  --scene <name>        forge | empty (default forge)\n"
            << "  --obj <file.obj>      import an OBJ mesh into the scene\n"
            << "  --gltf <file.gltf|glb> import a glTF 2.0 / GLB scene (nodes, materials, textures)\n"
            << "  --texture <file.png>  apply a PNG base-colour texture to untextured materials\n"
            << "  --yaw <deg>           camera orbit yaw (default 38)\n"
            << "  --pitch <deg>         camera orbit pitch (default 20)\n"
            << "  --distance <units>    camera distance (default 12.5)\n"
            << "  --ssaa <1|2|3>        supersampling factor (default 2)\n"
            << "  --threads <n>         rasteriser worker threads (0 = auto)\n"
            << "  --gpu                 render with Direct3D 11 (fails if no device is available)\n"
            << "  --gpu-fallback        allow the CPU rasteriser when --gpu is unavailable\n"
            << "  --drop <seconds>      simulate rigid bodies falling onto the deck, then render\n"
            << "  --template <id>       scene template: empty | scene-3d | physics\n"
            << "  --home <file.png>     render the launcher home screen instead of a 3D frame\n"
            << "  --new-project <name>  create a project folder from --template, then exit\n"
            << "  --projects <dir>      projects folder (default ~/AstraForge Projects)\n"
            << "  --version             print the engine version\n"
            << "  --editor <out.png>    render the editor main screen (scene, inspector, viewport, output)\n"
            << "  --editor-project <dir> project folder the editor opens (default: projects root)\n"
            << "  --editor-select <node> select a node by name before rendering\n"
            << "  --editor-tool <t>     select|move|rotate|scale toolbar state\n"
            << "  --editor-play         press PLAY (runs the project's AstraScript) before rendering\n"
            << "  --editor-seconds <n>  simulated play seconds (default 1)\n"
            << "  --animate <seconds>   sample glTF animation clip(s) at this time before rendering\n"
            << "  --script <file.astra> run an AstraScript gameplay script before rendering\n"
            << "  --seconds <n>         simulated seconds for --script (default 3)\n"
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
    else if (arg == "--gltf" || arg == "--glb") options.gltf = next("--gltf");
    else if (arg == "--texture") options.texture = next("--texture");
    else if (arg == "--yaw") options.yaw = static_cast<float>(std::atof(next("--yaw").c_str()));
    else if (arg == "--pitch") options.pitch = static_cast<float>(std::atof(next("--pitch").c_str()));
    else if (arg == "--distance") options.distance = static_cast<float>(std::atof(next("--distance").c_str()));
    else if (arg == "--ssaa") options.ssaa = std::atoi(next("--ssaa").c_str());
    else if (arg == "--threads") options.threads = std::atoi(next("--threads").c_str());
    else if (arg == "--gpu") options.gpu = true;
    else if (arg == "--gpu-fallback") options.gpuFallback = true;
    else if (arg == "--drop") options.simulate = static_cast<float>(std::atof(next("--drop").c_str()));
    else if (arg == "--template") options.templateId = next("--template");
    else if (arg == "--home") options.home = next("--home");
    else if (arg == "--new-project") options.newProject = next("--new-project");
    else if (arg == "--projects") options.projectsDir = next("--projects");
    else if (arg == "--version" || arg == "-v") {
      std::printf("AstraForge Engine %s (native)\n", kEngineVersion);
      return 0;
    }
    else if (arg == "--editor") options.editorOut = next("--editor");
    else if (arg == "--editor-project") options.editorProject = next("--editor-project");
    else if (arg == "--editor-select") options.editorSelect = next("--editor-select");
    else if (arg == "--editor-tool") options.editorTool = next("--editor-tool");
    else if (arg == "--editor-play") {
      options.editorPlay = true;
      options.editorSeconds = 1.0f;
    }
    else if (arg == "--editor-seconds") options.editorSeconds = static_cast<float>(std::atof(next("--editor-seconds").c_str()));
    else if (arg == "--animate") options.animateTime = static_cast<float>(std::atof(next("--animate").c_str()));
    else if (arg == "--script") options.script = next("--script");
    else if (arg == "--seconds") options.seconds = static_cast<float>(std::atof(next("--seconds").c_str()));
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
Scene buildEmptyScene() {
  Scene scene;
  scene.name = "Empty";
  scene.addMaterial(Material{"Deck", Vec3{0.17f, 0.19f, 0.23f}, 0.0f, 0.7f, {}, 0.0f, 1.0f, 0.5f});
  Node& ground = scene.addRoot("Deck");
  ground.mesh = scene.addMesh(makePlane(400.0f, 400.0f, 60));
  ground.material = 0;
  scene.fog.density = 0.006f;
  return scene;
}

Scene buildForgeScene() {
  Scene scene;
  scene.name = "Astra Forge";

  const int deck = scene.addMaterial(Material{"Deck", Vec3{0.2f, 0.225f, 0.27f}, 0.05f, 0.58f, {}, 0.0f, 1.0f, 0.5f});
  const int steel = scene.addMaterial(Material{"Brushed Steel", Vec3{0.78f, 0.8f, 0.86f}, 0.6f, 0.4f});
  const int gold = scene.addMaterial(Material{"Gold", Vec3{1.0f, 0.79f, 0.36f}, 1.0f, 0.2f});
  const int core = scene.addMaterial(Material{"Energy Core", Vec3{0.08f, 0.09f, 0.11f}, 0.1f, 0.3f,
                                               Vec3{1.0f, 0.38f, 0.06f}, 1.9f});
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
  scene.sun.color = Vec3{1.0f, 0.82f, 0.60f};
  scene.sun.intensity = 3.8f;
  scene.sky.zenith = Vec3{0.018f, 0.042f, 0.095f};
  scene.sky.horizon = Vec3{0.20f, 0.28f, 0.40f};
  scene.sky.ground = Vec3{0.025f, 0.028f, 0.036f};
  scene.sky.sunGlow = 0.55f;
  scene.fog.enabled = true;
  scene.fog.color = Vec3{0.20f, 0.26f, 0.34f};
  scene.fog.density = 0.008f;
  scene.post.exposure = 1.0f;
  scene.post.bloomIntensity = 0.62f;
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

void addDropDemo(Scene& scene, float seconds) {
  PhysicsWorld world;
  world.settings.groundY = 0.0f;
  world.settings.substeps = 4;

  const int sphereMesh = scene.addMesh(makeSphere(1.0f, 40, 20));
  const int chrome = scene.addMaterial(Material{"Chrome", Vec3{0.88f, 0.89f, 0.93f}, 1.0f, 0.16f});
  const int copper = scene.addMaterial(Material{"Copper", Vec3{0.95f, 0.52f, 0.28f}, 1.0f, 0.26f});
  const int rubberBall = scene.addMaterial(Material{"Rubber", Vec3{0.16f, 0.42f, 0.62f}, 0.0f, 0.7f});
  const int materials[3] = {chrome, copper, rubberBall};

  Node& group = scene.addRoot("Physics Drop");
  for (int i = 0; i < 6; i++) {
    RigidBody body;
    body.shape = RigidBody::Shape::Sphere;
    body.radius = 0.38f + 0.05f * static_cast<float>(i % 3);
    body.mass = 0.6f + 0.3f * static_cast<float>(i);
    body.restitution = 0.32f;
    body.friction = 0.45f;
    const float angle = static_cast<float>(i) * 1.05f;
    body.position = {std::cos(angle) * 1.6f + 1.2f, 5.1f + 0.55f * static_cast<float>(i), std::sin(angle) * 1.6f};
    body.node = world.addBody(body);
  }
  const float dt = 1.0f / 120.0f;
  const int steps = static_cast<int>(std::max(seconds, 0.0f) / dt);
  for (int i = 0; i < steps; i++) world.step(dt);

  for (int i = 0; i < static_cast<int>(world.bodies.size()); i++) {
    const RigidBody& body = world.bodies[static_cast<size_t>(i)];
    Node ball;
    ball.name = "Ball " + std::to_string(i + 1);
    ball.mesh = sphereMesh;
    ball.material = materials[i % 3];
    ball.transform.position = body.position;
    ball.transform.scale = Vec3{body.radius, body.radius, body.radius};
    group.children.push_back(ball);
  }
  std::printf("  physics    %zu bodies, %.2f s simulated, kinetic energy %.3f, %s\n", world.bodies.size(), seconds,
              world.kineticEnergy(), world.allResting(0.0f) ? "resting" : "moving");
}

Scene buildGltfScene(const std::string& path, float animateTime) {
  GltfImportResult imported = loadGltfFile(path);
  if (!imported.ok) {
    std::cerr << "glTF import failed: " << imported.error << "\n";
    std::exit(3);
  }
  Scene scene = std::move(imported.scene);
  std::printf("  glTF       %zu meshes, %zu triangles, %zu materials, %zu textures, %zu nodes\n", imported.meshes,
              imported.triangles, imported.materials, imported.textures, imported.nodes);
  for (const std::string& warning : imported.warnings) std::printf("  warning    %s\n", warning.c_str());

  if (animateTime >= 0.0f && !imported.clips.empty()) {
    for (const AnimationClip& clip : imported.clips) {
      const AnimationSampleStats stats = sampleAnimation(clip, animateTime, scene);
      std::printf("  animation  %s, t=%.2fs, %zu track(s), %zu applied, %zu missing node(s)\n", clip.name.c_str(),
                  animateTime, clip.tracks.size(), stats.applied, stats.missingNodes);
    }
  }

  const AABB bounds = scene.bounds();
  if (!bounds.empty()) {
    const float radius = std::max(length(bounds.size()) * 0.5f, 1e-4f);
    const Vec3 center = bounds.center();
    Node wrapper;
    wrapper.name = "Import";
    const float scale = 3.2f / radius;
    wrapper.transform.scale = Vec3{scale, scale, scale};
    wrapper.transform.position = Vec3{-center.x * scale, -center.y * scale + 1.4f, -center.z * scale};
    wrapper.children = std::move(scene.roots);
    scene.roots.clear();
    scene.roots.push_back(std::move(wrapper));
  }
  Node& ground = scene.addRoot("Deck");
  ground.mesh = scene.addMesh(makePlane(400.0f, 400.0f, 80));
  ground.material = scene.addMaterial(Material{"Deck", Vec3{0.19f, 0.205f, 0.24f}, 0.0f, 0.65f, {}, 0.0f, 1.0f, 0.6f});
  scene.fog.density = 0.008f;
  return scene;
}

}  // namespace

namespace {

int runEditorPreview(const Options& options) {
  std::string projectDir = options.editorProject;
  if (projectDir.empty()) projectDir = (fs::path(defaultProjectsRoot()) / "EDITOR DEMO").string();
  std::error_code code;
  fs::create_directories(projectDir, code);

  EditorState state = makeEditorState(projectDir);
  if (!options.editorSelect.empty() && !selectNodeByName(state, options.editorSelect)) {
    std::printf("  note       no node named '%s'\n", options.editorSelect.c_str());
  }
  if (!options.editorTool.empty()) {
    const std::string tool = options.editorTool;
    state.tool = tool == "select"   ? EditorTool::Select
                 : tool == "rotate" ? EditorTool::Rotate
                 : tool == "scale"  ? EditorTool::Scale
                                    : EditorTool::Move;
  }
  const int width = options.width > 0 ? options.width : 1600;
  const int height = options.height > 0 ? options.height : 900;
  const int supersample = std::max(1, options.ssaa);
  const EditorLayout layout = editorLayout(width, height, static_cast<int>(flattenScene(state.scene).size()));

  if (options.editorPlay) {
    playScene(state);
    const float dt = 1.0f / 60.0f;
    const int steps = std::max(1, static_cast<int>(options.editorSeconds / dt));
    for (int i = 0; i < steps; i++) editorTick(state, dt);
  }

  Image frame;
  renderViewport(state, frame, layout.viewport.w, layout.viewport.h,
                 RenderOptions{true, 1024, false, std::max(1, options.threads)});

  Canvas canvas(width * supersample, height * supersample);
  drawEditor(canvas, state, &frame, supersample);
  if (!canvas.writePng(options.editorOut, supersample)) {
    std::fprintf(stderr, "could not write %s\n", options.editorOut.c_str());
    return 6;
  }
  std::printf("  editor     %dx%d -> %s\n", width, height, options.editorOut.c_str());
  std::printf("  project    %s (%zu nodes, %zu materials)\n", projectDir.c_str(),
              flattenScene(state.scene).size(), state.scene.materials.size());
  std::printf("  viewport   %dx%d, CPU %.1f ms, tool %s\n", layout.viewport.w, layout.viewport.h, state.frameMs,
              options.editorTool.empty() ? "move" : options.editorTool.c_str());
  std::printf("  play       %s, %.2f s, %lld frames, script %s\n", state.playing ? "on" : "off", state.playTime,
              state.playFrames, state.scriptLoaded ? "loaded" : "none");
  for (const std::string& line : state.log) std::printf("  output     %s\n", line.c_str());
  return 0;
}

}  // namespace

int main(int argc, char** argv) {
  Options options;
  if (!parseArgs(argc, argv, options)) return 2;

  if (!options.editorOut.empty()) return runEditorPreview(options);

  if (options.info) {
    const GpuInfo gpuInfo = gpuProbe();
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
              << "  \"import\": [\"obj\", \"gltf\", \"glb\", \"png\"],\n"
              << "  \"gpu\": {\n"
              << "    \"available\": " << (gpuInfo.available ? "true" : "false") << ",\n"
              << "    \"backend\": \"" << gpuInfo.backend << "\",\n"
              << "    \"device\": \"" << gpuInfo.device << "\",\n"
              << "    \"driver\": \"" << gpuInfo.driver << "\",\n"
              << "    \"note\": \"" << gpuInfo.error << "\"\n"
              << "  }\n"
              << "}\n";
    return 0;
  }

  if (!options.newProject.empty()) {
    LauncherState state = makeLauncherState(options.projectsDir);
    const std::string templateId = options.templateId.empty() ? "scene-3d" : options.templateId;
    std::string error;
    if (!createProject(state, options.newProject, templateId, &error)) {
      std::fprintf(stderr, "could not create project: %s\n", error.c_str());
      return 6;
    }
    std::printf("created %s\n", (std::filesystem::path(state.projectsRoot) / options.newProject).string().c_str());
    std::printf("  template   %s\n  projects   %s\n", templateId.c_str(), state.projectsRoot.c_str());
    return 0;
  }

  if (!options.home.empty()) {
    LauncherState state = makeLauncherState(options.projectsDir);
    state.status = state.projects.empty() ? "READY - NAME A PROJECT AND PRESS ENTER" : "READY";
    Canvas canvas(1280 * 2, 720 * 2);
    drawLauncher(canvas, state, &loadEmblemImage());
    if (!canvas.writePng(options.home, 2)) {
      std::cerr << "could not write " << options.home << "\n";
      return 4;
    }
    std::printf("AstraForge launcher home\n  frame     1280x720 -> %s\n  projects  %zu in %s\n",
                options.home.c_str(), state.projects.size(), state.projectsRoot.c_str());
    return 0;
  }

  Scene scene = !options.gltf.empty() ? buildGltfScene(options.gltf, options.animateTime)
                : !options.obj.empty() ? buildObjScene(options.obj)
                                       : buildForgeScene();
  if (!options.templateId.empty() && options.templateId != "scene-3d") {
    if (options.templateId == "empty") {
      scene = buildEmptyScene();
    } else if (options.templateId == "physics") {
      scene = buildForgeScene();
      addDropDemo(scene, 4.0f);
    } else {
      std::fprintf(stderr, "unknown template: %s\n", options.templateId.c_str());
      return 2;
    }
  }
  if (options.simulate > 0.0f) addDropDemo(scene, options.simulate);
  if (!options.script.empty()) {
    GameplayRuntime runtime;
    runtime.scene = &scene;
    std::string error;
    if (!runtime.loadFile(options.script, &error)) {
      std::fprintf(stderr, "script error: %s\n", error.c_str());
      return 7;
    }
    if (!runtime.validate(&error)) {
      std::fprintf(stderr, "script error: %s\n", error.c_str());
      return 7;
    }
    const float dt = 1.0f / 60.0f;
    const int steps = std::max(1, static_cast<int>(options.seconds / dt));
    for (int i = 0; i < steps; i++) {
      if (!runtime.tick(dt)) {
        std::fprintf(stderr, "script runtime error: %s\n", runtime.lastError.c_str());
        return 7;
      }
    }
    std::printf("  script    %s (%d updates, %.2f s simulated)\n", options.script.c_str(), runtime.updates,
                options.seconds);
  }

  if (!options.texture.empty()) {
    std::string error;
    Image image = loadPng(options.texture, &error);
    if (image.empty()) {
      std::cerr << "texture load failed: " << error << "\n";
      return 3;
    }
    const int textureIndex = scene.addTexture(std::move(image));
    size_t applied = 0;
    for (Material& material : scene.materials) {
      if (material.albedoTexture < 0 && material.checkerScale <= 0.0f) {
        material.albedoTexture = textureIndex;
        applied++;
      }
    }
    std::printf("  texture    %s (%zu materials)\n", options.texture.c_str(), applied);
  }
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
  renderOptions.threads = options.threads;

  RenderStats stats;
  std::string backend = "cpu";
  if (options.gpu) {
    GpuInfo gpuInfo;
    if (renderSceneGpu(scene, camera, framebuffer, renderOptions, &gpuInfo)) {
      backend = "d3d11 (" + gpuInfo.driver + ", " + gpuInfo.featureLevel + ")";
      stats.threadsUsed = 1;
    } else {
      std::fprintf(stderr, "GPU backend unavailable: %s\n", gpuInfo.error.c_str());
      if (!options.gpuFallback) return 5;
      stats = renderScene(scene, camera, framebuffer, renderOptions);
    }
  } else {
    stats = renderScene(scene, camera, framebuffer, renderOptions);
  }
  const Framebuffer resolved =
      ssaa > 1 ? downsampleFramebuffer(framebuffer, options.width, options.height) : framebuffer;
  const std::vector<uint8_t> ldr = resolveToLdr(resolved, scene.post);

  if (!writePng(options.out, resolved.width, resolved.height, ldr)) {
    std::cerr << "could not write " << options.out << "\n";
    return 4;
  }

  std::printf("AstraForge native — %s\n", scene.name.c_str());
  std::printf("  frame      %dx%d (ssaa x%d) -> %s\n", resolved.width, resolved.height, ssaa, options.out.c_str());
  std::printf("  backend    %s\n", backend.c_str());
  if (backend == "cpu") {
    std::printf("  triangles  %d drawn, %d culled, %d in shadow pass\n", stats.triangles, stats.trianglesCulled,
                stats.shadowTriangles);
  }
  std::printf("  pixels     %d shaded\n", stats.pixelsShaded);
  std::printf("  threads    %d\n", stats.threadsUsed);
  std::printf("  cpu frame  %.1f ms\n", stats.milliseconds);
  return 0;
}
