# Editor guide

The editor is a single-page application with four regions: menu/toolbar, hierarchy, viewport and inspector, plus a dock for assets, console and profiler.

## Layout

| Region | What it does |
| --- | --- |
| **Top bar** | File/Edit/Entity/View/Help menus, scene name, dirty indicator, FPS, play transport |
| **Hierarchy** (left) | Scene outliner, search, create menu, drag-to-reparent, visibility toggles, context menus |
| **Viewport** (centre) | Render, orbit/fly camera, picking, gizmos, HUD (FPS, CPU, draws, triangles, objects) |
| **Inspector** (right) | Entity transform/components, material editor, scene environment |
| **Dock** (bottom) | Asset browser, log console, profiler |

The dock collapses with the chevron on its right edge; the status bar shows selection, entity count, GPU string, shortcut hint and autosave state.

## First five minutes

1. The editor restores your last autosave; if there is none it loads **Astra Foundry**.
2. Click **Energy Core** in the hierarchy. The inspector shows its transform, point light, script and audio source; the viewport frames it with an orange gizmo.
3. Drag the gizmo axes. Every drag is one undoable command; watch the transform fields update live.
4. Press **Play**. The core pulses, the crane sweeps, the turret tracks the beacon, the crates fall and the drone hovers. Fly with WASD/QE.
5. Press **Stop**. The pre-play snapshot is restored byte for byte.

## Working with entities

- **Create**: `+` in the hierarchy header, the Entity menu, or right-click empty hierarchy space. Primitives, cameras, lights and physics cubes are one click away.
- **Rename**: double-click a row, or F2.
- **Reparent**: drag a row onto another. World position is preserved.
- **Hide**: the eye icon toggles the entity's own active flag; inactive entities dim in the outliner and are skipped by rendering, physics and scripts.
- **Duplicate**: `Ctrl+D` deep-clones the subtree and offsets it by 1 m.
- **Delete**: `Del` removes the subtree; undo restores it with all components.

Selecting an entity reveals:
- **Transform**: position, rotation (Euler degrees), scale — all drag-scrubbable.
- **Components**: schema-driven fields with ranges, colours, asset pickers and enums.
- **Add Component**: any registered component not already present.

Edits are undoable except material and scene-environment tweaks, which apply immediately and autosave.

## Viewport navigation

| Action | Binding |
| --- | --- |
| Orbit around selection | `Alt` + LMB, or MMB |
| Free look | RMB (pointer lock; falls back to drag when the iframe blocks it) |
| Fly | `W A S D`, `Q`/`E`, `Shift` boost |
| Dolly | Wheel |
| Frame selection | `F` or the magnifier button |
| Grid | `G` or the grid button |
| Gizmo mode | `1` translate, `2` rotate, `3` scale, or toolbar |
| Snap | Hold `Ctrl` (0.25 m, 15°, 0.1×) |
| Deselect | `Esc` or click empty space |

The toolbar also opens **Scene environment** (same panel as an empty selection) and the camera speed adapts when you frame an object.

## Assets

The dock's asset browser has four categories:

- **Meshes** — every primitive registered by the renderer. Double-click adds one to the scene; right-click adds it as a child of the selection.
- **Materials** — colour swatch cards. Click edits, double-click assigns to the selection, right-click duplicates/deletes.
- **Scripts** — click opens the code editor, double-click attaches to the selection. New scripts get a template.
- **Textures** — procedurally generated maps; click for a preview.

**Create** offers New Material, New Script, New Scene and Load Demo.

## Material editing

Select a material card and the inspector switches to the material editor:

- albedo / metallic / roughness / emissive + strength
- albedo, normal and roughness maps, UV scale, normal strength
- opacity, transparency, double-sided, unlit, shadow casting
- Assign to Selection, Duplicate, Close

Material edits are live and included in autosave and exports. Deleting a material used by entities falls back to `default`.

## Scene environment

With nothing selected the inspector becomes the scene panel:

- **Sky & Sun** — sun direction/colour/intensity/size, zenith, horizon, ground bounce, ambient, haze.
- **Fog** — enable, colour, density, height falloff.
- **Shadows** — enable, distance, bias, softness.
- **Post** — bloom toggle/intensity/threshold, exposure, vignette, saturation, tone mapping, FXAA.
- **Physics** — gravity vector plus live body/contact counts.

Every change re-renders instantly; **View → Scene Environment** jumps straight there.

## Console and profiler

- The console mirrors everything the engine logs, colour-coded by level and channel. Filter by level or text, clear it, or click a row with a stack trace to expand it. A badge counts warnings/errors until you open the tab.
- The profiler shows smoothed FPS, a 180-frame history graph, per-section timing bars (Simulation, Physics, Scripts, Transforms, Render) and counters for draw calls, triangles, culling, lights, bodies, contacts, entities and resolution.

## Saving

- Autosave debounces scene changes (700 ms) into `localStorage`; the status bar shows the time and the dirty dot clears.
- **Ctrl+S** forces a save immediately.
- **File → Export Scene** downloads the full bundle; **Open Scene** loads one back.
- **File → Clear Autosave** resets the next launch to the demo.
- Autosave can be disabled from the File menu.

### Importing models

**File → Import Model…** (`Ctrl+I`) or dropping a `.glb`/`.gltf` on the viewport imports a model:
node hierarchy → entities, primitives → mesh renderers, glTF materials → material assets.
Imported geometry is embedded in the scene bundle, so Save Scene As produces a self-contained file.
The import is a single undoable command. See [importing](importing.md) for the supported feature set.

In the desktop application the same screen uses native file I/O:

- **Ctrl+S / File → Save Scene** writes the bundle to the last opened or saved `.scene.json` (prompting once if there is none).
- **Ctrl+Shift+S / File → Save Scene As…** always opens the native save dialog.
- **Ctrl+E / File → Export Scene…** writes a copy to a destination you choose.
- **Ctrl+O / File → Open Scene…** uses the native open dialog; the file association for `.scene.json` is registered by the installer.
- Autosave still runs in the background, so a crash never loses the last edit.

## Play mode

While playing, the viewport uses the scene's primary camera, gizmos and selection outlines hide, and a PLAYING badge appears. Pause freezes simulation and scripts but keeps rendering; the transport button becomes Resume. Stop restores the authored scene and clears the selection.

Scripts can be edited while playing: **Save & Close** recompiles the asset and restarts live instances with their current props.

## Keyboard reference

`F1` opens the shortcut sheet inside the editor. Highlights:

```
Orbit/pan/look     Alt+LMB · MMB · RMB
Fly                WASD QE Shift
Focus              F
Gizmo              1 / 2 / 3
Undo/redo          Ctrl+Z / Ctrl+Y
Duplicate          Ctrl+D
Delete             Del
Save/New/Open      Ctrl+S / Ctrl+N / Ctrl+O
Save As            Ctrl+Shift+S
Export             Ctrl+E
Play/Pause         Ctrl+P  (F5 in the desktop menu)
Stop               Shift+F5
Grid               G
Rename             F2
```

The desktop shell owns these accelerators through its native menu and forwards the actions to the editor, so the menu and keyboard can never disagree. See [desktop](desktop.md).

## Troubleshooting

- **Black viewport** — check that WebGL2 is available (Help → About lists the GLSL version); the boot screen reports unsupported contexts explicitly.
- **Stutter on high-DPI displays** — DPR is capped at 2; disable bloom or shadows in the scene panel on weak GPUs.
- **Script does nothing** — scripts only run in play mode; check the console for compile errors, and confirm the component's script id exists in the asset browser.
- **Physics looks frozen** — bodies only simulate while playing; the inspector shows body/contact counts from the last simulation.
- **Lost my scene** — the last autosave restores on reload; exported `.astra.json` files are the durable option.
- **Desktop window is blank** — the packaged app needs `dist/`; run `npm run build` (or launch with `npm run desktop`, which builds first).
