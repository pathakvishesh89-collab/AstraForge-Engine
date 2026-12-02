// AstraForge native — Win32 editor window.
//
// The editor main screen: menu bar, toolbar with play controls, scene tree, inspector,
// 3D viewport and the output console — the same model and canvas the CLI renders to PNG
// (`--editor`). Mouse orbits the viewport and clicks the docks; the toolbar plays the
// project's AstraScript and the console shows the script's output live.
//
// Windows only (MSVC); the portable CLI is the reference implementation.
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
#include <cstring>
#include <memory>
#include <string>

#include "astra/editor.hpp"
#include "astra/launcher.hpp"

using namespace astra;

namespace {

constexpr int kLogicalWidth = 1600;
constexpr int kLogicalHeight = 900;

struct App {
  EditorState state;
  Canvas canvas{kLogicalWidth * 2, kLogicalHeight * 2};
  Image frame;
  std::vector<uint8_t> bgra;
  HBITMAP bitmap = nullptr;
  HDC memoryDc = nullptr;
  void* dibBits = nullptr;
  bool sceneDirty = true;
  bool dragging = false;
  bool gizmoDrag = false;
  POINT lastMouse{0, 0};
  std::chrono::steady_clock::time_point lastTick = std::chrono::steady_clock::now();
  int renderedViewports = 0;

  explicit App(const std::string& projectDir) : state(makeEditorState(projectDir)) {
    lastTick = std::chrono::steady_clock::now();
  }

  void ensureBitmap() {
    if (bitmap) return;
    memoryDc = CreateCompatibleDC(nullptr);
    BITMAPINFO info{};
    info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth = kLogicalWidth;
    info.bmiHeader.biHeight = -kLogicalHeight;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;
    bitmap = CreateDIBSection(memoryDc, &info, DIB_RGB_COLORS, &dibBits, nullptr, 0);
    SelectObject(memoryDc, bitmap);
  }

  void renderScene() {
    if (!sceneDirty && !state.playing) return;
    const EditorLayout layout = editorLayout(kLogicalWidth, kLogicalHeight, static_cast<int>(flattenScene(state.scene).size()));
    RenderOptions options;
    options.shadowMapSize = 512;
    renderViewport(state, frame, std::max(64, layout.viewport.w), std::max(48, layout.viewport.h), options);
    sceneDirty = false;
    renderedViewports++;
  }

  void paint(HDC dc, const RECT& client) {
    ensureBitmap();
    renderScene();
    drawEditor(canvas, state, &frame, 2);
    const std::vector<uint8_t> rgb = canvas.downsample(2);
    bgra.resize(static_cast<size_t>(kLogicalWidth) * kLogicalHeight * 4);
    for (size_t i = 0, p = 0; p < bgra.size(); i += 3, p += 4) {
      bgra[p + 0] = rgb[i + 2];
      bgra[p + 1] = rgb[i + 1];
      bgra[p + 2] = rgb[i + 0];
      bgra[p + 3] = 255;
    }
    if (dibBits) std::memcpy(dibBits, bgra.data(), bgra.size());

    const int clientWidth = client.right - client.left;
    const int clientHeight = client.bottom - client.top;
    const double scale = std::min(static_cast<double>(clientWidth) / kLogicalWidth,
                                  static_cast<double>(clientHeight) / kLogicalHeight);
    const int width = static_cast<int>(kLogicalWidth * scale);
    const int height = static_cast<int>(kLogicalHeight * scale);
    const int left = (clientWidth - width) / 2;
    const int top = (clientHeight - height) / 2;
    SetStretchBltMode(dc, HALFTONE);
    StretchBlt(dc, left, top, width, height, memoryDc, 0, 0, kLogicalWidth, kLogicalHeight, SRCCOPY);
  }

  void savedPng() {
    const EditorLayout layout = editorLayout(kLogicalWidth, kLogicalHeight, static_cast<int>(flattenScene(state.scene).size()));
    Image snapshot;
    renderViewport(state, snapshot, layout.viewport.w, layout.viewport.h);
    Canvas full(kLogicalWidth * 2, kLogicalHeight * 2);
    drawEditor(full, state, &snapshot, 2);
    full.writePng("astraforge-editor.png", 2);
    logLine(state, "Saved screenshot to astraforge-editor.png");
  }

  EditorLayout layout() const {
    return editorLayout(kLogicalWidth, kLogicalHeight, static_cast<int>(flattenScene(state.scene).size()));
  }

  void handleClick(HWND window, int x, int y) {
    const EditorLayout current = layout();
    if (current.viewport.contains(x, y) && beginGizmoDrag(state, current, x, y)) {
      gizmoDrag = true;
      SetCapture(window);
      sceneDirty = true;
      return;
    }
    if (editorClick(state, x, y)) {
      sceneDirty = true;
      return;
    }
    if (current.viewport.contains(x, y)) {
      dragging = true;
      lastMouse = {x, y};
      SetCapture(window);
    }
  }

  void handleDrag(int x, int y) {
    if (gizmoDrag) {
      updateGizmoDrag(state, layout(), x, y);
      sceneDirty = true;
      return;
    }
    if (!dragging) return;
    state.yaw += static_cast<float>(x - lastMouse.x) * 0.35f;
    state.pitch = clampf(state.pitch + static_cast<float>(y - lastMouse.y) * 0.3f, -5.0f, 85.0f);
    lastMouse = {x, y};
    sceneDirty = true;
  }

  void releaseDrag() {
    if (gizmoDrag) {
      endGizmoDrag(state);
      gizmoDrag = false;
    }
    if (dragging) {
      dragging = false;
    }
  }

  void tick() {
    const auto now = std::chrono::steady_clock::now();
    float dt = std::chrono::duration<float>(now - lastTick).count();
    lastTick = now;
    dt = clampf(dt, 0.0f, 0.1f);
    if (state.playing && !state.paused) {
      editorTick(state, dt);
      sceneDirty = true;
    }
  }
};

std::unique_ptr<App> g_app;

void toLogical(HWND window, int windowX, int windowY, int& x, int& y) {
  RECT rect{};
  GetClientRect(window, &rect);
  const int windowWidth = rect.right - rect.left;
  const int windowHeight = rect.bottom - rect.top;
  if (windowWidth <= 0 || windowHeight <= 0) {
    x = y = 0;
    return;
  }
  const double scale = std::min(static_cast<double>(windowWidth) / kLogicalWidth,
                                static_cast<double>(windowHeight) / kLogicalHeight);
  const int width = static_cast<int>(kLogicalWidth * scale);
  const int height = static_cast<int>(kLogicalHeight * scale);
  const int left = (windowWidth - width) / 2;
  const int top = (windowHeight - height) / 2;
  x = static_cast<int>((windowX - left) / scale);
  y = static_cast<int>((windowY - top) / scale);
}

std::string narrow(const wchar_t* value) {
  if (!value) return {};
  const int size = WideCharToMultiByte(CP_UTF8, 0, value, -1, nullptr, 0, nullptr, nullptr);
  if (size <= 1) return {};
  std::string out(static_cast<size_t>(size - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, value, -1, out.data(), size, nullptr, nullptr);
  return out;
}

LRESULT CALLBACK windowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
  switch (message) {
    case WM_TIMER:
      if (g_app) {
        g_app->tick();
        if (g_app->state.playing && !g_app->state.paused) InvalidateRect(window, nullptr, FALSE);
      }
      return 0;
    case WM_SIZE:
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    case WM_PAINT: {
      PAINTSTRUCT paintStruct{};
      HDC dc = BeginPaint(window, &paintStruct);
      RECT rect{};
      GetClientRect(window, &rect);
      if (g_app) g_app->paint(dc, rect);
      EndPaint(window, &paintStruct);
      return 0;
    }
    case WM_LBUTTONDOWN: {
      if (!g_app) return 0;
      int x = 0;
      int y = 0;
      toLogical(window, GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam), x, y);
      g_app->handleClick(window, x, y);
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_LBUTTONUP:
      if (g_app && (g_app->dragging || g_app->gizmoDrag)) {
        g_app->releaseDrag();
        ReleaseCapture();
        InvalidateRect(window, nullptr, FALSE);
      }
      return 0;
    case WM_LBUTTONDBLCLK: {
      if (!g_app) return 0;
      int x = 0;
      int y = 0;
      toLogical(window, GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam), x, y);
      editorClick(g_app->state, x, y, true);
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_MOUSEMOVE: {
      if (!g_app) return 0;
      int x = 0;
      int y = 0;
      toLogical(window, GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam), x, y);
      if (g_app->dragging || g_app->gizmoDrag) {
        g_app->handleDrag(x, y);
        InvalidateRect(window, nullptr, FALSE);
      }
      return 0;
    }
    case WM_MOUSEWHEEL: {
      if (!g_app) return 0;
      const int delta = GET_WHEEL_DELTA_WPARAM(wParam);
      g_app->state.distance = clampf(g_app->state.distance * (delta > 0 ? 0.9f : 1.1f), 2.0f, 80.0f);
      g_app->sceneDirty = true;
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_CHAR: {
      if (!g_app) return 0;
      if (g_app->state.renaming) {
        const char c = static_cast<char>(wParam);
        if (c >= 32 && c < 127) typeRename(g_app->state, c);
        InvalidateRect(window, nullptr, FALSE);
      }
      return 0;
    }
    case WM_KEYDOWN: {
      if (!g_app) return 0;
      EditorState& state = g_app->state;
      const bool ctrl = (GetKeyState(VK_CONTROL) & 0x8000) != 0;
      const bool shift = (GetKeyState(VK_SHIFT) & 0x8000) != 0;
      bool redraw = true;
      if (state.renaming) {
        if (wParam == VK_RETURN) {
          if (commitRename(state)) {
            std::string saveError;
            if (saveScene(state, &saveError)) logLine(state, "Saved " + state.sceneFile);
          }
        } else if (wParam == VK_ESCAPE) {
          cancelRename(state);
        } else if (wParam == VK_BACK) {
          backspaceRename(state);
        } else {
          redraw = false;
        }
        if (redraw) InvalidateRect(window, nullptr, FALSE);
        return 0;
      }
      switch (wParam) {
        case VK_ESCAPE: DestroyWindow(window); return 0;
        case VK_F2: beginRename(state); break;
        case 'Z':
          if (ctrl) {
            if (shift) {
              redoEdit(state);
            } else {
              undoEdit(state);
            }
            g_app->sceneDirty = true;
          } else {
            redraw = false;
          }
          break;
        case 'Y':
          if (ctrl) {
            redoEdit(state);
            g_app->sceneDirty = true;
          } else {
            redraw = false;
          }
          break;
        case VK_SPACE:
          if (state.playing) {
            pauseScene(state);
          } else {
            playScene(state);
          }
          g_app->sceneDirty = true;
          break;
        case VK_F5: stopScene(state); g_app->sceneDirty = true; break;
        case VK_F6:
          state.showGizmo = !state.showGizmo;
          break;
        case 'S':
          if (ctrl) {
            std::string error;
            if (saveScene(state, &error)) {
              logLine(state, "Saved " + state.sceneFile);
            } else {
              logLine(state, "Save failed: " + error);
            }
          } else {
            redraw = false;
          }
          break;
        case 'P':
          g_app->savedPng();
          break;
        case 'F': resetCamera(state); g_app->sceneDirty = true; break;
        case '1': state.tool = EditorTool::Select; break;
        case '2': state.tool = EditorTool::Move; break;
        case '3': state.tool = EditorTool::Rotate; break;
        case '4': state.tool = EditorTool::Scale; break;
        case 'W': state.showGizmo = !state.showGizmo; break;
        default: redraw = false; break;
      }
      if (redraw) InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_DESTROY:
      KillTimer(window, 1);
      PostQuitMessage(0);
      return 0;
    default:
      return DefWindowProcW(window, message, wParam, lParam);
  }
}

}  // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int showCommand) {
  std::string projectDir;
  int argumentCount = 0;
  if (LPWSTR* arguments = CommandLineToArgvW(GetCommandLineW(), &argumentCount)) {
    for (int i = 1; i + 1 < argumentCount; i++) {
      if (narrow(arguments[i]) == "--project") projectDir = narrow(arguments[i + 1]);
    }
    LocalFree(arguments);
  }
  if (projectDir.empty()) projectDir = defaultProjectsRoot();

  g_app = std::make_unique<App>(projectDir);

  const wchar_t* className = L"AstraForgeEditorWindow";
  WNDCLASSW windowClass = {};
  windowClass.style = CS_HREDRAW | CS_VREDRAW;
  windowClass.lpfnWndProc = windowProc;
  windowClass.hInstance = instance;
  windowClass.hCursor = LoadCursor(nullptr, IDC_ARROW);
  windowClass.hbrBackground = reinterpret_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
  windowClass.lpszClassName = className;
  if (!RegisterClassW(&windowClass)) return 1;

  RECT desired{0, 0, 1440, 810};
  AdjustWindowRect(&desired, WS_OVERLAPPEDWINDOW, FALSE);
  HWND window = CreateWindowExW(0, className, L"AstraForge Editor", WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT,
                                desired.right - desired.left, desired.bottom - desired.top, nullptr, nullptr, instance,
                                nullptr);
  if (!window) return 1;

  SetTimer(window, 1, 16, nullptr);
  ShowWindow(window, showCommand);
  UpdateWindow(window);

  MSG message;
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return 0;
}

#endif  // _WIN32
