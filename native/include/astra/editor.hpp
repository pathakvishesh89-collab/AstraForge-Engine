// AstraForge native — editor main screen: docks, scene tree, inspector, viewport, console.
//
// This is the engine's editor, modelled on the layout and workflow of the big engines
// (menu bar, toolbar with play controls, scene dock on the left, inspector on the right,
// 3D viewport in the middle, output/filesystem dock at the bottom, status bar). It is
// real functionality: the tree selects actual nodes, the inspector edits their transforms,
// "add node" creates primitives, play runs the project's AstraScript with output going to
// the console, and scenes save/load as JSON on disk.
//
// The same code paints the Win32 editor window and the PNG previews rendered by the CLI,
// so CI can assert the UI pixels without a window.
#pragma once

#include <filesystem>
#include <string>
#include <vector>

#include "astra/gameplay.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"
#include "astra/ui.hpp"

namespace astra {

enum class EditorTool { Select, Move, Rotate, Scale };
enum class EditorDock { Output, Filesystem };

/** Node kinds the "add node" popover can create. */
enum class NodeKind { Cube, Sphere, Plane, Torus, Cylinder, Empty };

const char* nodeKindName(NodeKind kind);
const char* nodeKindPrimitive(NodeKind kind);

struct EditorNodeRow {
  int depth = 0;
  std::string name;
  int flatIndex = 0;
  int mesh = -1;
  bool visible = true;
};

struct EditorState {
  Scene scene;
  Camera camera;
  std::string projectDir;
  std::string projectName = "Untitled";
  std::string sceneFile;   // <project>/scenes/main.astra.scene
  std::string scriptFile;  // <project>/scripts/main.astra

  int selected = 0;                 // flat index into the scene tree
  EditorTool tool = EditorTool::Move;
  EditorDock dock = EditorDock::Output;
  bool playing = false;
  bool paused = false;
  bool dirty = false;
  bool addNodeOpen = false;
  int editField = -1;               // 0..2 position, 3..5 rotation (degrees), 6..8 scale
  bool renaming = false;
  std::string renameBuffer;

  // Viewport gizmo dragging (Godot-style handles: X/Y/Z arrows).
  int dragAxis = -1;                // 0 = X, 1 = Y, 2 = Z, -1 = not dragging
  float dragStartValue = 0.0f;
  float dragStartAngle = 0.0f;
  int dragStartX = 0;
  int dragStartY = 0;
  float dragScreenDirX = 0.0f;      // screen-space direction of the dragged axis
  float dragScreenDirY = 0.0f;
  float dragPixelsPerUnit = 1.0f;
  double playTime = 0.0;
  long long playFrames = 0;
  double frameMs = 0.0;

  GameplayRuntime gameplay;
  bool scriptLoaded = false;
  std::string scriptError;

  std::vector<std::string> log;
  std::string status = "READY";

  struct UndoEntry {
    Scene scene;
    int selected = 0;
    std::string label;
  };
  std::vector<UndoEntry> undoStack;
  std::vector<UndoEntry> redoStack;

  std::filesystem::file_time_type scriptStamp{};
  bool hotReloadWatching = false;

  float yaw = 34.0f;
  float pitch = 19.0f;
  float distance = 11.0f;
  bool showGizmo = true;
  bool showGridHints = true;
  int gridSnapTenths = 0;           // 0 = free, otherwise snapping in 0.1 steps

  // Viewport pixels rendered by the last renderViewport() call (for tests/diagnostics).
  int viewportWidth = 0;
  int viewportHeight = 0;
};

struct EditorLayout {
  int width = 1600;
  int height = 900;
  UiRect menuBar;
  UiRect toolbar;
  UiRect toolButtons[4];
  UiRect playButton;
  UiRect pauseButton;
  UiRect stopButton;
  UiRect resetButton;
  UiRect undoButton;
  UiRect redoButton;
  UiRect sceneDock;
  UiRect sceneHeader;
  UiRect treeRows;        // first row starts at treeRows.y, each row is rowHeight tall
  int rowHeight = 26;
  int visibleRows = 20;
  UiRect addNodeButton;
  UiRect deleteButton;
  UiRect inspectorDock;
  UiRect inspectorHeader;
  UiRect nameField;
  UiRect fieldRows[9];    // 3 groups x 3 axes
  UiRect fieldValue;      // value box (relative layout: use fieldRows + offset)
  int fieldValueOffset = 0;
  UiRect inspectorMaterial;
  UiRect inspectorScript;
  UiRect viewport;
  UiRect viewportOverlay;
  UiRect bottomDock;
  UiRect tabOutput;
  UiRect tabFilesystem;
  UiRect consoleArea;
  UiRect statusBar;
  UiRect addMenu;
  UiRect addMenuItems[6];
};

enum class EditorHitKind {
  None,
  MenuScene,
  MenuProject,
  MenuEditor,
  MenuHelp,
  ToolSelect,
  ToolMove,
  ToolRotate,
  ToolScale,
  Play,
  Pause,
  Stop,
  Reset,
  TreeRow,
  AddNode,
  DeleteNode,
  TabOutput,
  TabFilesystem,
  FieldMinus,
  FieldPlus,
  FieldValue,
  AddNodeItem,
  Undo,
  Redo,
  NameField
};

struct EditorHit {
  EditorHitKind kind = EditorHitKind::None;
  int index = 0;
};

/** Builds an editor state for a project folder: loads the scene if it exists, else a starter scene. */
EditorState makeEditorState(const std::string& projectDir);

/** Flattens the node hierarchy into display rows (depth-first). */
std::vector<EditorNodeRow> flattenScene(const Scene& scene);

/** The selected node, or nullptr when the tree is empty. */
Node* selectedNode(EditorState& state);
const Node* selectedNode(const EditorState& state);

bool selectNode(EditorState& state, int flatIndex);
bool selectNodeByName(EditorState& state, const std::string& name);

/** Creates a primitive under the current selection (or at the root). Returns the new flat index. */
int addNode(EditorState& state, NodeKind kind);
/** Creates a primitive with an explicit name (used by tests and the CLI). */
int addNodeNamed(EditorState& state, NodeKind kind, const std::string& name);

/** Deletes the selected node (and its children). Returns false when nothing is selected. */
bool deleteSelected(EditorState& state);

/** Nudges one inspector field (0..2 position, 3..5 rotation degrees, 6..8 scale). */
bool nudgeField(EditorState& state, int field, float delta);

/** Reads one inspector field as text ("2.40"). */
std::string fieldText(const EditorState& state, int field);

/** Appends a line to the console (and keeps the log bounded). */
void logLine(EditorState& state, const std::string& line);

/** Undo/redo snapshots (scene + selection). */
void pushUndo(EditorState& state, const std::string& label);
bool undoEdit(EditorState& state);
bool redoEdit(EditorState& state);
bool canUndo(const EditorState& state);
bool canRedo(const EditorState& state);

/** Renames the selected node (undoable, validates empty/duplicate names). */
bool renameSelected(EditorState& state, const std::string& name);
void beginRename(EditorState& state);
void typeRename(EditorState& state, char character);
void backspaceRename(EditorState& state);
bool commitRename(EditorState& state);
void cancelRename(EditorState& state);

/** Godot-style node type label for the inspector ("MeshInstance3D", "Node3D"). */
std::string nodeTypeLabel(const EditorState& state);

/** Gizmo geometry: where the selected node's gizmo lands on screen. */
struct GizmoScreen {
  bool visible = false;
  int x = 0;
  int y = 0;
  int axisX[3] = {0, 0, 0};   // end points of the three axes in viewport pixels
  int axisY[3] = {0, 0, 0};
};

GizmoScreen gizmoScreen(const EditorState& state, const EditorLayout& layout);

/** Starts/updates/commits a viewport transform drag. `tool` decides what the axis does. */
bool beginGizmoDrag(EditorState& state, const EditorLayout& layout, int mouseX, int mouseY);
bool updateGizmoDrag(EditorState& state, const EditorLayout& layout, int mouseX, int mouseY);
bool endGizmoDrag(EditorState& state);
bool gizmoDragging(const EditorState& state);

/** Recompiles the project script in place (keeps play time). Used by hot reload. */
bool reloadScript(EditorState& state);
bool scriptFileChanged(const EditorState& state);

/** Play / pause / stop, exactly like the toolbar buttons. */
void playScene(EditorState& state);
void pauseScene(EditorState& state);
void stopScene(EditorState& state);
void resetCamera(EditorState& state);

/** Advances the editor: camera, play mode and the project's AstraScript. */
void editorTick(EditorState& state, float dt);

/** Renders the scene into an RGB image with the editor camera. */
void renderViewport(EditorState& state, Image& out, int width, int height,
                    const RenderOptions& options = {});

/** Saves/loads the scene as JSON. Returns false with a message on failure. */
bool saveScene(EditorState& state, std::string* error = nullptr);
bool loadScene(EditorState& state, std::string* error = nullptr);

EditorLayout editorLayout(int width, int height, int rowCount, int consoleLines = 6);
EditorHit editorHitTest(const EditorLayout& layout, const EditorState& state, int x, int y);

/** Applies a click at logical coordinates. Returns true when the UI consumed it. */
bool editorClick(EditorState& state, int x, int y, bool doubleClick = false);

/** Paints the editor into `canvas` (draw at 2x for the Win32 window, 1x for PNG previews). */
void drawEditor(Canvas& canvas, const EditorState& state, const Image* viewportImage, int scale = 1);

/** Path helpers. */
std::string editorScenePath(const std::string& projectDir);
std::string editorScriptPath(const std::string& projectDir);

}  // namespace astra
