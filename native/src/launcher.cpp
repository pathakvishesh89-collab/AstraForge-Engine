#include "astra/launcher.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <sstream>

#include "astra/json.hpp"

namespace astra {
namespace {

namespace fs = std::filesystem;

const UiColor kBackgroundTop{6, 9, 18};
const UiColor kBackgroundBottom{13, 18, 34};
const UiColor kPanel{17, 23, 41};
const UiColor kPanelRaised{22, 29, 50};
const UiColor kBorder{38, 48, 78};
const UiColor kAccent{124, 92, 255};
const UiColor kAccentDeep{76, 54, 180};
const UiColor kCyan{56, 214, 255};
const UiColor kText{232, 236, 247};
const UiColor kMuted{142, 154, 184};
const UiColor kDim{96, 108, 140};
const UiColor kDark{9, 12, 22};

std::string timestampNow(bool withTime) {
  const std::time_t now = std::time(nullptr);
  std::tm parts{};
#if defined(_WIN32)
  localtime_s(&parts, &now);
#else
  localtime_r(&now, &parts);
#endif
  char buffer[32];
  std::snprintf(buffer, sizeof(buffer), withTime ? "%04d-%02d-%02d %02d:%02d" : "%04d-%02d-%02d", parts.tm_year + 1900,
                parts.tm_mon + 1, parts.tm_mday, parts.tm_hour, parts.tm_min);
  return buffer;
}

bool isValidProjectName(const std::string& name) {
  if (name.empty() || name.size() > 48) return false;
  for (const char c : name) {
    const bool allowed = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == ' ' ||
                         c == '-' || c == '_';
    if (!allowed) return false;
  }
  if (name.front() == ' ' || name.back() == ' ') return false;
  return true;
}

void drawCircleOutline(Canvas& canvas, int cx, int cy, int radius, UiColor color, float alpha, int thickness) {
  const int r2 = radius * radius;
  for (int dy = -radius; dy <= radius; dy++) {
    for (int dx = -radius; dx <= radius; dx++) {
      const int d2 = dx * dx + dy * dy;
      const float distance = std::sqrt(static_cast<float>(d2));
      if (std::fabs(distance - static_cast<float>(radius)) <= static_cast<float>(thickness)) {
        canvas.blendPixel(cx + dx, cy + dy, color, alpha);
      }
      (void)r2;
    }
  }
}

struct Painter {
  Canvas& canvas;
  int scale = 2;  // supersampling factor (logical -> device pixels)

  int s(int value) const { return value * scale; }
  UiRect r(int x, int y, int w, int h) const { return {s(x), s(y), s(w), s(h)}; }
  void text(int x, int y, const std::string& value, UiColor color, int textScale = 1, float alpha = 1.0f) const {
    canvas.drawText(s(x), s(y), value, color, textScale * scale, 1, alpha);
  }
  int textWidth(const std::string& value, int textScale = 1) const {
    return canvas.textWidth(value, textScale * scale, 1) / scale;
  }
};

void drawCubeIcon(Canvas& canvas, UiRect area, UiColor color, int scale) {
  const int cx = area.x + area.w / 2;
  const int cy = area.y + area.h / 2;
  const int w = area.w / 3;
  const int h = area.h / 3;
  const int step = 2 * scale;
  // Isometric cube: front face + top + side.
  const int fx0 = cx - w, fx1 = cx, fy0 = cy - h / 2, fy1 = cy + h;
  canvas.drawLine(fx0, fy0, fx1, fy0, color, 1.0f, step);
  canvas.drawLine(fx0, fy1, fx1, fy1, color, 1.0f, step);
  canvas.drawLine(fx0, fy0, fx0, fy1, color, 1.0f, step);
  canvas.drawLine(fx1, fy0, fx1, fy1, color, 1.0f, step);
  canvas.drawLine(fx0, fy0, cx, cy - h, color, 0.75f, step);
  canvas.drawLine(fx1, fy0, cx + w, cy - h, color, 0.75f, step);
  canvas.drawLine(cx, cy - h, cx + w, cy - h, color, 0.75f, step);
  canvas.drawLine(cx + w, cy - h, cx + w, cy + h / 2, color, 0.75f, step);
  canvas.drawLine(cx + w, cy + h / 2, cx, cy + h, color, 0.75f, step);
  canvas.drawLine(fx1, fy1, cx + w, cy + h / 2, color, 0.75f, step);
}

void drawSphereIcon(Canvas& canvas, UiRect area, UiColor color, int scale) {
  const int cx = area.x + area.w / 2;
  const int cy = area.y + area.h / 2;
  const int radius = std::min(area.w, area.h) / 3;
  drawCircleOutline(canvas, cx, cy, radius, color, 1.0f, scale);
  drawCircleOutline(canvas, cx, cy, radius * 2 / 3, color, 0.45f, scale);
  drawCircleOutline(canvas, cx - radius / 3, cy - radius / 3, std::max(2, radius / 6), color, 0.9f, scale);
  canvas.blendPixel(cx + radius, cy - radius / 2, color, 1.0f);
}

void drawPhysicsIcon(Canvas& canvas, UiRect area, UiColor color, int scale) {
  const int cx = area.x + area.w / 2;
  const int base = area.y + area.h * 2 / 3;
  const int groundLeft = area.x + area.w / 6;
  const int groundRight = area.x + area.w * 5 / 6;
  canvas.drawLine(groundLeft, base, groundRight, base, color, 0.5f, scale);
  drawCircleOutline(canvas, cx - area.w / 8, base - area.h / 8, std::max(3, area.w / 14), color, 0.95f, scale);
  drawCircleOutline(canvas, cx + area.w / 10, base - area.h / 4, std::max(3, area.w / 16), color, 0.8f, scale);
  drawCircleOutline(canvas, cx + area.w / 4, base - area.h / 10, std::max(2, area.w / 20), color, 0.6f, scale);
}

void drawPanel(Canvas& canvas, const Painter& p, UiRect logical, bool raised = false) {
  const UiRect device = {p.s(logical.x), p.s(logical.y), p.s(logical.w), p.s(logical.h)};
  canvas.fillRoundedRect(device, p.s(14), raised ? kPanelRaised : kPanel, 0.94f);
  canvas.strokeRoundedRect(device, p.s(14), kBorder, std::max(1, p.scale / 2), 0.9f);
}

}  // namespace

std::vector<ProjectTemplate> defaultTemplates() {
  return {
      {"empty", "EMPTY PROJECT", "START FROM NOTHING", "A BARE SCENE - ADD YOUR OWN MESHES AND LIGHTS.", 0},
      {"scene-3d", "3D SCENE", "MODELS | PBR | SHADOWS", "GLTF IMPORT, PBR SHADING, SUN LIGHT, SKY AND A SHADOWED DECK.", 1},
      {"physics", "PHYSICS PLAYGROUND", "RIGID BODIES | GRAVITY", "SPHERES AND BOXES, SIMULATED BY THE ENGINE'S OWN SOLVER.", 2},
  };
}

std::string defaultProjectsRoot() {
#if defined(_WIN32)
  const char* home = std::getenv("USERPROFILE");
#else
  const char* home = std::getenv("HOME");
#endif
  const std::string base = home ? home : ".";
  return (fs::path(base) / "AstraForge Projects").string();
}

LauncherState makeLauncherState(const std::string& projectsRoot) {
  LauncherState state;
  state.projectsRoot = projectsRoot.empty() ? defaultProjectsRoot() : projectsRoot;
  state.templates = defaultTemplates();
  state.selectedTemplate = 1;
  refreshProjects(state);
  return state;
}

void refreshProjects(LauncherState& state) {
  state.projects.clear();
  std::error_code error;
  if (!fs::exists(state.projectsRoot, error)) return;
  for (const fs::directory_entry& entry : fs::directory_iterator(state.projectsRoot, error)) {
    if (error) break;
    if (!entry.is_directory(error)) continue;
    const fs::path manifest = entry.path() / "project.astra";
    if (!fs::exists(manifest, error)) continue;
    ProjectEntry project;
    std::string message;
    if (readProjectManifest(manifest.string(), project, &message)) state.projects.push_back(project);
  }
  std::sort(state.projects.begin(), state.projects.end(),
            [](const ProjectEntry& a, const ProjectEntry& b) { return a.modified > b.modified; });
  if (state.projects.empty()) {
    state.selectedProject = -1;
  } else {
    state.selectedProject = std::max(0, std::min(state.selectedProject, static_cast<int>(state.projects.size()) - 1));
  }
}

bool readProjectManifest(const std::string& path, ProjectEntry& out, std::string* error) {
  std::ifstream stream(path);
  if (!stream) {
    if (error) *error = "cannot open " + path;
    return false;
  }
  std::stringstream buffer;
  buffer << stream.rdbuf();
  JsonValue document;
  std::string parseError;
  if (!parseJson(buffer.str(), document, &parseError)) {
    if (error) *error = parseError;
    return false;
  }
  if (document["format"].str() != "astraforge-project") {
    if (error) *error = "not an AstraForge project";
    return false;
  }
  out.name = document["name"].str();
  out.templateId = document["template"].str();
  out.path = fs::path(path).parent_path().string();
  out.modified = document["modified"].str();
  if (out.name.empty()) out.name = fs::path(path).parent_path().filename().string();
  return true;
}

namespace {

std::string templateScript(const std::string& templateId) {
  if (templateId == "physics") {
    return "// AstraScript — runs every frame while this project is open.\n"
           "// The launcher created this file; edit it and press any key to reload.\n"
           "\n"
           "fn update(dt) {\n"
           "  set_rotation_y(\"Ball 1\", time * 0.9);\n"
           "  set_rotation_y(\"Ball 2\", time * -1.2);\n"
           "  set_position(\"Ball 3\", -1.2, 0.4 + sin(time) * 0.2, 0);\n"
           "}\n";
  }
  if (templateId == "empty") {
    return "// AstraScript — a fresh scene with one node called \"Deck\".\n"
           "// Add nodes in C++ (astra/scene.hpp) or move the ones you have here.\n"
           "\n"
           "let angle = 0;\n"
           "\n"
           "fn update(dt) {\n"
           "  angle = angle + dt * 0.4;\n"
           "  set_rotation_y(\"Deck\", angle);\n"
           "}\n";
  }
  return "// AstraScript — the scene-3d starter script.\n"
         "// update(dt) runs at 60 Hz with dt in seconds; time is the total runtime.\n"
         "\n"
         "let spin = 0;\n"
         "let bob = 0;\n"
         "\n"
         "fn update(dt) {\n"
         "  spin = spin + dt * 0.9;\n"
         "  bob = bob + dt * 2.2;\n"
         "  set_position(\"Hero Sphere\", 0, 1.05 + sin(bob) * 0.3, 0);\n"
         "  set_rotation_y(\"Crates\", spin);\n"
         "  set_scale(\"Energy Core\", 1 + sin(bob * 1.3) * 0.15);\n"
         "}\n";
}

}  // namespace

bool createProject(LauncherState& state, const std::string& name, const std::string& templateId,
                   std::string* error) {
  if (!isValidProjectName(name)) {
    if (error) *error = "project names use letters, digits, spaces, '-' and '_'";
    return false;
  }
  std::error_code code;
  const fs::path root = state.projectsRoot;
  const fs::path directory = root / name;
  if (fs::exists(directory, code)) {
    if (error) *error = "a project with that name already exists";
    return false;
  }
  fs::create_directories(directory, code);
  if (code) {
    if (error) *error = "cannot create " + directory.string();
    return false;
  }
  const std::string stamp = timestampNow(true);
  const std::string manifest =
      "{\n"
      "  \"format\": \"astraforge-project\",\n"
      "  \"version\": 1,\n"
      "  \"name\": \"" + name + "\",\n"
      "  \"template\": \"" + templateId + "\",\n"
      "  \"engine\": \"AstraForge Native\",\n"
      "  \"created\": \"" + timestampNow(false) + "\",\n"
      "  \"modified\": \"" + stamp + "\"\n"
      "}\n";
  {
    std::ofstream stream(directory / "project.astra");
    if (!stream) {
      if (error) *error = "cannot write the project manifest";
      return false;
    }
    stream << manifest;
  }
  {
    std::error_code scriptCode;
    fs::create_directories(directory / "scripts", scriptCode);
    std::ofstream stream(directory / "scripts" / "main.astra");
    if (stream) stream << templateScript(templateId);
  }
  {
    std::ofstream stream(directory / "README.md");
    if (stream) {
      stream << "# " << name << "\n\nCreated with the AstraForge native engine (template: " << templateId
             << ").\n\nOpen it from the AstraForge launcher, or run it from the command line:\n\n```\n"
                "astraforge --template "
             << templateId << " --script scripts/main.astra --width 1600 --height 900 --out frame.png\n```\n"
             << "\nThe project script lives in `scripts/main.astra` and runs every frame "
                "(`fn update(dt)`), see `docs/scripting.md`.\n";
    }
  }
  refreshProjects(state);
  state.selectedProject = 0;
  state.status = "CREATED " + name;
  return true;
}

LauncherLayout launcherLayout(int width, int height) {
  LauncherLayout layout;
  layout.width = width;
  layout.height = height;
  const int margin = 48;
  const int gap = 20;
  const int cardWidth = (width - margin * 2 - gap * 2) / 3;
  layout.topBar = {0, 0, width, 72};
  layout.hero = {margin, 100, width - margin * 2, 104};
  for (int i = 0; i < 3; i++) {
    layout.templates[i] = {margin + i * (cardWidth + gap), 228, cardWidth, 178};
  }
  layout.projectsPanel = {margin, 430, width - margin * 2 - 420, height - 430 - 74};
  layout.newProjectPanel = {width - margin - 400, 430, 400, height - 430 - 74};
  layout.nameField = {width - margin - 376, 430 + 96, 352, 40};
  layout.createButton = {width - margin - 376, 430 + 168, 352, 44};
  for (int i = 0; i < 5; i++) {
    layout.projectRows[i] = {margin + 16, 490 + i * 32, layout.projectsPanel.w - 32, 28};
  }
  layout.footer = {0, height - 52, width, 52};
  return layout;
}

LauncherHit launcherHitTest(const LauncherLayout& layout, int x, int y) {
  for (int i = 0; i < 3; i++) {
    if (layout.templates[i].contains(x, y)) {
      return i == 0 ? LauncherHit::Template0 : (i == 1 ? LauncherHit::Template1 : LauncherHit::Template2);
    }
  }
  for (int i = 0; i < 5; i++) {
    if (layout.projectRows[i].contains(x, y)) {
      switch (i) {
        case 0: return LauncherHit::ProjectRow0;
        default: return LauncherHit::None;
      }
    }
  }
  if (layout.createButton.contains(x, y)) return LauncherHit::CreateButton;
  return LauncherHit::None;
}

void drawLauncher(Canvas& canvas, const LauncherState& state, const Image* emblem) {
  Painter p{canvas, 2};
  const LauncherLayout layout = launcherLayout(1280, 720);

  // --- Background ---------------------------------------------------------
  canvas.verticalGradient({0, 0, canvas.width, canvas.height}, kBackgroundTop, kBackgroundBottom);
  canvas.glow(p.s(1080), p.s(-40), p.s(560), {70, 40, 150}, 0.55f);
  canvas.glow(p.s(120), p.s(760), p.s(520), {20, 70, 120}, 0.45f);
  for (int x = 0; x < 1280; x += 64) {
    canvas.drawLine(p.s(x), p.s(72), p.s(x), p.s(720), kText, 0.025f, 1);
  }
  for (int y = 72; y < 720; y += 64) {
    canvas.drawLine(0, p.s(y), canvas.width, p.s(y), kText, 0.025f, 1);
  }

  // --- Top bar ------------------------------------------------------------
  canvas.fillRect(p.r(0, 0, 1280, 72), {10, 13, 24}, 0.85f);
  if (emblem && !emblem->empty()) {
    canvas.blitImage(*emblem, p.r(26, 14, 44, 44), 1.0f);
  } else {
    canvas.fillRoundedRect(p.r(26, 14, 44, 44), p.s(10), kAccent, 0.85f);
  }
  p.text(84, 22, "ASTRAFORGE", kText, 2);
  p.text(84 + p.textWidth("ASTRAFORGE", 2) + 10, 22, "ENGINE", kAccent, 2);
  p.text(84, 46, "NATIVE C++ | NO DEPENDENCIES", kDim, 1);

  const std::string version = "V1.3.0";
  const int versionWidth = p.textWidth(version, 1);
  p.text(1280 - 32 - versionWidth, 22, version, kMuted, 1);
  p.text(1280 - 32 - versionWidth - 96, 22, "LAUNCHER", kCyan, 1);
  canvas.drawLine(0, p.s(71), canvas.width, p.s(71), kBorder, 0.9f, 1);

  // --- Hero ---------------------------------------------------------------
  p.text(48, 96, "NATIVE ENGINE | PBR | GLTF 2.0 | SHADOWS | PHYSICS", kAccent, 1);
  p.text(48, 116, "BUILD WORLDS,", kText, 4);
  p.text(48, 152, "SHIP THEM.", kCyan, 4);
  p.text(48, 194, "PICK A TEMPLATE OR OPEN A PROJECT. EVERYTHING RENDERS FOR REAL.", kMuted, 1);

  // --- Template cards -----------------------------------------------------
  for (int i = 0; i < 3; i++) {
    const UiRect logical = layout.templates[i];
    const bool selected = i == state.selectedTemplate;
    drawPanel(canvas, p, logical, selected);
    if (selected) {
      canvas.strokeRoundedRect({p.s(logical.x), p.s(logical.y), p.s(logical.w), p.s(logical.h)}, p.s(14), kAccent, 2,
                               1.0f);
      canvas.fillRoundedRect({p.s(logical.x + 1), p.s(logical.y + 1), p.s(logical.w - 2), p.s(3)}, 0, kAccent, 0.9f);
    }
    const ProjectTemplate& projectTemplate = state.templates[static_cast<size_t>(i)];
    const UiRect iconBox{logical.x + 20, logical.y + 20, 56, 56};
    canvas.fillRoundedRect({p.s(iconBox.x), p.s(iconBox.y), p.s(iconBox.w), p.s(iconBox.h)}, p.s(12), kDark, 0.9f);
    const UiColor iconColor = selected ? kAccent : kMuted;
    switch (projectTemplate.icon) {
      case 1: drawSphereIcon(canvas, {p.s(iconBox.x), p.s(iconBox.y), p.s(iconBox.w), p.s(iconBox.h)}, iconColor, p.scale); break;
      case 2: drawPhysicsIcon(canvas, {p.s(iconBox.x), p.s(iconBox.y), p.s(iconBox.w), p.s(iconBox.h)}, iconColor, p.scale); break;
      default: drawCubeIcon(canvas, {p.s(iconBox.x), p.s(iconBox.y), p.s(iconBox.w), p.s(iconBox.h)}, iconColor, p.scale); break;
    }
    p.text(logical.x + 20, logical.y + 92, projectTemplate.title, kText, 2);
    p.text(logical.x + 20, logical.y + 116, projectTemplate.subtitle, selected ? kAccent : kDim, 1);
    // Two-line description wrapped at the card width.
    const std::string& description = projectTemplate.description;
    std::string first;
    std::string second;
    const size_t maxChars = static_cast<size_t>((logical.w - 40) / 6);
    size_t breakAt = 0;
    while (breakAt < description.size() && breakAt <= maxChars) breakAt++;
    while (breakAt > 0 && breakAt < description.size() && description[breakAt] != ' ') breakAt--;
    if (breakAt == 0 || breakAt >= description.size()) {
      first = description;
    } else {
      first = description.substr(0, breakAt);
      second = description.substr(std::min(description.size(), breakAt + 1));
      if (second.size() > maxChars) second = second.substr(0, maxChars);
    }
    p.text(logical.x + 20, logical.y + 136, first, kMuted, 1);
    p.text(logical.x + 20, logical.y + 150, second, kMuted, 1);
    if (selected) {
      const std::string tag = "SELECTED";
      p.text(logical.x + logical.w - 20 - p.textWidth(tag, 1), logical.y + 24, tag, kAccent, 1);
    }
  }

  // --- Projects panel -----------------------------------------------------
  drawPanel(canvas, p, layout.projectsPanel);
  p.text(layout.projectsPanel.x + 20, layout.projectsPanel.y + 18, "PROJECTS", kText, 2);
  const std::string count = std::to_string(state.projects.size()) + " ON DISK";
  p.text(layout.projectsPanel.x + layout.projectsPanel.w - 20 - p.textWidth(count, 1), layout.projectsPanel.y + 24,
         count, kDim, 1);
  if (state.projects.empty()) {
    p.text(layout.projectsPanel.x + 20, layout.projectsPanel.y + 70, "NO PROJECTS YET.", kMuted, 2);
    p.text(layout.projectsPanel.x + 20, layout.projectsPanel.y + 96, "NAME A PROJECT ON THE RIGHT AND PRESS ENTER.",
           kDim, 1);
    p.text(layout.projectsPanel.x + 20, layout.projectsPanel.y + 112, state.projectsRoot, kDim, 1, 0.7f);
  } else {
    for (int i = 0; i < 5 && i < static_cast<int>(state.projects.size()); i++) {
      const ProjectEntry& project = state.projects[static_cast<size_t>(i)];
      const UiRect row = layout.projectRows[i];
      const bool selected = i == state.selectedProject;
      if (selected) {
        canvas.fillRoundedRect({p.s(row.x), p.s(row.y), p.s(row.w), p.s(row.h)}, p.s(8), kAccent, 0.16f);
        canvas.fillRect({p.s(row.x), p.s(row.y + 4), p.s(3), p.s(row.h - 8)}, kAccent, 0.95f);
      }
      p.text(row.x + 12, row.y + 6, project.name, selected ? kText : kMuted, 2);
      const std::string meta = project.templateId + " | " + project.modified;
      p.text(row.x + row.w - 12 - p.textWidth(meta, 1), row.y + 10, meta, kDim, 1);
    }
  }

  // --- New project panel --------------------------------------------------
  drawPanel(canvas, p, layout.newProjectPanel);
  p.text(layout.newProjectPanel.x + 20, layout.newProjectPanel.y + 18, "NEW PROJECT", kText, 2);
  p.text(layout.newProjectPanel.x + 20, layout.newProjectPanel.y + 56, "PROJECT NAME", kDim, 1);
  canvas.fillRoundedRect(
      {p.s(layout.nameField.x), p.s(layout.nameField.y), p.s(layout.nameField.w), p.s(layout.nameField.h)}, p.s(8),
      kDark, 1.0f);
  canvas.strokeRoundedRect(
      {p.s(layout.nameField.x), p.s(layout.nameField.y), p.s(layout.nameField.w), p.s(layout.nameField.h)}, p.s(8),
      state.focusName ? kAccent : kBorder, state.focusName ? 2 : 1, 1.0f);
  p.text(layout.nameField.x + 12, layout.nameField.y + 12, state.projectName, kText, 2);
  const int caretX = layout.nameField.x + 12 + p.textWidth(state.projectName, 2) + 4;
  canvas.fillRect({p.s(caretX), p.s(layout.nameField.y + 10), p.s(2), p.s(20)}, kAccent, 0.95f);

  const std::string templateTitle =
      state.templates[static_cast<size_t>(std::max(0, std::min(state.selectedTemplate, 2)))].title;
  p.text(layout.newProjectPanel.x + 20, layout.newProjectPanel.y + 146, "TEMPLATE", kDim, 1);
  p.text(layout.newProjectPanel.x + layout.newProjectPanel.w - 20 - p.textWidth(templateTitle, 1),
         layout.newProjectPanel.y + 146, templateTitle, kAccent, 1);

  canvas.fillRoundedRect(
      {p.s(layout.createButton.x), p.s(layout.createButton.y), p.s(layout.createButton.w), p.s(layout.createButton.h)},
      p.s(8), kAccentDeep, 1.0f);
  canvas.horizontalGradient({p.s(layout.createButton.x), p.s(layout.createButton.y), p.s(layout.createButton.w / 2),
                             p.s(layout.createButton.h)},
                            kAccent, kAccentDeep);
  canvas.drawTextCentered({p.s(layout.createButton.x), p.s(layout.createButton.y), p.s(layout.createButton.w),
                           p.s(layout.createButton.h)},
                          "CREATE PROJECT", kText, 2 * p.scale, p.scale);

  // --- Footer -------------------------------------------------------------
  canvas.fillRect(p.r(0, layout.footer.y, 1280, 52), {9, 12, 22}, 0.9f);
  canvas.drawLine(0, p.s(layout.footer.y), canvas.width, p.s(layout.footer.y), kBorder, 0.8f, 1);
  p.text(48, layout.footer.y + 20, "ARROWS SELECT   ENTER CREATE OR OPEN   TAB NAME   ESC QUIT", kDim, 1);
  p.text(560, layout.footer.y + 20, state.status.substr(0, 46), kCyan, 1, 0.9f);
  const std::string license = "ASTRAFORGE CUSTOM LICENSE";
  p.text(1280 - 48 - p.textWidth(license, 1), layout.footer.y + 20, license, kDim, 1);
}

}  // namespace astra
