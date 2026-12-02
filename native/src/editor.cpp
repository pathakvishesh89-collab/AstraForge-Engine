#include "astra/editor.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <functional>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <map>
#include <sstream>

#include "astra/json.hpp"

namespace astra {
namespace fs = std::filesystem;

// ---------------------------------------------------------------------------
// Palette + small painting helpers
// ---------------------------------------------------------------------------
namespace {

const UiColor kBase = rgb(22, 25, 32);
const UiColor kPanel = rgb(31, 35, 44);
const UiColor kPanelAlt = rgb(27, 31, 39);
const UiColor kToolbar = rgb(38, 43, 54);
const UiColor kLine = rgb(52, 59, 72);
const UiColor kText = rgb(225, 232, 242);
const UiColor kDim = rgb(148, 159, 178);
const UiColor kFaint = rgb(96, 106, 124);
const UiColor kAccent = rgb(76, 145, 199);
const UiColor kAccentSoft = rgb(45, 78, 108);
const UiColor kPlayGreen = rgb(112, 190, 128);
const UiColor kAmber = rgb(226, 168, 74);
const UiColor kDanger = rgb(206, 96, 96);
const UiColor kAxisX = rgb(228, 104, 104);
const UiColor kAxisY = rgb(122, 200, 126);
const UiColor kAxisZ = rgb(98, 154, 232);
constexpr const char* kEditorVersion = "1.6.0";

struct Painter {
  Canvas& canvas;
  int scale = 1;

  int s(int value) const { return value * scale; }
  UiRect r(int x, int y, int w, int h) const { return {s(x), s(y), s(w), s(h)}; }
  void text(int x, int y, const std::string& value, UiColor color, int textScale = 1, float alpha = 1.0f) const {
    canvas.drawText(s(x), s(y), value, color, textScale * scale, 1, alpha);
  }
  int textWidth(const std::string& value, int textScale = 1) const {
    return canvas.textWidth(value, textScale * scale, 1) / scale;
  }
  void panel(UiRect rect, UiColor fill, int radius = 0) const {
    if (radius <= 0) {
      canvas.fillRect(r(rect.x, rect.y, rect.w, rect.h), fill);
    } else {
      canvas.fillRoundedRect(r(rect.x, rect.y, rect.w, rect.h), s(radius), fill);
    }
  }
  void border(UiRect rect, UiColor color, int radius = 0) const {
    if (radius <= 0) {
      canvas.fillRect(r(rect.x, rect.y, rect.w, 1), color);
      canvas.fillRect(r(rect.x, rect.y + rect.h - 1, rect.w, 1), color);
      canvas.fillRect(r(rect.x, rect.y, 1, rect.h), color);
      canvas.fillRect(r(rect.x + rect.w - 1, rect.y, 1, rect.h), color);
    } else {
      canvas.strokeRoundedRect(r(rect.x, rect.y, rect.w, rect.h), s(radius), color, std::max(1, s(1)));
    }
  }
};

float degreesOf(float radians) { return radians * (180.0f / 3.14159265358979323846f); }

std::string formatFloat(float value, int decimals = 2) {
  char buffer[64];
  std::snprintf(buffer, sizeof(buffer), "%.*f", decimals, static_cast<double>(value));
  return buffer;
}

std::string uppercase(std::string value) {
  for (char& c : value) c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
  return value;
}

// ---------------------------------------------------------------------------
// Scene construction, serialisation
// ---------------------------------------------------------------------------
int meshForPrimitive(Scene& scene, std::map<std::string, int>& cache, const std::string& primitive) {
  if (primitive.empty()) return -1;
  const auto found = cache.find(primitive);
  if (found != cache.end()) return found->second;
  Mesh mesh;
  if (primitive == "cube") {
    mesh = makeCube(1.0f);
  } else if (primitive == "sphere") {
    mesh = makeSphere(1.0f, 48, 24);
  } else if (primitive == "plane") {
    mesh = makePlane(400.0f, 400.0f, 60);
  } else if (primitive == "torus") {
    mesh = makeTorus(1.0f, 0.32f, 48, 20);
  } else if (primitive == "cylinder") {
    mesh = makeCylinder(0.55f, 1.9f, 40);
  } else {
    return -1;
  }
  const int index = scene.addMesh(std::move(mesh));
  cache[primitive] = index;
  return index;
}

void writeVec3(std::ostringstream& out, const Vec3& value) {
  out << "[" << value.x << ", " << value.y << ", " << value.z << "]";
}

void writeNodeJson(std::ostringstream& out, const Node& node, int indent) {
  const std::string pad(static_cast<size_t>(indent), ' ');
  out << pad << "{\n";
  out << pad << "  \"name\": \"" << node.name << "\",\n";
  out << pad << "  \"primitive\": \"" << node.primitive << "\",\n";
  out << pad << "  \"material\": " << node.material << ",\n";
  out << pad << "  \"position\": ";
  writeVec3(out, node.transform.position);
  out << ",\n" << pad << "  \"rotation\": [" << node.transform.rotation.x << ", " << node.transform.rotation.y << ", "
      << node.transform.rotation.z << ", " << node.transform.rotation.w << "],\n";
  out << pad << "  \"scale\": ";
  writeVec3(out, node.transform.scale);
  out << ",\n";
  if (node.children.empty()) {
    out << pad << "  \"children\": []\n";
  } else {
    out << pad << "  \"children\": [\n";
    for (size_t i = 0; i < node.children.size(); i++) {
      writeNodeJson(out, node.children[i], indent + 4);
      out << (i + 1 < node.children.size() ? ",\n" : "\n");
    }
    out << pad << "  ]\n";
  }
  out << pad << "}";
}

Vec3 readVec3Value(const JsonValue& value, const Vec3& fallback) {
  if (!value.isArray() || value.size() != 3) return fallback;
  return Vec3{static_cast<float>(value.at(0).num(fallback.x)), static_cast<float>(value.at(1).num(fallback.y)),
              static_cast<float>(value.at(2).num(fallback.z))};
}

void buildStarterScene(EditorState& state) {
  Scene& scene = state.scene;
  scene.name = state.projectName;

  Material deckMaterial{"Deck", Vec3{0.24f, 0.26f, 0.31f}, 0.05f, 0.62f};
  deckMaterial.checkerScale = 0.5f;
  const int deck = scene.addMaterial(deckMaterial);
  const int steel = scene.addMaterial(Material{"Brushed Steel", Vec3{0.78f, 0.80f, 0.86f}, 0.65f, 0.32f});
  const int gold = scene.addMaterial(Material{"Gold", Vec3{1.0f, 0.80f, 0.38f}, 1.0f, 0.22f});
  const int ember = scene.addMaterial(
      Material{"Energy Core", Vec3{0.10f, 0.11f, 0.13f}, 0.1f, 0.35f, Vec3{1.0f, 0.44f, 0.10f}, 3.4f});

  std::map<std::string, int> cache;
  const int planeMesh = meshForPrimitive(scene, cache, "plane");
  const int sphereMesh = meshForPrimitive(scene, cache, "sphere");
  const int torusMesh = meshForPrimitive(scene, cache, "torus");
  const int cylinderMesh = meshForPrimitive(scene, cache, "cylinder");
  const int cubeMesh = meshForPrimitive(scene, cache, "cube");

  Node& ground = scene.addRoot("Ground");
  ground.mesh = planeMesh;
  ground.material = deck;
  ground.primitive = "plane";

  Node& player = scene.addRoot("Player");
  player.mesh = sphereMesh;
  player.material = steel;
  player.primitive = "sphere";
  player.transform.position = Vec3{0.0f, 1.0f, 0.0f};

  Node& ring = scene.addRoot("Ring");
  ring.mesh = torusMesh;
  ring.material = gold;
  ring.primitive = "torus";
  ring.transform.position = Vec3{-2.6f, 1.1f, 0.4f};
  ring.transform.rotation = Quat::euler(radians(58.0f), radians(18.0f), 0.0f);
  ring.transform.scale = Vec3{0.75f, 0.75f, 0.75f};

  Node& core = scene.addRoot("Core");
  core.mesh = cylinderMesh;
  core.material = ember;
  core.primitive = "cylinder";
  core.transform.position = Vec3{2.4f, 0.95f, -0.9f};

  Node& crates = scene.addRoot("Crates");
  crates.primitive = "empty";
  for (int i = 0; i < 4; i++) {
    Node box;
    box.name = "Crate" + std::to_string(i + 1);
    box.mesh = cubeMesh;
    box.material = i % 2 == 0 ? deck : steel;
    box.primitive = "cube";
    const float angle = static_cast<float>(i) * 1.15f;
    box.transform.position = Vec3{std::cos(angle) * 3.1f, 0.42f, std::sin(angle) * 3.1f - 1.2f};
    box.transform.rotation = Quat::axisAngle({0, 1, 0}, angle);
    box.transform.scale = Vec3{0.8f, 0.8f, 0.8f};
    crates.children.push_back(box);
  }

  scene.sun.direction = normalize(Vec3{0.52f, -0.34f, 0.78f});
  scene.sun.color = Vec3{1.0f, 0.86f, 0.68f};
  scene.sun.intensity = 3.1f;
  scene.sky.zenith = Vec3{0.085f, 0.125f, 0.22f};
  scene.sky.horizon = Vec3{0.62f, 0.67f, 0.74f};
  scene.sky.ground = Vec3{0.09f, 0.095f, 0.11f};
  scene.sky.sunGlow = 1.35f;
  scene.fog.enabled = true;
  scene.fog.color = Vec3{0.5f, 0.55f, 0.63f};
  scene.fog.density = 0.014f;
  scene.post.exposure = 1.0f;
}

Vec3 eulerFromQuat(const Quat& q) {
  // Matches Quat::euler(pitch, yaw, roll) = Rq_y * Rq_x * Rq_z.
  const float xx = q.x * q.x, yy = q.y * q.y, zz = q.z * q.z;
  const float xy = q.x * q.y, xz = q.x * q.z, yz = q.y * q.z;
  const float wx = q.w * q.x, wy = q.w * q.y, wz = q.w * q.z;
  const float m02 = 2.0f * (xz + wy);
  const float m10 = 2.0f * (xy + wz);
  const float m11 = 1.0f - 2.0f * (xx + zz);
  const float m12 = 2.0f * (yz - wx);
  const float m20 = 2.0f * (xz - wy);
  const float m21 = 2.0f * (yz + wx);
  const float m22 = 1.0f - 2.0f * (xx + yy);
  const float pitch = std::asin(std::clamp(-m12, -1.0f, 1.0f));
  const float yaw = std::atan2(m02, m22);
  const float roll = std::atan2(m10, m11);
  return Vec3{pitch, yaw, roll};
}

bool worldPositionOf(const std::vector<Node>& nodes, int target, int& counter, const Mat4& parent, Vec3& out) {
  for (const Node& node : nodes) {
    if (counter == target) {
      const Vec4 world = parent * Vec4(node.transform.position, 1.0f);
      out = Vec3{world.x, world.y, world.z};
      return true;
    }
    counter++;
    const Mat4 world = parent * Mat4::trs(node.transform.position, node.transform.rotation, node.transform.scale);
    if (worldPositionOf(node.children, target, counter, world, out)) return true;
  }
  return false;
}

}  // namespace

// ---------------------------------------------------------------------------
// State, tree, inspector
// ---------------------------------------------------------------------------
const char* nodeKindName(NodeKind kind) {
  switch (kind) {
    case NodeKind::Cube: return "Cube";
    case NodeKind::Sphere: return "Sphere";
    case NodeKind::Plane: return "Plane";
    case NodeKind::Torus: return "Torus";
    case NodeKind::Cylinder: return "Cylinder";
    case NodeKind::Empty: return "Node3D";
  }
  return "Node3D";
}

const char* nodeKindPrimitive(NodeKind kind) {
  switch (kind) {
    case NodeKind::Cube: return "cube";
    case NodeKind::Sphere: return "sphere";
    case NodeKind::Plane: return "plane";
    case NodeKind::Torus: return "torus";
    case NodeKind::Cylinder: return "cylinder";
    case NodeKind::Empty: return "empty";
  }
  return "empty";
}

std::string editorScenePath(const std::string& projectDir) { return (fs::path(projectDir) / "scenes" / "main.astra.scene").string(); }
std::string editorScriptPath(const std::string& projectDir) { return (fs::path(projectDir) / "scripts" / "main.astra").string(); }

EditorState makeEditorState(const std::string& projectDir) {
  EditorState state;
  state.projectDir = projectDir;
  state.projectName = fs::path(projectDir).filename().string();
  if (state.projectName.empty()) state.projectName = "Untitled";
  state.sceneFile = editorScenePath(projectDir);
  state.scriptFile = editorScriptPath(projectDir);

  std::string error;
  if (!loadScene(state, &error)) {
    buildStarterScene(state);
    logLine(state, "Created a starter scene for " + state.projectName);
  } else {
    logLine(state, "Opened scene " + state.sceneFile);
  }
  state.dirty = false;
  state.status = "READY";
  resetCamera(state);
  logLine(state, "Editor ready — AstraForge (AstraScript runtime)");
  return state;
}

std::vector<EditorNodeRow> flattenScene(const Scene& scene) {
  std::vector<EditorNodeRow> rows;
  int flat = 0;
  std::function<void(const Node&, int)> walk = [&](const Node& node, int depth) {
    EditorNodeRow row;
    row.depth = depth;
    row.name = node.name;
    row.flatIndex = flat++;
    row.mesh = node.mesh;
    rows.push_back(row);
    for (const Node& child : node.children) walk(child, depth + 1);
  };
  for (const Node& node : scene.roots) walk(node, 0);
  return rows;
}

namespace {

Node* nodeByFlatIndex(std::vector<Node>& nodes, int& counter, int target) {
  for (Node& node : nodes) {
    if (counter == target) return &node;
    counter++;
    if (Node* found = nodeByFlatIndex(node.children, counter, target)) return found;
  }
  return nullptr;
}

}  // namespace

Node* selectedNode(EditorState& state) {
  int counter = 0;
  return nodeByFlatIndex(state.scene.roots, counter, state.selected);
}

const Node* selectedNode(const EditorState& state) {
  int counter = 0;
  return nodeByFlatIndex(const_cast<std::vector<Node>&>(state.scene.roots), counter, state.selected);
}

bool selectNode(EditorState& state, int flatIndex) {
  const auto rows = flattenScene(state.scene);
  if (flatIndex < 0 || flatIndex >= static_cast<int>(rows.size())) return false;
  state.selected = flatIndex;
  state.status = "SELECTED " + rows[static_cast<size_t>(flatIndex)].name;
  return true;
}

bool selectNodeByName(EditorState& state, const std::string& name) {
  const auto rows = flattenScene(state.scene);
  for (const EditorNodeRow& row : rows) {
    if (row.name == name) return selectNode(state, row.flatIndex);
  }
  return false;
}

int addNodeNamed(EditorState& state, NodeKind kind, const std::string& name) {
  std::map<std::string, int> cache;
  if (!state.scene.meshes.empty()) {
    // Reuse the meshes already in the scene when they match the primitive.
    for (const auto& entry : state.scene.roots) (void)entry;
  }
  const std::string primitive = nodeKindPrimitive(kind);
  const int mesh = meshForPrimitive(state.scene, cache, primitive == "empty" ? "" : primitive);

  pushUndo(state, "add " + name);
  Node node;
  node.name = name;
  node.mesh = mesh;
  node.material = state.scene.materials.empty() ? -1 : 0;
  node.primitive = primitive;
  node.transform.position = Vec3{0.0f, kind == NodeKind::Plane ? 0.0f : 1.0f, 0.0f};

  Node* parent = selectedNode(state);
  if (parent && parent->mesh >= 0) {
    // Adding under a mesh is legal but confusing; put the new node beside it instead.
    parent = nullptr;
  }
  if (parent) {
    parent->children.push_back(std::move(node));
  } else {
    state.scene.roots.push_back(std::move(node));
  }
  state.dirty = true;

  const auto rows = flattenScene(state.scene);
  for (const EditorNodeRow& row : rows) {
    if (row.name == name) {
      state.selected = row.flatIndex;
      state.status = "ADDED " + name;
      logLine(state, "Added node " + name + " (" + primitive + ")");
      return row.flatIndex;
    }
  }
  return -1;
}

int addNode(EditorState& state, NodeKind kind) {
  const std::string base = nodeKindName(kind);
  int suffix = 1;
  const auto rows = flattenScene(state.scene);
  auto taken = [&](const std::string& candidate) {
    for (const EditorNodeRow& row : rows) {
      if (row.name == candidate) return true;
    }
    return false;
  };
  std::string name = base;
  while (taken(name)) name = base + std::to_string(++suffix);
  return addNodeNamed(state, kind, name);
}

bool deleteSelected(EditorState& state) {
  int counter = 0;
  std::function<bool(std::vector<Node>&)> erase = [&](std::vector<Node>& nodes) {
    for (size_t i = 0; i < nodes.size(); i++) {
      if (counter == state.selected) {
        pushUndo(state, "delete " + nodes[i].name);
        logLine(state, "Deleted node " + nodes[i].name);
        nodes.erase(nodes.begin() + static_cast<long>(i));
        state.dirty = true;
        state.selected = std::max(0, state.selected - 1);
        state.status = "DELETED";
        return true;
      }
      counter++;
      if (erase(nodes[i].children)) return true;
    }
    return false;
  };
  if (state.scene.roots.empty()) return false;
  return erase(state.scene.roots);
}

bool nudgeField(EditorState& state, int field, float delta) {
  Node* node = selectedNode(state);
  if (!node || field < 0 || field > 8) return false;
  pushUndo(state, "inspector edit");
  Transform& transform = node->transform;
  if (field < 3) {
    float* axis = field == 0 ? &transform.position.x : (field == 1 ? &transform.position.y : &transform.position.z);
    *axis += delta;
  } else if (field < 6) {
    Vec3 euler = eulerFromQuat(transform.rotation);
    float* angle = field == 3 ? &euler.x : (field == 4 ? &euler.y : &euler.z);
    *angle += radians(delta);
    transform.rotation = Quat::euler(euler.x, euler.y, euler.z);
  } else {
    const int axisIndex = field - 6;
    float* axis = axisIndex == 0 ? &transform.scale.x : (axisIndex == 1 ? &transform.scale.y : &transform.scale.z);
    *axis = std::max(0.01f, *axis + delta);
  }
  state.dirty = true;
  state.status = "EDITED " + node->name;
  return true;
}

std::string fieldText(const EditorState& state, int field) {
  const Node* node = selectedNode(state);
  if (!node || field < 0 || field > 8) return "0.00";
  if (field < 3) {
    const float value = field == 0 ? node->transform.position.x
                                   : (field == 1 ? node->transform.position.y : node->transform.position.z);
    return formatFloat(value);
  }
  if (field < 6) {
    const Vec3 euler = eulerFromQuat(node->transform.rotation);
    const float value =
        field == 3 ? degreesOf(euler.x) : (field == 4 ? degreesOf(euler.y) : degreesOf(euler.z));
    return formatFloat(value, 1);
  }
  const int axis = field - 6;
  const float value =
      axis == 0 ? node->transform.scale.x : (axis == 1 ? node->transform.scale.y : node->transform.scale.z);
  return formatFloat(value);
}

void pushUndo(EditorState& state, const std::string& label) {
  EditorState::UndoEntry entry;
  entry.scene = state.scene;
  entry.selected = state.selected;
  entry.label = label;
  state.undoStack.push_back(std::move(entry));
  if (state.undoStack.size() > 40) state.undoStack.erase(state.undoStack.begin());
  state.redoStack.clear();
}

bool canUndo(const EditorState& state) { return !state.undoStack.empty(); }
bool canRedo(const EditorState& state) { return !state.redoStack.empty(); }

bool undoEdit(EditorState& state) {
  if (state.undoStack.empty()) {
    state.status = "NOTHING TO UNDO";
    return false;
  }
  EditorState::UndoEntry entry = std::move(state.undoStack.back());
  state.undoStack.pop_back();

  EditorState::UndoEntry redo;
  redo.scene = state.scene;
  redo.selected = state.selected;
  redo.label = entry.label;
  state.redoStack.push_back(std::move(redo));

  state.scene = std::move(entry.scene);
  state.selected = entry.selected;
  state.dirty = true;
  state.status = "UNDO " + entry.label;
  logLine(state, "Undo: " + entry.label);
  return true;
}

bool redoEdit(EditorState& state) {
  if (state.redoStack.empty()) {
    state.status = "NOTHING TO REDO";
    return false;
  }
  EditorState::UndoEntry entry = std::move(state.redoStack.back());
  state.redoStack.pop_back();

  EditorState::UndoEntry undo;
  undo.scene = state.scene;
  undo.selected = state.selected;
  undo.label = entry.label;
  state.undoStack.push_back(std::move(undo));

  state.scene = std::move(entry.scene);
  state.selected = entry.selected;
  state.dirty = true;
  state.status = "REDO " + entry.label;
  logLine(state, "Redo: " + entry.label);
  return true;
}

// ---------------------------------------------------------------------------
// Rename (inspector name field)
// ---------------------------------------------------------------------------
std::string nodeTypeLabel(const EditorState& state) {
  const Node* node = selectedNode(state);
  if (!node) return "NO SELECTION";
  if (node->primitive.empty() || node->primitive == "empty") return "Node3D";
  if (node->primitive == "cube") return "MeshInstance3D · BoxMesh";
  if (node->primitive == "sphere") return "MeshInstance3D · SphereMesh";
  if (node->primitive == "plane") return "MeshInstance3D · PlaneMesh";
  if (node->primitive == "torus") return "MeshInstance3D · TorusMesh";
  if (node->primitive == "cylinder") return "MeshInstance3D · CylinderMesh";
  return "MeshInstance3D · " + node->primitive;
}

bool renameSelected(EditorState& state, const std::string& name) {
  Node* node = selectedNode(state);
  if (!node) return false;
  std::string trimmed = name;
  while (!trimmed.empty() && trimmed.front() == ' ') trimmed.erase(trimmed.begin());
  while (!trimmed.empty() && trimmed.back() == ' ') trimmed.pop_back();
  if (trimmed.empty() || trimmed == node->name) return false;
  for (const EditorNodeRow& row : flattenScene(state.scene)) {
    if (row.name == trimmed) {
      state.status = "NAME ALREADY USED";
      logLine(state, "Rename failed: \"" + trimmed + "\" already exists");
      return false;
    }
  }
  pushUndo(state, "rename " + node->name);
  const std::string before = node->name;
  node->name = trimmed;
  state.dirty = true;
  state.status = "RENAMED";
  logLine(state, "Renamed " + before + " -> " + trimmed);
  return true;
}

void beginRename(EditorState& state) {
  const Node* node = selectedNode(state);
  if (!node) return;
  state.renaming = true;
  state.renameBuffer = node->name;
  state.status = "TYPING NAME";
}

void typeRename(EditorState& state, char character) {
  if (!state.renaming) return;
  if (state.renameBuffer.size() >= 32) return;
  const bool allowed = (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
                       (character >= '0' && character <= '9') || character == ' ' || character == '-' ||
                       character == '_';
  if (allowed) state.renameBuffer.push_back(character);
}

void backspaceRename(EditorState& state) {
  if (!state.renaming || state.renameBuffer.empty()) return;
  state.renameBuffer.pop_back();
}

bool commitRename(EditorState& state) {
  if (!state.renaming) return false;
  const std::string candidate = state.renameBuffer;
  state.renaming = false;
  state.renameBuffer.clear();
  return renameSelected(state, candidate);
}

void cancelRename(EditorState& state) {
  state.renaming = false;
  state.renameBuffer.clear();
  state.status = "READY";
}

void logLine(EditorState& state, const std::string& line) {
  state.log.push_back(line);
  if (state.log.size() > 200) state.log.erase(state.log.begin(), state.log.begin() + 60);
}

void resetCamera(EditorState& state) {
  state.yaw = 34.0f;
  state.pitch = 19.0f;
  state.distance = 11.0f;
  state.camera.target = Vec3{0.0f, 1.0f, 0.0f};
  orbitCamera(state.camera, state.yaw, state.pitch, state.distance);
}

// ---------------------------------------------------------------------------
// Play mode
// ---------------------------------------------------------------------------
void playScene(EditorState& state) {
  if (state.playing) {
    state.paused = !state.paused;
    state.status = state.paused ? "PAUSED" : "PLAYING";
    logLine(state, state.paused ? "Paused" : "Resumed");
    return;
  }
  state.gameplay.scene = &state.scene;
  state.gameplay.reset();
  state.gameplay.engine.setOutput([&state](const std::string& line) { logLine(state, "[script] " + line); });
  std::string error;
  state.scriptLoaded = false;
  state.scriptError.clear();
  if (fs::exists(state.scriptFile)) {
    if (state.gameplay.loadFile(state.scriptFile, &error) && state.gameplay.validate(&error)) {
      state.scriptLoaded = true;
      std::error_code stampCode;
      state.scriptStamp = fs::last_write_time(state.scriptFile, stampCode);
      state.hotReloadWatching = !stampCode;
      logLine(state, "Running " + state.scriptFile);
    } else {
      state.scriptError = error;
      logLine(state, "AstraScript error: " + error);
    }
  } else {
    logLine(state, "No script at " + state.scriptFile + " — playing the scene as-is");
  }
  state.playing = true;
  state.paused = false;
  state.playTime = 0.0;
  state.playFrames = 0;
  state.status = "PLAYING";
}

void pauseScene(EditorState& state) {
  if (!state.playing) {
    logLine(state, "Nothing is playing");
    return;
  }
  state.paused = !state.paused;
  state.status = state.paused ? "PAUSED" : "PLAYING";
  logLine(state, state.paused ? "Paused" : "Resumed");
}

void stopScene(EditorState& state) {
  if (!state.playing) {
    logLine(state, "Nothing is playing");
    return;
  }
  const double seconds = state.playTime;
  state.playing = false;
  state.paused = false;
  state.scriptLoaded = false;
  state.playTime = 0.0;
  state.playFrames = 0;
  state.status = "STOPPED";
  logLine(state, "Stopped after " + formatFloat(static_cast<float>(seconds)) + " s");
  std::string error;
  if (fs::exists(state.sceneFile) && !loadScene(state, &error)) logLine(state, "Could not restore scene: " + error);
}

bool scriptFileChanged(const EditorState& state) {
  if (!state.hotReloadWatching || state.scriptFile.empty()) return false;
  std::error_code code;
  if (!fs::exists(state.scriptFile, code)) return false;
  const auto stamp = fs::last_write_time(state.scriptFile, code);
  if (code) return false;
  return stamp != state.scriptStamp;
}

bool reloadScript(EditorState& state) {
  if (!state.playing) return false;
  std::string error;
  state.gameplay.scene = &state.scene;
  state.gameplay.reset();
  state.gameplay.engine.setOutput([&state](const std::string& line) { logLine(state, "[script] " + line); });
  const double keptTime = state.playTime;
  const long long keptFrames = state.playFrames;
  if (!state.gameplay.loadFile(state.scriptFile, &error) || !state.gameplay.validate(&error)) {
    state.scriptLoaded = false;
    state.scriptError = error;
    logLine(state, "Hot reload failed: " + error);
    state.status = "SCRIPT ERROR";
    return false;
  }
  state.gameplay.time = keptTime;
  state.gameplay.frame = keptFrames;
  state.playTime = keptTime;
  state.playFrames = keptFrames;
  state.scriptLoaded = true;
  state.scriptError.clear();
  state.hotReloadWatching = true;
  std::error_code code;
  state.scriptStamp = fs::last_write_time(state.scriptFile, code);
  state.status = "HOT RELOAD";
  logLine(state, "Hot reloaded " + state.scriptFile);
  return true;
}

void editorTick(EditorState& state, float dt) {
  if (!state.playing || state.paused) return;
  if (scriptFileChanged(state)) reloadScript(state);
  const float step = std::min(dt, 0.1f);
  state.playTime += step;
  state.playFrames++;
  if (state.scriptLoaded) {
    if (!state.gameplay.tick(step)) {
      logLine(state, "AstraScript runtime error: " + state.gameplay.lastError);
      state.playing = false;
      state.paused = false;
      state.scriptLoaded = false;
      state.status = "SCRIPT ERROR";
    }
  }
}

namespace {

bool projectToViewport(const EditorState& state, const EditorLayout& layout, const Vec3& world, int& sx, int& sy) {
  if (layout.viewport.w <= 0 || layout.viewport.h <= 0) return false;
  const float aspect = static_cast<float>(layout.viewport.w) / static_cast<float>(layout.viewport.h);
  const Mat4 vp = state.camera.projection(aspect) * state.camera.view();
  const Vec4 clip = vp * Vec4(world, 1.0f);
  if (clip.w <= 0.001f) return false;
  const float ndcX = clip.x / clip.w;
  const float ndcY = clip.y / clip.w;
  sx = layout.viewport.x + static_cast<int>((ndcX * 0.5f + 0.5f) * static_cast<float>(layout.viewport.w));
  sy = layout.viewport.y + static_cast<int>((1.0f - (ndcY * 0.5f + 0.5f)) * static_cast<float>(layout.viewport.h));
  return true;
}

float distanceToSegment(int px, int py, int x0, int y0, int x1, int y1) {
  const float dx = static_cast<float>(x1 - x0);
  const float dy = static_cast<float>(y1 - y0);
  const float lengthSquared = dx * dx + dy * dy;
  float t = 0.0f;
  if (lengthSquared > 0.0001f) {
    t = ((static_cast<float>(px - x0) * dx) + (static_cast<float>(py - y0) * dy)) / lengthSquared;
    t = std::clamp(t, 0.0f, 1.0f);
  }
  const float cx = static_cast<float>(x0) + dx * t;
  const float cy = static_cast<float>(y0) + dy * t;
  return std::sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
}

float* axisComponent(Transform& transform, int axis) {
  return axis == 0 ? &transform.position.x : (axis == 1 ? &transform.position.y : &transform.position.z);
}

}  // namespace

GizmoScreen gizmoScreen(const EditorState& state, const EditorLayout& layout) {
  GizmoScreen screen;
  const Node* node = selectedNode(state);
  if (!node || !state.showGizmo) return screen;
  Vec3 world = node->transform.position;
  int counter = 0;
  worldPositionOf(state.scene.roots, state.selected, counter, Mat4::identity(), world);
  if (!projectToViewport(state, layout, world, screen.x, screen.y)) return screen;
  screen.visible = true;

  const Vec3 axes[3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
  const float armLength = 0.85f;
  for (int i = 0; i < 3; i++) {
    int ex = screen.x;
    int ey = screen.y;
    if (projectToViewport(state, layout, world + axes[i] * armLength, ex, ey)) {
      screen.axisX[i] = ex;
      screen.axisY[i] = ey;
    } else {
      screen.axisX[i] = screen.x;
      screen.axisY[i] = screen.y;
    }
  }
  return screen;
}

bool gizmoDragging(const EditorState& state) { return state.dragAxis >= 0; }

bool beginGizmoDrag(EditorState& state, const EditorLayout& layout, int mouseX, int mouseY) {
  Node* node = selectedNode(state);
  if (!node || !layout.viewport.contains(mouseX, mouseY)) return false;
  const GizmoScreen screen = gizmoScreen(state, layout);
  if (!screen.visible) return false;

  int bestAxis = -1;
  float bestDistance = 18.0f;
  for (int axis = 0; axis < 3; axis++) {
    const float distance = distanceToSegment(mouseX, mouseY, screen.x, screen.y, screen.axisX[axis], screen.axisY[axis]);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestAxis = axis;
    }
  }
  if (bestAxis < 0) return false;

  const float dx = static_cast<float>(screen.axisX[bestAxis] - screen.x);
  const float dy = static_cast<float>(screen.axisY[bestAxis] - screen.y);
  const float length = std::sqrt(dx * dx + dy * dy);
  if (length < 4.0f) return false;

  pushUndo(state, "transform");
  state.dragAxis = bestAxis;
  state.dragStartX = mouseX;
  state.dragStartY = mouseY;
  state.dragScreenDirX = dx / length;
  state.dragScreenDirY = dy / length;
  state.dragPixelsPerUnit = length / 0.85f;
  if (state.tool == EditorTool::Rotate) {
    state.dragStartAngle = degreesOf(eulerFromQuat(node->transform.rotation).y);
  } else if (state.tool == EditorTool::Scale) {
    state.dragStartValue = *axisComponent(node->transform, bestAxis);
  } else {
    state.dragStartValue = *axisComponent(node->transform, bestAxis);
  }
  state.status = "DRAGGING";
  return true;
}

bool updateGizmoDrag(EditorState& state, const EditorLayout& layout, int mouseX, int mouseY) {
  (void)layout;
  if (state.dragAxis < 0) return false;
  Node* node = selectedNode(state);
  if (!node) return false;

  const float along = static_cast<float>(mouseX - state.dragStartX) * state.dragScreenDirX +
                      static_cast<float>(mouseY - state.dragStartY) * state.dragScreenDirY;
  if (state.tool == EditorTool::Rotate) {
    Vec3 euler = eulerFromQuat(node->transform.rotation);
    euler.y = radians(state.dragStartAngle + along * 0.6f);
    node->transform.rotation = Quat::euler(euler.x, euler.y, euler.z);
  } else if (state.tool == EditorTool::Scale) {
    const float factor = 1.0f + along / std::max(40.0f, state.dragPixelsPerUnit);
    const float value = std::max(0.05f, state.dragStartValue * factor);
    node->transform.scale = Vec3{value, value, value};
  } else {
    float* component = axisComponent(node->transform, state.dragAxis);
    *component = state.dragStartValue + along / std::max(6.0f, state.dragPixelsPerUnit);
  }
  state.dirty = true;
  return true;
}

bool endGizmoDrag(EditorState& state) {
  if (state.dragAxis < 0) return false;
  state.dragAxis = -1;
  state.status = "TRANSFORMED";
  logLine(state, "Transformed " + std::string(state.tool == EditorTool::Rotate   ? "rotation"
                                              : state.tool == EditorTool::Scale ? "scale"
                                                                                : "position"));
  return true;
}

void renderViewport(EditorState& state, Image& out, int width, int height, const RenderOptions& options) {
  if (width <= 0 || height <= 0) return;
  state.viewportWidth = width;
  state.viewportHeight = height;
  state.camera.target = Vec3{0.0f, 1.0f, 0.0f};
  orbitCamera(state.camera, state.yaw, state.pitch, state.distance);

  Framebuffer framebuffer;
  framebuffer.resize(width, height);
  const RenderStats stats = renderScene(state.scene, state.camera, framebuffer, options);
  const std::vector<uint8_t> ldr = resolveToLdr(framebuffer, state.scene.post);
  out.width = width;
  out.height = height;
  out.channels = 3;
  out.pixels = ldr;
  state.frameMs = stats.milliseconds;
}

// ---------------------------------------------------------------------------
// Scene files
// ---------------------------------------------------------------------------
bool saveScene(EditorState& state, std::string* error) {
  std::error_code code;
  fs::create_directories(fs::path(state.sceneFile).parent_path(), code);

  std::ostringstream out;
  out << "{\n  \"format\": \"astraforge-scene\",\n  \"version\": 1,\n  \"name\": \"" << state.scene.name << "\",\n";
  out << "  \"materials\": [\n";
  for (size_t i = 0; i < state.scene.materials.size(); i++) {
    const Material& material = state.scene.materials[i];
    out << "    {\"name\": \"" << material.name << "\", \"albedo\": ";
    writeVec3(out, material.albedo);
    out << ", \"metallic\": " << material.metallic << ", \"roughness\": " << material.roughness << ", \"emissive\": ";
    writeVec3(out, material.emissive);
    out << ", \"emissiveStrength\": " << material.emissiveStrength << ", \"checkerScale\": "
        << material.checkerScale << "}"
        << (i + 1 < state.scene.materials.size() ? ",\n" : "\n");
  }
  out << "  ],\n  \"nodes\": [\n";
  for (size_t i = 0; i < state.scene.roots.size(); i++) {
    writeNodeJson(out, state.scene.roots[i], 4);
    out << (i + 1 < state.scene.roots.size() ? ",\n" : "\n");
  }
  out << "  ],\n  \"sun\": {\"direction\": ";
  writeVec3(out, state.scene.sun.direction);
  out << ", \"color\": ";
  writeVec3(out, state.scene.sun.color);
  out << ", \"intensity\": " << state.scene.sun.intensity << "},\n";
  out << "  \"fog\": {\"enabled\": " << (state.scene.fog.enabled ? "true" : "false") << ", \"color\": ";
  writeVec3(out, state.scene.fog.color);
  out << ", \"density\": " << state.scene.fog.density << "}\n}\n";

  std::ofstream stream(state.sceneFile, std::ios::binary);
  if (!stream) {
    if (error) *error = "cannot write " + state.sceneFile;
    return false;
  }
  stream << out.str();
  if (!stream) {
    if (error) *error = "write failed for " + state.sceneFile;
    return false;
  }
  state.dirty = false;
  state.status = "SAVED";
  return true;
}

bool loadScene(EditorState& state, std::string* error) {
  std::ifstream stream(state.sceneFile, std::ios::binary);
  if (!stream) {
    if (error) *error = "no scene file at " + state.sceneFile;
    return false;
  }
  std::stringstream buffer;
  buffer << stream.rdbuf();
  JsonValue root;
  std::string parseError;
  if (!parseJson(buffer.str(), root, &parseError)) {
    if (error) *error = "scene JSON: " + parseError;
    return false;
  }
  if (root["format"].str() != "astraforge-scene") {
    if (error) *error = "not an AstraForge scene";
    return false;
  }

  Scene scene;
  scene.name = root["name"].isString() ? root["name"].str() : state.projectName;

  const JsonValue& materials = root["materials"];
  for (size_t i = 0; i < materials.size(); i++) {
    const JsonValue& source = materials.at(i);
    Material material;
    material.name = source["name"].isString() ? source["name"].str() : "Material";
    material.albedo = readVec3Value(source["albedo"], material.albedo);
    material.metallic = static_cast<float>(source["metallic"].num(material.metallic));
    material.roughness = static_cast<float>(source["roughness"].num(material.roughness));
    material.emissive = readVec3Value(source["emissive"], material.emissive);
    material.emissiveStrength = static_cast<float>(source["emissiveStrength"].num(0.0));
    material.checkerScale = static_cast<float>(source["checkerScale"].num(0.0));
    scene.addMaterial(material);
  }
  if (scene.materials.empty()) scene.addMaterial(Material{});

  std::map<std::string, int> meshCache;
  std::function<Node(const JsonValue&)> readNode = [&](const JsonValue& source) {
    Node node;
    node.name = source["name"].isString() ? source["name"].str() : "Node";
    node.primitive = source["primitive"].isString() ? source["primitive"].str() : "";
    if (node.primitive == "empty" || node.primitive.empty()) {
      node.mesh = -1;
    } else {
      node.mesh = meshForPrimitive(scene, meshCache, node.primitive);
    }
    node.material = static_cast<int>(source["material"].num(-1));
    if (node.material >= static_cast<int>(scene.materials.size())) node.material = 0;
    node.transform.position = readVec3Value(source["position"], Vec3{0, 0, 0});
    node.transform.scale = readVec3Value(source["scale"], Vec3{1, 1, 1});
    const JsonValue& rotation = source["rotation"];
    if (rotation.isArray() && rotation.size() == 4) {
      node.transform.rotation = Quat(static_cast<float>(rotation.at(0).num(0)), static_cast<float>(rotation.at(1).num(0)),
                                     static_cast<float>(rotation.at(2).num(0)),
                                     static_cast<float>(rotation.at(3).num(1)))
                                    .normalized();
    }
    const JsonValue& children = source["children"];
    for (size_t c = 0; c < children.size(); c++) node.children.push_back(readNode(children.at(c)));
    return node;
  };

  const JsonValue& nodes = root["nodes"];
  for (size_t i = 0; i < nodes.size(); i++) scene.roots.push_back(readNode(nodes.at(i)));

  if (root["sun"].isObject()) {
    scene.sun.direction = normalize(readVec3Value(root["sun"]["direction"], scene.sun.direction));
    scene.sun.color = readVec3Value(root["sun"]["color"], scene.sun.color);
    scene.sun.intensity = static_cast<float>(root["sun"]["intensity"].num(scene.sun.intensity));
  }
  if (root["fog"].isObject()) {
    scene.fog.enabled = root["fog"]["enabled"].isBool() ? root["fog"]["enabled"].boolean : scene.fog.enabled;
    scene.fog.color = readVec3Value(root["fog"]["color"], scene.fog.color);
    scene.fog.density = static_cast<float>(root["fog"]["density"].num(scene.fog.density));
  }

  state.scene = std::move(scene);
  state.selected = 0;
  state.dirty = false;
  return true;
}

// ---------------------------------------------------------------------------
// Layout + hit testing
// ---------------------------------------------------------------------------
EditorLayout editorLayout(int width, int height, int rowCount, int consoleLines) {
  (void)consoleLines;
  EditorLayout layout;
  layout.width = width;
  layout.height = height;

  layout.menuBar = {0, 0, width, 28};
  layout.toolbar = {0, 28, width, 40};

  int x = 12;
  const char* toolLabels[4] = {"SELECT", "MOVE", "ROTATE", "SCALE"};
  for (int i = 0; i < 4; i++) {
    const int w = 34 + static_cast<int>(std::string(toolLabels[i]).size()) * 6;
    layout.toolButtons[i] = {x, 34, w, 28};
    x += w + 8;
  }

  const int buttonSize = 32;
  layout.playButton = {width / 2 - 78, 34, 74, 28};
  layout.pauseButton = {width / 2, 34, 74, 28};
  layout.stopButton = {width / 2 + 78, 34, 58, 28};
  layout.resetButton = {width - 190, 34, 118, 28};
  layout.undoButton = {width - 334, 34, 60, 28};
  layout.redoButton = {width - 270, 34, 60, 28};
  (void)buttonSize;

  const int statusHeight = 24;
  const int toolbarBottom = 68;
  const int dockWidth = std::max(180, std::min(280, width / 4));
  const int inspectorWidth = std::max(200, std::min(320, width / 4));
  const int bottomHeight = std::max(90, std::min(208, height / 4));

  layout.sceneDock = {0, toolbarBottom, dockWidth, height - toolbarBottom - bottomHeight - statusHeight};
  layout.sceneHeader = {0, toolbarBottom, dockWidth, 34};
  layout.treeRows = {0, toolbarBottom + 40, dockWidth, layout.sceneDock.h - 88};
  layout.rowHeight = 26;
  layout.visibleRows = std::max(1, layout.treeRows.h / layout.rowHeight);
  (void)rowCount;
  layout.addNodeButton = {12, layout.sceneDock.y + layout.sceneDock.h - 40, dockWidth - 90, 28};
  layout.deleteButton = {dockWidth - 70, layout.sceneDock.y + layout.sceneDock.h - 40, 58, 28};

  layout.inspectorDock = {width - inspectorWidth, toolbarBottom, inspectorWidth,
                          height - toolbarBottom - bottomHeight - statusHeight};
  layout.inspectorHeader = {width - inspectorWidth, toolbarBottom, inspectorWidth, 34};
  layout.nameField = {width - inspectorWidth + 12, toolbarBottom + 44, inspectorWidth - 24, 26};
  for (int i = 0; i < 9; i++) {
    const int group = i / 3;
    const int axis = i % 3;
    layout.fieldRows[i] = {width - inspectorWidth + 12, toolbarBottom + 116 + group * 98 + axis * 26, 150, 22};
  }
  layout.fieldValueOffset = 0;
  layout.inspectorMaterial = {width - inspectorWidth + 12, toolbarBottom + 420, inspectorWidth - 24, 34};
  layout.inspectorScript = {width - inspectorWidth + 12, toolbarBottom + 470, inspectorWidth - 24, 56};

  layout.viewport = {dockWidth, toolbarBottom, std::max(80, width - dockWidth - inspectorWidth),
                     std::max(60, height - toolbarBottom - bottomHeight - statusHeight)};
  layout.viewportOverlay = {layout.viewport.x, layout.viewport.y, layout.viewport.w, 30};

  layout.bottomDock = {0, height - bottomHeight - statusHeight, width, bottomHeight};
  layout.tabOutput = {12, layout.bottomDock.y + 6, 92, 26};
  layout.tabFilesystem = {110, layout.bottomDock.y + 6, 110, 26};
  layout.consoleArea = {12, layout.bottomDock.y + 40, width - 24, bottomHeight - 48};

  layout.statusBar = {0, height - statusHeight, width, statusHeight};

  layout.addMenu = {layout.addNodeButton.x, layout.addNodeButton.y - 6 - 6 * 26 - 8, 208, 6 * 26 + 8};
  for (int i = 0; i < 6; i++) {
    layout.addMenuItems[i] = {layout.addMenu.x + 4, layout.addMenu.y + 4 + i * 26, layout.addMenu.w - 8, 26};
  }
  return layout;
}

EditorHit editorHitTest(const EditorLayout& layout, const EditorState& state, int x, int y) {
  EditorHit hit;
  if (state.addNodeOpen) {
    for (int i = 0; i < 6; i++) {
      if (layout.addMenuItems[i].contains(x, y)) return {EditorHitKind::AddNodeItem, i};
    }
  }
  if (layout.addNodeButton.contains(x, y)) return {EditorHitKind::AddNode};
  if (layout.deleteButton.contains(x, y)) return {EditorHitKind::DeleteNode};
  if (layout.playButton.contains(x, y)) return {EditorHitKind::Play};
  if (layout.pauseButton.contains(x, y)) return {EditorHitKind::Pause};
  if (layout.stopButton.contains(x, y)) return {EditorHitKind::Stop};
  if (layout.resetButton.contains(x, y)) return {EditorHitKind::Reset};
  if (layout.undoButton.contains(x, y)) return {EditorHitKind::Undo};
  if (layout.redoButton.contains(x, y)) return {EditorHitKind::Redo};
  if (layout.nameField.contains(x, y)) return {EditorHitKind::NameField};
  for (int i = 0; i < 4; i++) {
    if (layout.toolButtons[i].contains(x, y)) {
      return {static_cast<EditorHitKind>(static_cast<int>(EditorHitKind::ToolSelect) + i), 0};
    }
  }
  if (layout.tabOutput.contains(x, y)) return {EditorHitKind::TabOutput};
  if (layout.tabFilesystem.contains(x, y)) return {EditorHitKind::TabFilesystem};
  if (layout.treeRows.contains(x, y)) {
    const int row = (y - layout.treeRows.y) / layout.rowHeight;
    const auto rows = flattenScene(state.scene);
    if (row >= 0 && row < static_cast<int>(rows.size()) && row < layout.visibleRows) {
      return {EditorHitKind::TreeRow, row};
    }
  }
  for (int i = 0; i < 9; i++) {
    const UiRect row = layout.fieldRows[i];
    const UiRect minus{row.x + row.w + 6, row.y, 22, 22};
    const UiRect plus{row.x + row.w + 32, row.y, 22, 22};
    if (minus.contains(x, y)) return {EditorHitKind::FieldMinus, i};
    if (plus.contains(x, y)) return {EditorHitKind::FieldPlus, i};
    if (row.contains(x, y)) return {EditorHitKind::FieldValue, i};
  }
  return hit;
}

bool editorClick(EditorState& state, int x, int y, bool doubleClick) {
  const EditorLayout layout = editorLayout(1600, 900, static_cast<int>(flattenScene(state.scene).size()));
  const EditorHit hit = editorHitTest(layout, state, x, y);
  switch (hit.kind) {
    case EditorHitKind::AddNodeItem: {
      const NodeKind kinds[6] = {NodeKind::Cube, NodeKind::Sphere, NodeKind::Plane,
                                 NodeKind::Torus, NodeKind::Cylinder, NodeKind::Empty};
      state.addNodeOpen = false;
      addNode(state, kinds[hit.index]);
      return true;
    }
    case EditorHitKind::AddNode:
      state.addNodeOpen = !state.addNodeOpen;
      return true;
    case EditorHitKind::DeleteNode:
      deleteSelected(state);
      state.addNodeOpen = false;
      return true;
    case EditorHitKind::Play:
      playScene(state);
      return true;
    case EditorHitKind::Pause:
      pauseScene(state);
      return true;
    case EditorHitKind::Stop:
      stopScene(state);
      return true;
    case EditorHitKind::Reset:
      resetCamera(state);
      state.status = "CAMERA RESET";
      return true;
    case EditorHitKind::Undo:
      undoEdit(state);
      return true;
    case EditorHitKind::Redo:
      redoEdit(state);
      return true;
    case EditorHitKind::NameField:
      beginRename(state);
      return true;
    case EditorHitKind::ToolSelect:
    case EditorHitKind::ToolMove:
    case EditorHitKind::ToolRotate:
    case EditorHitKind::ToolScale: {
      const int index = static_cast<int>(hit.kind) - static_cast<int>(EditorHitKind::ToolSelect);
      state.tool = static_cast<EditorTool>(index);
      state.status = "TOOL";
      return true;
    }
    case EditorHitKind::TreeRow: {
      if (selectNode(state, hit.index) && doubleClick) {
        logLine(state, "Focused " + flattenScene(state.scene)[static_cast<size_t>(hit.index)].name);
      }
      return true;
    }
    case EditorHitKind::TabOutput:
      state.dock = EditorDock::Output;
      return true;
    case EditorHitKind::TabFilesystem:
      state.dock = EditorDock::Filesystem;
      return true;
    case EditorHitKind::FieldMinus:
    case EditorHitKind::FieldPlus: {
      const float step = state.tool == EditorTool::Rotate ? 5.0f : 0.1f;
      nudgeField(state, hit.index, hit.kind == EditorHitKind::FieldPlus ? step : -step);
      state.editField = hit.index;
      return true;
    }
    case EditorHitKind::FieldValue:
      state.editField = hit.index;
      state.status = "EDITING";
      return true;
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------
void drawEditor(Canvas& canvas, const EditorState& state, const Image* viewportImage, int scale) {
  Painter p{canvas, scale};
  const int W = canvas.width / scale;
  const int H = canvas.height / scale;
  const auto rows = flattenScene(state.scene);
  const EditorLayout layout = editorLayout(W, H, static_cast<int>(rows.size()));

  canvas.clear(kBase);

  // --- menu bar -----------------------------------------------------------
  p.panel(layout.menuBar, rgb(26, 30, 38));
  canvas.fillRect(p.r(0, layout.menuBar.h - 1, W, 1), kLine);
  int menuX = 14;
  const char* menus[4] = {"SCENE", "PROJECT", "EDITOR", "HELP"};
  for (const char* menu : menus) {
    p.text(menuX, 11, menu, kDim);
    menuX += p.textWidth(menu) + 22;
  }
  p.text(W - 14 - p.textWidth("ASTRASCRIPT RUNTIME"), 11, "ASTRASCRIPT RUNTIME", kFaint);
  const std::string title = uppercase(state.projectName) + (state.dirty ? " *" : "");
  p.text((W - p.textWidth(title)) / 2, 11, title, kText);

  // --- toolbar ------------------------------------------------------------
  p.panel(layout.toolbar, kToolbar);
  canvas.fillRect(p.r(0, layout.toolbar.y + layout.toolbar.h - 1, W, 1), kLine);
  const char* toolLabels[4] = {"SELECT", "MOVE", "ROTATE", "SCALE"};
  for (int i = 0; i < 4; i++) {
    const bool active = static_cast<int>(state.tool) == i;
    const UiRect rect = layout.toolButtons[i];
    p.panel(rect, active ? kAccent : kPanelAlt, 4);
    if (active) p.border(rect, kAccent, 4);
    p.text(rect.x + 12, rect.y + 10, toolLabels[i], active ? rgb(14, 22, 30) : kDim);
  }
  canvas.fillRect(p.r(layout.toolButtons[3].x + layout.toolButtons[3].w + 14, 42, 1, 14), kLine);

  // Play / pause / stop
  p.panel(layout.playButton, state.playing && !state.paused ? kPlayGreen : rgb(52, 66, 58), 4);
  p.text(layout.playButton.x + 12, layout.playButton.y + 10, state.paused ? "RESUME" : "PLAY",
         state.playing && !state.paused ? rgb(12, 26, 16) : rgb(140, 200, 160));
  p.panel(layout.pauseButton, state.paused ? kAmber : kPanelAlt, 4);
  p.text(layout.pauseButton.x + 16, layout.pauseButton.y + 10, "PAUSE", state.paused ? rgb(30, 22, 8) : kDim);
  p.panel(layout.stopButton, kPanelAlt, 4);
  p.text(layout.stopButton.x + 14, layout.stopButton.y + 10, "STOP", kDim);
  p.panel(layout.resetButton, kPanelAlt, 4);
  p.text(layout.resetButton.x + 14, layout.resetButton.y + 10, "RESET CAMERA", kDim);
  p.panel(layout.undoButton, canUndo(state) ? kPanelAlt : rgb(34, 38, 46), 4);
  p.text(layout.undoButton.x + 14, layout.undoButton.y + 10, "UNDO", canUndo(state) ? kText : kFaint);
  p.panel(layout.redoButton, canRedo(state) ? kPanelAlt : rgb(34, 38, 46), 4);
  p.text(layout.redoButton.x + 14, layout.redoButton.y + 10, "REDO", canRedo(state) ? kText : kFaint);

  const std::string playTime = "T " + formatFloat(static_cast<float>(state.playTime)) + "s";
  p.text(W - 14 - p.textWidth(playTime), 50, playTime, state.playing ? kPlayGreen : kFaint);

  // --- scene dock ---------------------------------------------------------
  p.panel(layout.sceneDock, kPanel);
  canvas.fillRect(p.r(layout.sceneDock.x + layout.sceneDock.w - 1, layout.sceneDock.y, 1, layout.sceneDock.h), kLine);
  p.panel(layout.sceneHeader, kPanelAlt);
  p.text(14, layout.sceneHeader.y + 12, "SCENE", kText);
  const std::string nodeCount = std::to_string(rows.size()) + " NODES";
  p.text(layout.sceneDock.w - 14 - p.textWidth(nodeCount), layout.sceneHeader.y + 12, nodeCount, kFaint);
  canvas.fillRect(p.r(0, layout.sceneHeader.y + layout.sceneHeader.h - 1, layout.sceneDock.w, 1), kLine);

  for (int row = 0; row < layout.visibleRows && row < static_cast<int>(rows.size()); row++) {
    const EditorNodeRow& entry = rows[static_cast<size_t>(row)];
    const int y = layout.treeRows.y + row * layout.rowHeight;
    const UiRect rowRect{0, y, layout.sceneDock.w, layout.rowHeight};
    if (row == state.selected) {
      p.panel(rowRect, kAccentSoft);
      canvas.fillRect(p.r(0, y, 3, layout.rowHeight), kAccent);
    }
    const int indent = 14 + entry.depth * 14;
    // expander / icon dot
    const UiColor dot = entry.mesh >= 0 ? kAccent : kFaint;
    canvas.fillRect(p.r(indent, y + 10, 6, 6), dot);
    p.text(indent + 14, y + 9, entry.name, row == state.selected ? kText : kDim);
    if (row == state.selected) {
      const std::string badge = entry.mesh >= 0 ? "MESH" : "NODE";
      p.text(layout.sceneDock.w - 14 - p.textWidth(badge), y + 9, badge, kAccent);
    }
    canvas.fillRect(p.r(14, y + layout.rowHeight - 1, layout.sceneDock.w - 28, 1), rgb(34, 38, 47));
  }

  p.panel(layout.addNodeButton, rgb(44, 86, 116), 4);
  p.text(layout.addNodeButton.x + 12, layout.addNodeButton.y + 10, "+ ADD NODE", rgb(210, 232, 246));
  p.panel(layout.deleteButton, rgb(78, 44, 48), 4);
  p.text(layout.deleteButton.x + 10, layout.deleteButton.y + 10, "DELETE", rgb(238, 176, 176));

  // --- inspector ----------------------------------------------------------
  p.panel(layout.inspectorDock, kPanel);
  canvas.fillRect(p.r(layout.inspectorDock.x, layout.inspectorDock.y, 1, layout.inspectorDock.h), kLine);
  p.panel(layout.inspectorHeader, kPanelAlt);
  p.text(layout.inspectorDock.x + 14, layout.inspectorHeader.y + 12, "INSPECTOR", kText);
  canvas.fillRect(p.r(layout.inspectorDock.x, layout.inspectorHeader.y + layout.inspectorHeader.h - 1,
                      layout.inspectorDock.w, 1),
                  kLine);

  const Node* node = selectedNode(state);
  p.panel(layout.nameField, state.renaming ? rgb(46, 62, 80) : kBase, 4);
  p.border(layout.nameField, state.renaming ? kAccent : kLine, 4);
  const std::string shownName = state.renaming ? state.renameBuffer + "_" : (node ? node->name : "NO SELECTION");
  p.text(layout.nameField.x + 10, layout.nameField.y + 9, shownName, kText);
  const std::string typeLabel = nodeTypeLabel(state);
  p.text(layout.inspectorDock.x + 14, layout.nameField.y + 32, typeLabel, kAccent);

  const char* groupLabels[3] = {"TRANSFORM · POSITION", "TRANSFORM · ROTATION", "TRANSFORM · SCALE"};
  const char* axisLabels[3] = {"X", "Y", "Z"};
  const UiColor axisColors[3] = {kAxisX, kAxisY, kAxisZ};
  for (int group = 0; group < 3; group++) {
    const int labelY = layout.fieldRows[group * 3].y - 16;
    p.text(layout.inspectorDock.x + 14, labelY, groupLabels[group], kFaint);
    for (int axis = 0; axis < 3; axis++) {
      const int field = group * 3 + axis;
      const UiRect row = layout.fieldRows[field];
      p.text(row.x, row.y + 8, axisLabels[axis], axisColors[axis]);
      const UiRect value{row.x + 18, row.y, row.w, row.h};
      p.panel(value, state.editField == field ? rgb(46, 62, 80) : kBase, 3);
      p.border(value, state.editField == field ? kAccent : kLine, 3);
      p.text(value.x + 10, value.y + 8, fieldText(state, field), kText);
      const UiRect minus{row.x + row.w + 24, row.y, 22, 22};
      const UiRect plus{row.x + row.w + 50, row.y, 22, 22};
      p.panel(minus, kPanelAlt, 3);
      p.panel(plus, kPanelAlt, 3);
      p.text(minus.x + 7, minus.y + 8, "-", kText);
      p.text(plus.x + 7, plus.y + 8, "+", kText);
    }
  }

  // material + script sections
  const Material* material = nullptr;
  if (node && node->material >= 0 && node->material < static_cast<int>(state.scene.materials.size())) {
    material = &state.scene.materials[static_cast<size_t>(node->material)];
  }
  p.text(layout.inspectorDock.x + 14, layout.inspectorMaterial.y - 18, "MATERIAL", kFaint);
  const UiRect swatch{layout.inspectorMaterial.x, layout.inspectorMaterial.y, 28, 28};
  if (material) {
    const UiColor albedo = rgb(static_cast<uint8_t>(std::clamp(material->albedo.x, 0.0f, 1.0f) * 255.0f),
                               static_cast<uint8_t>(std::clamp(material->albedo.y, 0.0f, 1.0f) * 255.0f),
                               static_cast<uint8_t>(std::clamp(material->albedo.z, 0.0f, 1.0f) * 255.0f));
    p.panel(swatch, albedo, 4);
    p.border(swatch, kLine, 4);
    p.text(swatch.x + 40, swatch.y, material->name, kText);
    p.text(swatch.x + 40, swatch.y + 16,
           "METAL " + formatFloat(material->metallic) + "   ROUGH " + formatFloat(material->roughness), kFaint);
  } else {
    p.panel(swatch, kPanelAlt, 4);
    p.text(swatch.x + 44, swatch.y + 10, "NO MATERIAL", kFaint);
  }

  p.text(layout.inspectorDock.x + 14, layout.inspectorScript.y - 18, "SCRIPT", kFaint);
  const std::string scriptName = fs::path(state.scriptFile).filename().string();
  p.panel(layout.inspectorScript, kBase, 4);
  p.border(layout.inspectorScript, state.scriptLoaded ? kPlayGreen : kLine, 4);
  p.text(layout.inspectorScript.x + 10, layout.inspectorScript.y + 10,
         state.scriptError.empty() ? "scripts/" + scriptName : "AstraScript error (see output)", kText);
  p.text(layout.inspectorScript.x + 10, layout.inspectorScript.y + 28,
         state.scriptLoaded ? "RUNNING — update(dt) bound to the scene" : "Play runs this script; errors land in output",
         kFaint);

  // --- viewport -----------------------------------------------------------
  p.panel(layout.viewport, rgb(14, 17, 22));
  const UiRect vp = layout.viewport;
  if (viewportImage && viewportImage->width > 0) {
    // Letterbox to keep pixels square.
    const float srcAspect = static_cast<float>(viewportImage->width) / static_cast<float>(viewportImage->height);
    const float dstAspect = static_cast<float>(vp.w) / static_cast<float>(vp.h);
    int drawW = vp.w;
    int drawH = vp.h;
    if (srcAspect > dstAspect) {
      drawH = static_cast<int>(vp.w / srcAspect);
    } else {
      drawW = static_cast<int>(vp.h * srcAspect);
    }
    const UiRect dst{vp.x + (vp.w - drawW) / 2, vp.y + (vp.h - drawH) / 2, drawW, drawH};
    canvas.blitImage(*viewportImage, p.r(dst.x, dst.y, dst.w, dst.h));
  }

  // overlays
  p.panel({vp.x, vp.y, vp.w, 26}, rgb(18, 22, 28));
  p.text(vp.x + 12, vp.y + 9, "PERSPECTIVE", kDim);
  const char* toolName = state.tool == EditorTool::Select   ? "SELECT"
                         : state.tool == EditorTool::Move   ? "MOVE"
                         : state.tool == EditorTool::Rotate ? "ROTATE"
                                                            : "SCALE";
  const std::string toolText = std::string("TOOL ") + toolName;
  p.text(vp.x + vp.w - 12 - p.textWidth(toolText), vp.y + 9, toolText, kAccent);
  const std::string hint = "DRAG: ORBIT   WHEEL: ZOOM   F: FOCUS   SPACE: PLAY";
  p.text(vp.x + 12, vp.y + vp.h - 20, hint, rgb(120, 132, 150), 1, 0.85f);

  // gizmo at the selected node's world position (Godot-style X/Y/Z handles)
  if (node && state.showGizmo && viewportImage && viewportImage->width > 0) {
    const GizmoScreen screen = gizmoScreen(state, layout);
    if (screen.visible && vp.contains(screen.x, screen.y)) {
      const UiColor axisColors[3] = {kAxisX, kAxisY, kAxisZ};
      const char* axisNames[3] = {"X", "Y", "Z"};
      for (int axis = 0; axis < 3; axis++) {
        const bool active = state.dragAxis == axis;
        const int ex = screen.axisX[axis];
        const int ey = screen.axisY[axis];
        const int thickness = std::max(1, p.s(active ? 2 : 1));
        canvas.drawLine(p.s(screen.x), p.s(screen.y), p.s(ex), p.s(ey), axisColors[axis], 1.0f, thickness);
        canvas.fillRect(p.r(ex - 3, ey - 3, 6, 6), axisColors[axis]);
        p.text(ex + 5, ey - 3, axisNames[axis], axisColors[axis]);
      }
      canvas.strokeRoundedRect(p.r(screen.x - 4, screen.y - 4, 8, 8), p.s(2), kText, std::max(1, p.s(1)));
    }
  }

  // --- bottom dock --------------------------------------------------------
  p.panel(layout.bottomDock, kPanelAlt);
  canvas.fillRect(p.r(0, layout.bottomDock.y, W, 1), kLine);
  p.panel(layout.tabOutput, state.dock == EditorDock::Output ? kPanel : kPanelAlt, 3);
  p.text(layout.tabOutput.x + 12, layout.tabOutput.y + 9, "OUTPUT", state.dock == EditorDock::Output ? kText : kFaint);
  p.panel(layout.tabFilesystem, state.dock == EditorDock::Filesystem ? kPanel : kPanelAlt, 3);
  p.text(layout.tabFilesystem.x + 12, layout.tabFilesystem.y + 9, "FILESYSTEM",
         state.dock == EditorDock::Filesystem ? kText : kFaint);
  const std::string closeHint = "CLEAR";
  p.text(layout.bottomDock.w - 14 - p.textWidth(closeHint), layout.tabOutput.y + 9, closeHint, kFaint);
  canvas.fillRect(p.r(0, layout.consoleArea.y - 4, W, 1), kLine);

  if (state.dock == EditorDock::Output) {
    const int lineHeight = 16;
    const int maxLines = std::max(1, layout.consoleArea.h / lineHeight);
    const int first = std::max(0, static_cast<int>(state.log.size()) - maxLines);
    for (int i = first; i < static_cast<int>(state.log.size()); i++) {
      const int y = layout.consoleArea.y + (i - first) * lineHeight;
      const std::string& line = state.log[static_cast<size_t>(i)];
      const bool isError = line.find("error") != std::string::npos || line.find("Error") != std::string::npos;
      p.text(layout.consoleArea.x, y, ">", kFaint);
      p.text(layout.consoleArea.x + 14, y, line, isError ? kDanger : rgb(176, 188, 205));
    }
  } else {
    p.text(layout.consoleArea.x, layout.consoleArea.y, "PROJECT FILES", kText);
    const char* files[6] = {"project.astra", "scripts/main.astra", "scenes/main.astra.scene", "README.md"};
    for (int i = 0; i < 4; i++) {
      p.text(layout.consoleArea.x + 4, layout.consoleArea.y + 20 + i * 18, std::string(files[i]), kDim);
    }
    p.text(layout.consoleArea.x + 300, layout.consoleArea.y + 20, "double-click a scene to open it", kFaint);
  }

  // --- add-node popover ---------------------------------------------------
  if (state.addNodeOpen) {
    p.panel(layout.addMenu, rgb(36, 41, 51), 4);
    p.border(layout.addMenu, kAccent, 4);
    const char* items[6] = {"CUBE MESH", "SPHERE MESH", "PLANE MESH", "TORUS MESH", "CYLINDER MESH", "NODE3D (EMPTY)"};
    for (int i = 0; i < 6; i++) {
      const UiRect item = layout.addMenuItems[i];
      p.text(item.x + 10, item.y + 9, items[i], kText);
    }
  }

  // --- status bar ---------------------------------------------------------
  p.panel(layout.statusBar, rgb(20, 24, 30));
  canvas.fillRect(p.r(0, layout.statusBar.y, W, 1), kLine);
  const std::string left = state.status + "   ·   " + state.projectName + "   ·   " + std::to_string(rows.size()) +
                           " NODES   ·   " + (state.dirty ? "UNSAVED CHANGES" : "SAVED");
  p.text(14, layout.statusBar.y + 8, left, state.dirty ? kAmber : kDim);
  const std::string fps = "CPU " + formatFloat(static_cast<float>(state.frameMs), 1) + " MS";
  const std::string right = fps + "   ·   AstraForge " + kEditorVersion + " — EDITOR   ·   " +
                            (state.playing ? (state.paused ? "PAUSED" : "PLAYING") : "EDIT MODE");
  p.text(W - 14 - p.textWidth(right), layout.statusBar.y + 8, right, kFaint);
}

}  // namespace astra
