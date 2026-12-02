// AstraForge native — project launcher (home screen) model, layout and painting.
//
// The launcher is real functionality, not a mock-up: it scans a projects folder,
// creates project folders with a `project.astra` manifest from templates, and paints
// the home screen with the engine's own software canvas. The Win32 launcher blits the
// same canvas; CI renders it to PNG and asserts the pixels.
#pragma once

#include <string>
#include <vector>

#include "astra/ui.hpp"

namespace astra {

struct ProjectTemplate {
  std::string id;           // "empty" | "scene-3d" | "physics"
  std::string title;        // "3D SCENE"
  std::string subtitle;     // "MODELS · PBR · SHADOWS"
  std::string description;  // two short lines of copy
  int icon = 0;             // 0 cube, 1 sphere, 2 physics
};

struct ProjectEntry {
  std::string name;
  std::string path;
  std::string templateId;
  std::string modified;  // "2026-12-02 14:08"
};

struct LauncherLayout {
  int width = 1280;
  int height = 720;
  UiRect topBar;
  UiRect hero;
  UiRect templates[3];
  UiRect projectsPanel;
  UiRect projectRows[5];
  UiRect newProjectPanel;
  UiRect nameField;
  UiRect createButton;
  UiRect footer;
};

enum class LauncherHit { None, Template0, Template1, Template2, ProjectRow0, CreateButton, OpenButton };

struct LauncherState {
  std::string projectsRoot;
  std::vector<ProjectTemplate> templates;
  std::vector<ProjectEntry> projects;
  int selectedTemplate = 1;
  int selectedProject = 0;
  std::string projectName = "MY FIRST WORLD";
  std::string status = "READY";
  bool focusName = false;
};

/** Default templates shipped with the engine. */
std::vector<ProjectTemplate> defaultTemplates();

/** `~/AstraForge Projects` on Windows (USERPROFILE), `$HOME/AstraForge Projects` elsewhere. */
std::string defaultProjectsRoot();

LauncherState makeLauncherState(const std::string& projectsRoot);
/** Re-scans `state.projectsRoot` for folders containing a `project.astra` manifest. */
void refreshProjects(LauncherState& state);

/** Creates `<root>/<name>/project.astra` (+ README). Returns false with a message on failure. */
bool createProject(LauncherState& state, const std::string& name, const std::string& templateId,
                   std::string* error);

/** Reads a project manifest; returns false when the file is missing or malformed. */
bool readProjectManifest(const std::string& path, ProjectEntry& out, std::string* error = nullptr);

LauncherLayout launcherLayout(int width, int height);
LauncherHit launcherHitTest(const LauncherLayout& layout, int x, int y);

/** Paints the home screen into `canvas` (draw at 2x and downsample for anti-aliasing). */
void drawLauncher(Canvas& canvas, const LauncherState& state, const Image* emblem = nullptr);

}  // namespace astra
