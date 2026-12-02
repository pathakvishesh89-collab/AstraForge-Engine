// AstraForge native — Win32 launcher (home screen).
//
// The same launcher model and software canvas the CLI renders to PNG, shown in a
// real window: template cards, project list scanned from disk, name field, project
// creation and "open in the engine shell". Compiles only on Windows.
#ifdef _WIN32

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <windowsx.h>

#include <cstdio>
#include <filesystem>

#include <algorithm>
#include <cstdio>
#include <string>
#include <vector>

#include "astra/emblem.hpp"
#include "astra/launcher.hpp"
#include "astra/ui.hpp"

using namespace astra;

namespace {

constexpr int kLogicalWidth = 1280;
constexpr int kLogicalHeight = 720;

struct App {
  LauncherState state;
  Canvas canvas{kLogicalWidth * 2, kLogicalHeight * 2};
  std::vector<uint8_t> rgb;
  HBITMAP bitmap = nullptr;
  HDC memoryDc = nullptr;
  void* dibBits = nullptr;
  RECT clientRect{0, 0, kLogicalWidth, kLogicalHeight};
  bool dirty = true;

  void render() {
    drawLauncher(canvas, state, &loadEmblemImage());
    rgb = canvas.downsample(2);
    dirty = false;
  }

  void ensureBitmap() {
    if (bitmap) return;
    memoryDc = CreateCompatibleDC(nullptr);
    BITMAPINFO info{};
    info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth = kLogicalWidth;
    info.bmiHeader.biHeight = -kLogicalHeight;  // top-down
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;
    bitmap = CreateDIBSection(memoryDc, &info, DIB_RGB_COLORS, &dibBits, nullptr, 0);
    SelectObject(memoryDc, bitmap);
  }

  void upload() {
    ensureBitmap();
    if (!dibBits) return;
    auto* destination = static_cast<uint8_t*>(dibBits);
    for (int y = 0; y < kLogicalHeight; y++) {
      const uint8_t* source = rgb.data() + static_cast<size_t>(y) * kLogicalWidth * 3;
      uint8_t* row = destination + static_cast<size_t>(y) * kLogicalWidth * 4;
      for (int x = 0; x < kLogicalWidth; x++) {
        row[x * 4 + 0] = source[x * 3 + 2];
        row[x * 4 + 1] = source[x * 3 + 1];
        row[x * 4 + 2] = source[x * 3 + 0];
        row[x * 4 + 3] = 255;
      }
    }
  }

  void paint(HDC dc) {
    if (dirty) {
      render();
      upload();
    }
    const int windowWidth = clientRect.right - clientRect.left;
    const int windowHeight = clientRect.bottom - clientRect.top;
    if (windowWidth <= 0 || windowHeight <= 0) return;
    // Preserve 16:9 with letterboxing.
    const double scale = std::min(static_cast<double>(windowWidth) / kLogicalWidth,
                                  static_cast<double>(windowHeight) / kLogicalHeight);
    const int width = static_cast<int>(kLogicalWidth * scale);
    const int height = static_cast<int>(kLogicalHeight * scale);
    const int left = (windowWidth - width) / 2;
    const int top = (windowHeight - height) / 2;
    if (windowWidth > width) {
      RECT band{0, 0, windowWidth, top};
      FillRect(dc, &band, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
      band = RECT{0, top + height, windowWidth, windowHeight};
      FillRect(dc, &band, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
    }
    SetStretchBltMode(dc, HALFTONE);
    StretchBlt(dc, left, top, width, height, memoryDc, 0, 0, kLogicalWidth, kLogicalHeight, SRCCOPY);
  }

  void selectTemplate(int index) {
    state.selectedTemplate = std::clamp(index, 0, static_cast<int>(state.templates.size()) - 1);
    state.status = "TEMPLATE " + state.templates[static_cast<size_t>(state.selectedTemplate)].title;
    dirty = true;
  }

  std::string templateId() const {
    return state.templates[static_cast<size_t>(std::clamp(state.selectedTemplate, 0, 2))].id;
  }

  void create() {
    std::string error;
    if (createProject(state, state.projectName, templateId(), &error)) {
      state.status = "CREATED " + state.projectName;
    } else {
      state.status = "ERROR: " + error;
    }
    dirty = true;
  }

  void openSelected(HWND window) {
    if (state.projects.empty()) {
      create();
      return;
    }
    if (state.selectedProject < 0) state.selectedProject = 0;
    const ProjectEntry& project = state.projects[static_cast<size_t>(state.selectedProject)];
    char modulePath[MAX_PATH] = {0};
    GetModuleFileNameA(nullptr, modulePath, MAX_PATH);
    std::string directory(modulePath);
    const size_t slash = directory.find_last_of("\\/");
    if (slash != std::string::npos) directory = directory.substr(0, slash);
    // Open the editor when it is installed next to the launcher; fall back to the viewer shell.
    std::error_code editorCode;
    const std::string editor = directory + "\\astraforge_editor.exe";
    const std::string shell =
        std::filesystem::exists(editor, editorCode) ? editor : directory + "\\astraforge_shell.exe";
    std::string arguments = "--template " + project.templateId;
    {
      std::error_code code;
      if (std::filesystem::exists(project.path + "\\scripts\\main.astra", code)) {
        arguments += " --script scripts/main.astra";
      }
      if (std::filesystem::exists(editor, editorCode)) arguments = "--project \"" + project.path + "\"";
    }
    const HINSTANCE result = ShellExecuteA(window, "open", shell.c_str(), arguments.c_str(), project.path.c_str(),
                                          SW_SHOWNORMAL);
    state.status = "OPENING " + project.name;
    if (reinterpret_cast<INT_PTR>(result) <= 32) state.status = "COULD NOT LAUNCH THE SHELL";
    dirty = true;
  }

  void click(int x, int y, HWND window) {
    const LauncherLayout layout = launcherLayout(kLogicalWidth, kLogicalHeight);
    switch (launcherHitTest(layout, x, y)) {
      case LauncherHit::Template0: selectTemplate(0); break;
      case LauncherHit::Template1: selectTemplate(1); break;
      case LauncherHit::Template2: selectTemplate(2); break;
      case LauncherHit::ProjectRow0: state.selectedProject = 0; openSelected(window); break;
      case LauncherHit::CreateButton: create(); break;
      default: break;
    }
    (void)layout;
  }
};

App g_app;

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

void appendCharacter(char c) {
  if (g_app.state.projectName.size() >= 28) return;
  if (c == ' ' && g_app.state.projectName.back() == ' ') return;
  g_app.state.projectName.push_back(c);
  g_app.dirty = true;
}

LRESULT CALLBACK windowProc(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
  switch (message) {
    case WM_CREATE:
      g_app.state = makeLauncherState(defaultProjectsRoot());
      return 0;
    case WM_SIZE:
      GetClientRect(window, &g_app.clientRect);
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    case WM_PAINT: {
      PAINTSTRUCT paintStruct{};
      HDC dc = BeginPaint(window, &paintStruct);
      g_app.paint(dc);
      EndPaint(window, &paintStruct);
      return 0;
    }
    case WM_LBUTTONDOWN: {
      int x = 0;
      int y = 0;
      toLogical(window, GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam), x, y);
      g_app.click(x, y, window);
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_CHAR: {
      const char c = static_cast<char>(wParam);
      if (g_app.state.focusName || g_app.state.projectName.empty()) {
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == ' ' || c == '-' ||
            c == '_') {
          g_app.state.focusName = true;
          appendCharacter(c);
        }
      }
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_KEYDOWN: {
      switch (wParam) {
        case VK_ESCAPE: DestroyWindow(window); return 0;
        case VK_LEFT: g_app.selectTemplate(g_app.state.selectedTemplate - 1); break;
        case VK_RIGHT: g_app.selectTemplate(g_app.state.selectedTemplate + 1); break;
        case VK_UP:
          if (g_app.state.selectedProject > 0) g_app.state.selectedProject--;
          g_app.dirty = true;
          break;
        case VK_DOWN:
          if (g_app.state.selectedProject + 1 < static_cast<int>(g_app.state.projects.size())) g_app.state.selectedProject++;
          g_app.dirty = true;
          break;
        case VK_TAB:
          g_app.state.focusName = !g_app.state.focusName;
          g_app.dirty = true;
          break;
        case VK_BACK:
          if (g_app.state.focusName && !g_app.state.projectName.empty()) {
            g_app.state.projectName.pop_back();
            g_app.dirty = true;
          }
          break;
        case VK_RETURN:
          if (g_app.state.focusName) {
            g_app.create();
            g_app.state.focusName = false;
          } else {
            g_app.openSelected(window);
          }
          break;
        case VK_F5:
          refreshProjects(g_app.state);
          g_app.dirty = true;
          break;
        default: break;
      }
      InvalidateRect(window, nullptr, FALSE);
      return 0;
    }
    case WM_DESTROY:
      PostQuitMessage(0);
      return 0;
    default:
      break;
  }
  return DefWindowProc(window, message, wParam, lParam);
}

}  // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int showCommand) {
  SetProcessDPIAware();
  WNDCLASSEXW windowClass{};
  windowClass.cbSize = sizeof(windowClass);
  windowClass.style = CS_HREDRAW | CS_VREDRAW;
  windowClass.lpfnWndProc = windowProc;
  windowClass.hInstance = instance;
  windowClass.hCursor = LoadCursor(nullptr, IDC_ARROW);
  windowClass.hbrBackground = static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH));
  windowClass.lpszClassName = L"AstraForgeLauncher";
  RegisterClassExW(&windowClass);

  RECT windowRect{0, 0, kLogicalWidth, kLogicalHeight};
  AdjustWindowRect(&windowRect, WS_OVERLAPPEDWINDOW, FALSE);
  HWND window = CreateWindowExW(0, windowClass.lpszClassName, L"AstraForge Engine", WS_OVERLAPPEDWINDOW,
                                CW_USEDEFAULT, CW_USEDEFAULT, windowRect.right - windowRect.left,
                                windowRect.bottom - windowRect.top, nullptr, nullptr, instance, nullptr);
  if (!window) return 1;
  ShowWindow(window, showCommand);
  UpdateWindow(window);

  MSG message{};
  while (GetMessage(&message, nullptr, 0, 0) > 0) {
    TranslateMessage(&message);
    DispatchMessage(&message);
  }
  return 0;
}

#else

int main() {
  std::printf("The launcher window is Windows-only; use `astraforge --home home.png` for the same UI as a PNG.\n");
  return 0;
}

#endif
