# The editor

AstraForge ships an editor, not just a renderer. It is the main screen you land in after the launcher:
menu bar, toolbar with play controls, **scene tree** on the left, **inspector** on the right, the **3D
viewport** in the middle and the **output console** at the bottom — the layout every modern engine uses,
painted by the engine's own software canvas (`native/src/editor.cpp`).

![AstraForge editor](editor.png)

The same model paints the Win32 editor window (`astraforge_editor.exe`) and the PNG that CI renders and
asserts every push, so the UI you see in the screenshot is the UI the code produces — not a mock-up.

```
astraforge_editor.exe --project "C:\Users\you\AstraForge Projects\MY WORLD"
astraforge --editor editor.png --editor-project ./MY_WORLD --editor-play --editor-seconds 1.5
```

## What works

| Area | Behaviour |
| --- | --- |
| **Scene tree** | Flattens the node hierarchy with indentation, icons (MESH/NODE), selection, node count. Click a row to select; the selection drives the inspector and the viewport gizmo. |
| **Add node** | `+ ADD NODE` opens a popover with Cube, Sphere, Plane, Torus, Cylinder and Node3D. New nodes are created under the selected node (or at the root when the selection is a mesh) with unique names. |
| **Delete** | `DELETE` removes the selected node and its children. |
| **Inspector** | Node name, transform (position / rotation in degrees / scale) with `-` / `+` steppers (0.1 units, 5° for rotation), material swatch with metallic/roughness, and the project script status. |
| **Viewport** | Real render of the scene by the CPU rasteriser at the viewport's resolution, letterboxed into the panel, with a `PERSPECTIVE` label, active tool, camera hints and a three-axis gizmo at the selected node's world position. Drag empty space to orbit, wheel to zoom. |
| **Gizmo dragging** | Grab the **X / Y / Z** handle and drag: Move slides the node along that world axis, Rotate spins it around Y (the handle that was grabbed), Scale grows/shrinks it uniformly. The maths projects the axis into screen space, so the node follows the mouse 1:1; the active axis highlights. |
| **Undo / redo** | Every add, delete, inspector step, rename and gizmo drag pushes a scene+selection snapshot. `Ctrl+Z`, `Ctrl+Y` / `Ctrl+Shift+Z`, or the toolbar `UNDO` / `REDO` buttons (40 entries deep). |
| **Rename** | Click the name field (or `F2`), type, `Enter` commits (and saves), `Esc` cancels. Duplicate and empty names are rejected with a message. The inspector shows the Godot-style type (`MeshInstance3D · SphereMesh`, `Node3D`). |
| **Hot reload** | While playing, the editor watches `scripts/main.astra`; saving the file recompiles the VM **without losing play time**, and the console logs `Hot reloaded …`. A script that no longer compiles keeps the old one running and reports the error. |
| **Toolbar** | `SELECT` / `MOVE` / `ROTATE` / `SCALE` (1–4), `PLAY` / `PAUSE` / `STOP` (Space / F5) and `RESET CAMERA` (F). The rotate tool quadruples the inspector's angular step. |
| **Play mode** | Runs the project's `scripts/main.astra` through the AstraScript VM, ticking `update(dt)` and writing the script's `print()` output into the console (`[script] …`). Save-restore on stop. |
| **Console** | Output tab with the editor log, script output and errors; FILESYSTEM tab listing the project's real files. |
| **Status bar** | Selection state, project name, node count, saved/unsaved, CPU frame time, play state. |
| **Scenes on disk** | `scenes/main.astra.scene` — JSON written and read by the engine's own parser: materials, node hierarchy, transforms, sun, fog. `Ctrl+S` saves; the editor loads it on open and restores it on STOP. |

## Saving a scene

```json
{
  "format": "astraforge-scene",
  "version": 1,
  "name": "My World",
  "materials": [{ "name": "Deck", "albedo": [0.24, 0.26, 0.31], "metallic": 0.05, "roughness": 0.62,
                  "emissive": [0, 0, 0], "emissiveStrength": 0, "checkerScale": 0.5 }],
  "nodes": [{ "name": "Ground", "primitive": "plane", "material": 0,
              "position": [0, 0, 0], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1],
              "children": [] }],
  "sun": { "direction": [0.52, -0.34, 0.78], "color": [1, 0.86, 0.68], "intensity": 3.1 },
  "fog": { "enabled": true, "color": [0.5, 0.55, 0.63], "density": 0.014 }
}
```

Primitives are rebuilt on load (`cube`, `sphere`, `plane`, `torus`, `cylinder`, `empty`), so the file stays
small and readable instead of embedding vertex buffers.

## Controls

| Input | Action |
| --- | --- |
| Left click | Docks and toolbar; on a gizmo handle starts a transform drag; on empty viewport space starts an orbit drag |
| Drag / wheel | Orbit / zoom the editor camera |
| `1` `2` `3` `4` | Select / Move / Rotate / Scale tool |
| `Space` | Play, then pause/resume |
| `F5` | Stop playback and restore the scene |
| `Ctrl+S` | Save `scenes/main.astra.scene` |
| `F2` / click name | Rename the selected node (`Enter` commits, `Esc` cancels) |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo (toolbar buttons too) |
| `F` | Reset the camera |
| `W` / `F6` | Toggle the gizmo |
| `P` | Save `astraforge-editor.png` (the full editor, 2× supersampled) |
| `Esc` | Quit |

The CLI equivalents exist for every screen the CI asserts:
`--editor <png>`, `--editor-project <dir>`, `--editor-select <node>`, `--editor-tool <tool>`,
`--editor-play`, `--editor-seconds <n>`.

## Verified

`native/tests/tests.cpp → testEditor()` runs in CI on Linux and Windows and checks: starter scene creation,
tree flattening (depth/indices), selection by index and name, add-node nesting and unique names, delete,
inspector nudges and rotation round-tripping, save → mutate → load round trip, play mode advancing the
script (positions actually change, output captured as `[script] tick …`), pause freezing time, stop
resetting, a broken script being reported instead of crashing, toolbar/tree/popover/tab hit-testing,
undo/redo of adds, deletes and transforms, renaming (including duplicate rejection), gizmo dragging with
all three tools (position, rotation, scale) verified against the projected handles, hot reload replacing
the running script mid-play, and that the canvas really paints panel and accent pixels (plus a written PNG).

CI also renders `editor.png` at 1600×900 with `--editor-play`, asserts the PNG signature and dimensions,
and greps the run log for the node count, play state and script status.

## Honest limits

- **No multi-select, copy/paste, or drag-and-drop re-parenting** in the scene tree yet (undo/redo and
  renaming are in).
- **Gizmo dragging is axis-only**: X/Y/Z handles, no plane handles, no local-space toggle, no snapping
  modifier, and rotation is around Y only.
- **No 2D workspace, no asset importer UI, no shader/material editors, no animation timeline.**
- **One script per project**, attached to the scene rather than to individual nodes (a Godot-style
  node-attached script list is planned).
- The editor renders the CPU rasteriser; the D3D11 path is available in the viewer shell and CLI.
