// AstraForge native — Win32 shell.
//
// A real native window with a menu-less, straight GDI blit of the CPU renderer:
// left-drag orbits, wheel zooms, F5 toggles wireframe, F6 toggles shadows,
// S saves a PNG, Esc quits. Rendering happens on the UI thread at an
// interactive resolution and is stretched to the window.
//
// This file only builds on Windows (MSVC); the portable CLI in main.cpp is the
// reference implementation of the same pipeline.

#ifdef _WIN32

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <windowsx.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cwchar>
#include <string>
#include <vector>

#include "astra/gameplay.hpp"
#include "astra/image.hpp"
#include "astra/physics.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"

using namespace astra;

namespace {

constexpr int kInteractiveWidth = 640;
constexpr int kInteractiveHeight = 360;

struct AppState {
  Scene scene;
  Camera camera;
  Framebuffer framebuffer;
  std::vector<uint8_t> bgra;
  int width = kInteractiveWidth;
  int height = kInteractiveHeight;
  float yaw = 14.0f;
  float pitch = 12.0f;
  float distance = 9.0f;
  bool wireframe = false;
  bool shadows = true;
  bool dragging = false;
  POINT lastMouse{0, 0};
  int frames = 0;
  double lastStatsMs = 0.0;
  GameplayRuntime gameplay;
  bool scriptRunning = false;
  std::chrono::steady_clock::time_point lastTick{};
};

AppState g_state;

Scene buildForgeScene() {
  Scene scene;
  scene.name = "Astra Forge";
  const int deck = scene.addMaterial(Material{"Deck", Vec3{0.2f, 0.225f, 0.27f}, 0.05f, 0.58f, {}, 0.0f, 1.0f, 0.5f});
  const int steel = scene.addMaterial(Material{"Brushed Steel", Vec3{0.78f, 0.8f, 0.86f}, 0.6f, 0.4f});
  const int gold = scene.addMaterial(Material{"Gold", Vec3{1.0f, 0.79f, 0.36f}, 1.0f, 0.2f});
  const int core = scene.addMaterial(
      Material{"Energy Core", Vec3{0.08f, 0.09f, 0.11f}, 0.1f, 0.3f, Vec3{1.0f, 0.42f, 0.08f}, 3.2f});
  const int crate = scene.addMaterial(Material{"Crate", Vec3{0.44f, 0.38f, 0.32f}, 0.2f, 0.55f});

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

  Node& crates = scene.addRoot("Crates");
  for (int i = 0; i < 5; i++) {
    Node box;
    box.name = "Crate";
    box.mesh = cubeMesh;
    box.material = i % 2 == 0 ? crate : steel;
    const float angle = static_cast<float>(i) * 0.9f;
    box.transform.position = Vec3{std::cos(angle) * 3.4f, 0.42f, std::sin(angle) * 3.4f - 1.4f};
    box.transform.rotation = Quat::axisAngle({0, 1, 0}, angle);
    box.transform.scale = Vec3{0.8f, 0.8f, 0.8f};
    crates.children.push_back(box);
  }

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

void updateCamera() {
  g_state.camera.target = Vec3{0.0f, 1.0f, 0.0f};
  orbitCamera(g_state.camera, g_state.yaw, g_state.pitch, g_state.distance);
}

std::vector<uint8_t> toBgra(const std::vector<uint8_t>& rgb) {
  std::vector<uint8_t> out(static_cast<size_t>(g_state.width) * g_state.height * 4);
  for (size_t i = 0, p = 0; p < out.size(); i += 3, p += 4) {
    out[p + 0] = rgb[i + 2];
    out[p + 1] = rgb[i + 1];
    out[p + 2] = rgb[i + 0];
    out[p + 3] = 255;
  }
  return out;
}

void renderFrame(HWND hwnd) {
  updateCamera();
  g_state.framebuffer.resize(g_state.width, g_state.height);
  RenderOptions options;
  options.shadows = g_state.shadows;
  options.wireframe = g_state.wireframe;
  const RenderStats stats = renderScene(g_state.scene, g_state.camera, g_state.framebuffer, options);
  const std::vector<uint8_t> ldr = resolveToLdr(g_state.framebuffer, g_state.scene.post);
  g_state.bgra = toBgra(ldr);
  g_state.lastStatsMs = stats.milliseconds;
  g_state.frames++;

  wchar_t title[256];
  swprintf_s(title, L"AstraForge Engine — native | %.1f ms CPU | %d tris | drag: orbit · wheel: zoom · F5 wires · F6 shadows · S save · Esc quit",
             stats.milliseconds, stats.triangles);
  SetWindowTextW(hwnd, title);

  RECT rect;
  GetClientRect(hwnd, &rect);
  InvalidateRect(hwnd, &rect, FALSE);
}

void savePng() {
  Camera camera = g_state.camera;
  Framebuffer big;
  big.resize(1600, 900);
  RenderOptions options;
  options.shadows = g_state.shadows;
  options.wireframe = g_state.wireframe;
  renderScene(g_state.scene, camera, big, options);
  const std::vector<uint8_t> ldr = resolveToLdr(big, g_state.scene.post);
  writePng("astraforge-native.png", big.width, big.height, ldr);
}

LRESULT CALLBACK windowProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam) {
  switch (message) {
    case WM_CREATE:
      SetTimer(hwnd, 1, 16, nullptr);
      return 0;
    case WM_TIMER: {
      if (g_state.scriptRunning) {
        const auto now = std::chrono::steady_clock::now();
        float dt = std::chrono::duration<float>(now - g_state.lastTick).count();
        g_state.lastTick = now;
        dt = clampf(dt, 0.0f, 0.1f);
        if (!g_state.gameplay.tick(dt)) {
          g_state.scriptRunning = false;
          std::string message = "AstraScript stopped:\n" + g_state.gameplay.lastError;
          MessageBoxA(hwnd, message.c_str(), "AstraForge", MB_OK | MB_ICONWARNING);
        }
      }
      renderFrame(hwnd);
      return 0;
    }
    case WM_PAINT: {
      PAINTSTRUCT paint;
      HDC dc = BeginPaint(hwnd, &paint);
      RECT rect;
      GetClientRect(hwnd, &rect);
      if (!g_state.bgra.empty()) {
        BITMAPINFO info = {};
        info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth = g_state.width;
        info.bmiHeader.biHeight = -g_state.height;  // top-down
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        SetStretchBltMode(dc, HALFTONE);
        StretchDIBits(dc, 0, 0, rect.right - rect.left, rect.bottom - rect.top, 0, 0, g_state.width,
                      g_state.height, g_state.bgra.data(), &info, DIB_RGB_COLORS, SRCCOPY);
      }
      EndPaint(hwnd, &paint);
      return 0;
    }
    case WM_LBUTTONDOWN:
      g_state.dragging = true;
      g_state.lastMouse = {GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)};
      SetCapture(hwnd);
      return 0;
    case WM_LBUTTONUP:
      g_state.dragging = false;
      ReleaseCapture();
      return 0;
    case WM_MOUSEMOVE: {
      const int x = GET_X_LPARAM(lParam);
      const int y = GET_Y_LPARAM(lParam);
      if (g_state.dragging) {
        g_state.yaw += static_cast<float>(x - g_state.lastMouse.x) * 0.35f;
        g_state.pitch = clampf(g_state.pitch + static_cast<float>(y - g_state.lastMouse.y) * 0.3f, -10.0f, 80.0f);
        g_state.lastMouse = {x, y};
      }
      return 0;
    }
    case WM_MOUSEWHEEL: {
      const int delta = GET_WHEEL_DELTA_WPARAM(wParam);
      g_state.distance = clampf(g_state.distance * (delta > 0 ? 0.9f : 1.1f), 2.5f, 60.0f);
      return 0;
    }
    case WM_KEYDOWN:
      if (wParam == VK_ESCAPE) PostQuitMessage(0);
      else if (wParam == VK_F5) g_state.wireframe = !g_state.wireframe;
      else if (wParam == VK_F6) g_state.shadows = !g_state.shadows;
      else if (wParam == 'S') savePng();
      return 0;
    case WM_DESTROY:
      KillTimer(hwnd, 1);
      PostQuitMessage(0);
      return 0;
    default:
      return DefWindowProcW(hwnd, message, wParam, lParam);
  }
}

Scene buildEmptyScene() {
  Scene scene;
  scene.name = "Empty Project";
  scene.addMaterial(Material{"Deck", Vec3{0.17f, 0.19f, 0.23f}, 0.0f, 0.7f, {}, 0.0f, 1.0f, 0.5f});
  Node& ground = scene.addRoot("Deck");
  ground.mesh = scene.addMesh(makePlane(400.0f, 400.0f, 60));
  ground.material = 0;
  scene.fog.density = 0.006f;
  return scene;
}

Scene buildPhysicsScene() {
  Scene scene = buildForgeScene();
  scene.name = "Physics Playground";
  const int sphereMesh = scene.addMesh(makeSphere(1.0f, 40, 20));
  const int chrome = scene.addMaterial(Material{"Chrome", Vec3{0.88f, 0.89f, 0.93f}, 1.0f, 0.16f});
  const int copper = scene.addMaterial(Material{"Copper", Vec3{0.95f, 0.52f, 0.28f}, 1.0f, 0.26f});
  const int rubber = scene.addMaterial(Material{"Rubber", Vec3{0.16f, 0.42f, 0.62f}, 0.0f, 0.7f});
  const int materials[3] = {chrome, copper, rubber};

  PhysicsWorld world;
  world.settings.groundY = 0.0f;
  world.settings.substeps = 4;
  for (int i = 0; i < 6; i++) {
    RigidBody body;
    body.shape = RigidBody::Shape::Sphere;
    body.radius = 0.38f + 0.05f * static_cast<float>(i % 3);
    body.mass = 0.6f + 0.3f * static_cast<float>(i);
    body.restitution = 0.32f;
    body.position = {std::cos(static_cast<float>(i) * 1.05f) * 1.6f + 1.2f, 5.1f + 0.55f * static_cast<float>(i),
                     std::sin(static_cast<float>(i) * 1.05f) * 1.6f};
    world.addBody(body);
  }
  for (int i = 0; i < 480; i++) world.step(1.0f / 120.0f);

  Node& group = scene.addRoot("Physics Drop");
  for (int i = 0; i < static_cast<int>(world.bodies.size()); i++) {
    Node ball;
    ball.name = "Ball " + std::to_string(i + 1);
    ball.mesh = sphereMesh;
    ball.material = materials[i % 3];
    ball.transform.position = world.bodies[static_cast<size_t>(i)].position;
    const float radius = world.bodies[static_cast<size_t>(i)].radius;
    ball.transform.scale = Vec3{radius, radius, radius};
    group.children.push_back(ball);
  }
  return scene;
}

std::string narrow(const wchar_t* value) {
  if (!value) return {};
  const int size = WideCharToMultiByte(CP_UTF8, 0, value, -1, nullptr, 0, nullptr, nullptr);
  if (size <= 1) return {};
  std::string out(static_cast<size_t>(size - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, value, -1, out.data(), size, nullptr, nullptr);
  return out;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int showCommand) {
  std::string templateId = "scene-3d";
  std::string scriptPath;
  int argumentCount = 0;
  if (LPWSTR* arguments = CommandLineToArgvW(GetCommandLineW(), &argumentCount)) {
    for (int i = 1; i + 1 < argumentCount; i++) {
      if (narrow(arguments[i]) == "--template") templateId = narrow(arguments[i + 1]);
      else if (narrow(arguments[i]) == "--script") scriptPath = narrow(arguments[i + 1]);
    }
    LocalFree(arguments);
  }
  if (templateId == "empty") {
    g_state.scene = buildEmptyScene();
  } else if (templateId == "physics") {
    g_state.scene = buildPhysicsScene();
  } else {
    g_state.scene = buildForgeScene();
  }
  g_state.framebuffer.resize(g_state.width, g_state.height);
  updateCamera();

  std::string scriptError;
  if (!scriptPath.empty()) {
    g_state.gameplay.scene = &g_state.scene;
    if (!g_state.gameplay.loadFile(scriptPath, &scriptError)) {
      MessageBoxA(nullptr, scriptError.c_str(), "AstraScript error", MB_OK | MB_ICONERROR);
    } else {
      g_state.scriptRunning = true;
      g_state.lastTick = std::chrono::steady_clock::now();
    }
  }

  const wchar_t* className = L"AstraForgeNativeWindow";
  WNDCLASSW windowClass = {};
  windowClass.style = CS_HREDRAW | CS_VREDRAW | CS_OWNDC;
  windowClass.lpfnWndProc = windowProc;
  windowClass.hInstance = instance;
  windowClass.hCursor = LoadCursor(nullptr, IDC_ARROW);
  windowClass.hbrBackground = reinterpret_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
  windowClass.lpszClassName = className;
  if (!RegisterClassW(&windowClass)) return 1;

  RECT desired{0, 0, 1280, 720};
  AdjustWindowRect(&desired, WS_OVERLAPPEDWINDOW, FALSE);
  HWND hwnd = CreateWindowExW(0, className, L"AstraForge Engine — native", WS_OVERLAPPEDWINDOW, CW_USEDEFAULT,
                              CW_USEDEFAULT, desired.right - desired.left, desired.bottom - desired.top, nullptr,
                              nullptr, instance, nullptr);
  if (!hwnd) return 1;

  ShowWindow(hwnd, showCommand);
  UpdateWindow(hwnd);

  MSG message;
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return 0;
}

#endif  // _WIN32
