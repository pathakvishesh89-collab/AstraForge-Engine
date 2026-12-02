<div align="center">

<img src="docs/branding/astraforge-engine-logo.jpg" width="360" alt="AstraForge Engine logo" />

# AstraForge Engine

**A native C++20 game engine built from scratch — editor, renderer, physics, scripting, and the tooling around them.**

No Unity, no Unreal, no Godot, no SDL, no OpenGL wrapper, no zlib, no libpng, no third-party math library.
Every subsystem in this repository is written here, compiled here, and verified in CI.

![C++20](https://img.shields.io/badge/C%2B%2B-20-6f5cff?style=for-the-badge&logo=cplusplus&logoColor=white)
![Renderer](https://img.shields.io/badge/renderer-CPU%20%2B%20D3D11-38d9ff?style=for-the-badge)
![Tests](https://img.shields.io/badge/tests-72k%20assertions%2C%200%20failures-36d399?style=for-the-badge)
![Editor](https://img.shields.io/badge/editor-scene%20tree%20%2B%20inspector%20%2B%20viewport-58c7a1?style=for-the-badge)
![Scripting](https://img.shields.io/badge/scripting-AstraScript%20VM-ffb545?style=for-the-badge)
![CI](https://img.shields.io/badge/CI-Linux%20%2B%20Windows-6f5cff?style=for-the-badge)
![License](https://img.shields.io/badge/license-AstraForge%20Engine-9aa6c4?style=for-the-badge)

</div>

---

## The home screen

The launcher is the front door: templates, your projects (scanned from disk), project creation, and one
key to open a world. It is painted by the engine's own software canvas, so the same pixels you see here are
what the Win32 window blits — and what CI renders and asserts on every push.

<div align="center">
<img src="docs/launcher-home.png" width="900" alt="AstraForge launcher home screen" />
</div>

## The editor

The engine has an editor, not just a window: **scene tree**, **inspector**, **3D viewport** with a
selection gizmo, **toolbar** with transform tools and play controls, **output console**, **filesystem
dock** and a status bar — laid out the way Godot/Unity/Unreal lay theirs out, painted by the engine's own
software canvas. It is `astraforge_editor.exe` on Windows and `--editor` on the CLI, and CI renders this
exact screen to a PNG and asserts it on every push.

<div align="center">
<img src="docs/editor.png" width="960" alt="AstraForge editor: scene tree, inspector, viewport and console" />
<br /><sub>Scene tree on the left · viewport with gizmo in the middle · inspector on the right · AstraScript output at the bottom · toolbar playing the project</sub>
</div>

| In the editor | What it does |
| --- | --- |
| Scene tree | Selects real nodes, shows depth and MESH/NODE type, counts them |
| + ADD NODE | Popover creating Cube / Sphere / Plane / Torus / Cylinder / Node3D, nested under the selection |
| Inspector | Position / rotation / scale steppers, material swatch, script status |
| Viewport | Real CPU render, orbit + zoom, `PERSPECTIVE` label, **draggable X/Y/Z gizmo** (move / rotate / scale) |
| Undo / redo | Scene + selection snapshots for adds, deletes, inspector edits, renames and gizmo drags (`Ctrl+Z`, `Ctrl+Y`, toolbar) |
| Rename | Click the name field or `F2`, type, `Enter` — duplicates rejected, undoable |
| Hot reload | Save `scripts/main.astra` while playing and the VM recompiles without losing play time |
| Toolbar | Select · Move · Rotate · Scale (`1`–`4`), Play / Pause / Stop (`Space`, `F5`), Reset camera (`F`) |
| Play mode | Runs `scripts/main.astra`, prints script output into the console, restores the scene on Stop |
| Scenes | `scenes/main.astra.scene` JSON (nodes, materials, transforms, sun, fog), saved with `Ctrl+S` |

Full guide: **[docs/editor.md](docs/editor.md)**.

## Real frames, rendered by this engine

<div align="center">
<table>
<tr>
<td width="50%"><img src="docs/native-render.jpg" alt="Engine render: PBR, shadows, bloom" /></td>
<td width="50%"><img src="docs/native-physics.jpg" alt="Engine render: rigid-body physics drop" /></td>
</tr>
<tr>
<td align="center"><sub>PBR shading, shadow map with PCF, sky, bloom, ACES, 2× SSAA</sub></td>
<td align="center"><sub>Rigid-body simulation in the engine's own solver, then rendered</sub></td>
</tr>
</table>
</div>

---

## Download — who builds the binaries?

Nobody builds them on a laptop. **GitHub Actions builds and publishes them**, from the source in this
repository, every time a version tag is pushed:

```
git tag v1.3.0 && git push origin v1.3.0
        │
        ▼
.github/workflows/release.yml
  ├── Linux runner (ubuntu-latest, gcc)    → AstraForge-v1.3.0-linux-x64.tar.gz
  ├── Windows runner (windows-latest, MSVC) → AstraForge-v1.3.0-windows-x64.zip
  └── publish job → GitHub Release for the tag + SHA256SUMS.txt
```

Each release ships **four** things:

| Asset | For |
| --- | --- |
| `AstraForgeSetup-<version>.exe` | Windows **installer** (Inno Setup): Start-menu + desktop shortcuts, uninstaller |
| `AstraForge-<version>-windows-x64.zip` | Windows **portable**: launcher, editor, viewer shell, CLI, tests, samples |
| `astraforge_<version>_amd64.deb` | Debian/Ubuntu **package** (`sudo apt install ./astraforge_*.deb`) |
| `AstraForge-<version>-linux-x64.tar.gz` | Linux **portable**: `bin/astraforge`, `bin/astra_tests`, samples |

**To install on a device:** open the [Releases page](../../releases) and either run the Windows installer,
`apt install` the `.deb`, or unpack the portable archive. The binaries are self-contained (MSVC runtime
DLLs come with Windows 10/11). Verify the download against the `SHA256SUMS.txt` attached to the release.

Every release is built from the exact tag and passes the full test suite *before* the archive is packed
(the release workflow runs `ctest`, plus a scripted smoke frame and a PE-header check on Windows).

---

## Quick start

### Windows (prebuilt launcher + shell)

```
astraforge_launcher.exe      → home screen (templates, projects, create, open)
astraforge_editor.exe        → the editor: scene tree, inspector, viewport, console, play mode
astraforge_shell.exe         → standalone viewer window (orbit, zoom, wireframe, shadows, PNG export)
astraforge.exe               → command-line renderer / importer / project tooling / headless editor
```

### From source

```bash
# No cmake needed (gcc/clang):
cd native
make            # build/astraforge + build/astra_tests
make test       # 72 000+ assertions
make render     # 1600x900 frame -> build/astraforge-demo.png

# Or with cmake (Windows uses MSVC):
cmake -S native -B build-native -DCMAKE_BUILD_TYPE=Release
cmake --build build-native --parallel
ctest --test-dir build-native --output-on-failure
```

```bash
# Home screen as a PNG (the exact pixels the launcher window shows)
./build/astraforge --home home.png

# Create a real project on disk from a template
./build/astraforge --new-project "MY WORLD" --template physics

# Run an AstraScript gameplay script, then render the result
./build/astraforge --script samples/orbit.astra --seconds 3 --out scripted.png

# Render a scene, import assets, go faster
./build/astraforge --template scene-3d --width 1600 --height 900 --ssaa 2 --out frame.png
./build/astraforge --gltf scene.glb --texture albedo.png --out imported.png
./build/astraforge --threads 4 --gpu --out gpu.png
```

---

## Templates & projects

| Template | What you get |
| --- | --- |
| **Empty project** | A lit deck, camera and sky. Nothing else — start from zero. |
| **3D scene** | Built-in geometry, PBR materials, sun + shadow map, sky, bloom. |
| **Physics playground** | Spheres dropped onto the stage and settled by the engine's rigid-body solver. |

A project is a real folder, not a database row:

```
~/AstraForge Projects/MY WORLD/
├── project.astra     # manifest: format, version, name, template, engine, dates
├── scenes/main.astra.scene # what the editor saves (nodes, materials, sun, fog)
├── scripts/main.astra      # AstraScript gameplay script (runs every frame)
└── README.md            # generated notes + the exact command to run it
```

`project.astra` is JSON parsed by the engine's own parser; the launcher scans the folder on every open
(`F5` refreshes). Opening a project launches the engine shell with that project's template **and its
script** (`--script scripts/main.astra`), so the world is already animating when the window appears.

**Launcher controls** — `←/→` pick a template · `↑/↓` pick a project · `Tab` focus the name field ·
`Enter` create or open · `F5` rescan the projects folder · `Esc` quit. Mouse works too.

---

## What is inside (all from scratch)

| Layer | Implementation |
| --- | --- |
| **Editor** | Main screen with menu bar, toolbar (transform tools + play/pause/stop), scene tree, inspector (transform + material + script), real viewport with selection gizmo, output/filesystem docks, status bar, scene JSON save/load, play mode with AstraScript console output. |
| **Launcher / UI** | Immediate-mode software canvas: rounded panels, gradients, glows, lines, an embedded 5×7 font, image blits, 2× supersampled output. Win32 window + PNG previews share one painter. |
| **Renderers** | CPU software rasteriser (HDR, near-plane clipping, perspective-correct interpolation, shadow map + 3×3 PCF, GGX + Lambert, textures, fog, procedural sky, bloom, ACES, SSAA, band-parallel threads) and a **Direct3D 11** backend (runtime HLSL, offscreen HDR target, WARP fallback). |
| **Importers** | glTF 2.0 / GLB (buffers, accessors, node graph, PBR materials, base-colour textures, generated normals) and Wavefront OBJ. |
| **Image codec** | PNG encoder **and** decoder written here: DEFLATE inflate, filters 0–4, colour types 0/2/4/6, bit depths 1–16. Plus JSON parser and base64, because a file format should not need a dependency. |
| **Math** | Vectors, column-major matrices, quaternions + slerp, TRS composition, AABB, ray/box, matrix decomposition. |
| **Scene** | Node graph with hierarchical transforms, meshes, PBR materials with texture slots, sun, sky, fog, post settings. |
| **Physics** | Rigid bodies (spheres/boxes), gravity, substepped contacts, impulse resolution, restitution, friction, resting threshold, energy queries. |
| **Animation** | glTF animation clips: keyframe tracks parsed from accessors, LINEAR/CUBICSPLINE sampling, quaternion slerp for rotation, name-based target resolution, `--animate` baking for frames. No skinning, morph targets or blending yet. |
| **Scripting** | AstraScript: hand-written lexer + recursive-descent parser + tree-walking interpreter with lexical scopes, functions/recursion, `if`/`while`, strings, a math stdlib, host bindings, step budget and a hard recursion cap. Bound to the scene graph (`set_position`, `set_rotation_y`, `set_scale`, …) and driven by the frame loop. |
| **Tooling** | CLI renderer/importer/project tooling, Win32 shell with orbit + toggles + PNG export, Win32 launcher, PNG preview paths for every UI surface. |

```
              ┌───────────────┐     ┌──────────────────┐
  .gltf/.glb ─►  glTF import  ├──┐  │  launcher (UI)   │
  .obj      ─►  OBJ import   ├──┴─►│  templates,      │
  .png      ─►  PNG decode   ─┘     │  projects, create│
              └───────────────┘     └────────┬─────────┘
                                             │ opens
                                    ┌────────▼─────────┐
                                    │   Scene graph    │
                                    │  nodes/materials │
                                    └────────┬─────────┘
                     ┌───────────────────────┴───────────────────────┐
             ┌───────▼────────┐                              ┌───────▼────────┐
             │ CPU rasterizer │  shadows · PBR · bloom       │  Direct3D 11   │
             │ band-threaded  │  ACES · SSAA · textures      │  WARP fallback │
             └───────┬────────┘                              └───────┬────────┘
                     └──────────────────┬────────────────────────────┘
                                ┌───────▼────────┐
                                │ PNG / Win32    │
                                │ window blit    │
                                └────────────────┘
```

---

## Scripting: AstraScript

Gameplay in AstraForge is written in **AstraScript**, a small language that ships inside the engine:
lexer → parser → tree-walking interpreter, all in `native/src/script.cpp`, bound to the real scene graph by
`native/src/gameplay.cpp`. It is not a roadmap item — it executes, it moves nodes, it is covered by tests,
and CI renders frames after running it.

```
let spin = 0;
let bob = 0;

fn update(dt) {
  spin = spin + dt * 0.9;
  bob = bob + dt * 2.2;
  set_position("Hero Sphere", 0, 1.05 + sin(bob) * 0.3, 0);
  set_rotation_y("Crates", spin);
  set_scale("Energy Core", 1 + sin(bob * 1.3) * 0.15);
}
```

That file is `scripts/main.astra` in every new project. Run it headless, or let the launcher open the world
with the script already ticking at ~60 Hz:

```bash
./build/astraforge --script samples/orbit.astra --seconds 3 --out scripted.png
astraforge_shell.exe --template scene-3d --script scripts\main.astra
```

<div align="center">
<img src="docs/scripting.png" width="720" alt="Frame rendered after 2.4 s of AstraScript animation" />
<br /><sub>The frame above was rendered <em>after</em> running <code>samples/orbit.astra</code>: the script hovered the sphere, spun the crate ring and pulsed the energy core. The camera was not touched.</sub>
</div>

| Part of the language | Status |
| --- | --- |
| Numbers, strings, `let`, assignment, block scoping | ✅ |
| `fn` declarations, recursion (200-frame depth limit), `return` | ✅ |
| `if` / `else if` / `else`, `while`, `and` / `or` / `not` | ✅ |
| `+ - * /`, comparisons, `==` on numbers and strings | ✅ |
| Math builtins (`sin`, `cos`, `sqrt`, `pow`, `clamp`, `min`, `max`, `floor`, `round`, `abs`, `random`), `print` | ✅ |
| Scene bindings: `set_position`, `move`, `get_position`, `set_rotation_y`, `set_scale`, `node_count` | ✅ |
| Frame globals `dt`, `time`, `frame`; host-registered functions and globals | ✅ |
| Arrays, maps, `for`, closures, string escapes/indexing | ❌ (next) |
| Input, audio, coroutines, hot reload | ❌ (next) |

**Errors don't take the engine down.** Syntax errors are reported at load time with a line number
(`line 3: expected ')' after the arguments`); runtime errors (`division by zero`, `unknown node 'Ghost'`,
`undefined variable 'spin'`) stop the script, show the message and keep the window alive. A runaway loop is
stopped by a step budget (500k evaluations per call, configurable) instead of freezing the process.

**C++ is still the escape hatch.** When you need something the VM doesn't expose, compile against the same
core (`Scene`, `Node`, `PhysicsWorld`, `Camera`, both renderers) exactly as before — the C++ module path is
documented in [docs/native.md](docs/native.md), and the VM itself is embeddable:

```cpp
GameplayRuntime runtime;
runtime.scene = &scene;                        // bindings resolve node names in this scene
runtime.loadFile("scripts/main.astra", &error); // compile
runtime.tick(1.0f / 60.0f);                     // update(dt) + dt/time/frame globals
```

Full language reference, grammar, bindings and limits: **[docs/scripting.md](docs/scripting.md)**.

---

## Animation: glTF clips actually play

The importer now keeps the keyframes it reads (times + translation / rotation / scale tracks, LINEAR and
CUBICSPLINE sampling) instead of only counting them, and `sampleAnimation()` writes them into the node
graph — quaternions are slerped, positions and scales are interpolated, `--animate <seconds>` bakes a
time before the frame is rendered.

```bash
./build/astraforge --gltf tests/assets/animated_cube.gltf --animate 0.45 --out animated.png
#  glTF       1 meshes, 12 triangles, 1 materials, 0 textures, 1 nodes
#  animation  Spin, t=0.45s, 1 track(s), 1 applied, 0 missing node(s)
```

<div align="center">
<img src="docs/animation.png" width="640" alt="glTF animation clip sampled at 0.45 s and rendered" />
<br /><sub>The cube above is the test asset's <code>Spin</code> clip sampled at 0.45 s, then rendered by the engine.</sub>
</div>

Tracks target nodes **by name** (the same lookup AstraScript uses), so a clip never dangles after the
scene is moved or wrapped by the importer. Missing targets are counted and reported, not silently ignored.

---

## Verified, not claimed

Every push runs `.github/workflows/native.yml` on **Ubuntu (gcc)** and **Windows (MSVC)**:

- builds the whole engine (core, CLI, tests, Win32 shell, Win32 launcher),
- runs **72 365 assertions** — math, primitives, OBJ, PNG encode **and** decode round-trips, JSON/base64,
  glTF import + animation sampling (slerped rotation, clamped ends, missing targets), texture sampling changing pixels, serial vs parallel bit-identical rendering, physics
  resting/stacking, launcher project creation + manifest parsing + hit testing, the AstraScript VM
  (arithmetic, scoping, recursion, error paths, step budget, scene bindings), the editor model (tree,
  selection, add/delete, inspector, undo/redo, rename, gizmo drags, hot reload, scene round-trip, play
  mode, hit-testing, painted pixels), depth ordering, shadows, post-processing,
- renders a 1600×900 frame and asserts the PNG signature, dimensions and payload,
- imports `native/tests/assets/textured_cube.gltf` and asserts mesh/triangle/material/texture/node counts,
- **runs AstraScript** (`samples/orbit.astra`, `samples/bounce.astra`), greps the update counts and printed
  output, and renders the frame the script produced,
- **plays a glTF animation clip** (`--animate 0.45` on the animated test asset), asserts the track/applied
  counts and renders the sampled frame,
- **renders the editor main screen** at 1600×900 with play mode on, asserts the PNG signature/size and greps
  the node count, play state and script status,
- **renders the launcher home screen** at 1280×720 and asserts the PNG,
- **creates a project** with `--new-project`, checks the folder + manifest on disk, re-scans and asserts
  the project count,
- renders a frame through **Direct3D 11 on WARP** and fails unless the GPU path really ran,
- verifies every Windows executable is a real MZ/PE binary before uploading it.

---

## Honest limits

- **GPU:** Direct3D 11 on Windows only (hardware or WARP). No Vulkan/D3D12, no Linux/macOS GPU path.
- **Scripting:** AstraScript is real but small — no arrays/maps/closures/`for` loops, no string escapes,
  no input/audio bindings, a tree-walking interpreter rather than a bytecode VM, and no hot reload.
- **Animation:** glTF rigid node animation plays (translation/rotation/scale tracks); no skeletal skinning,
  no morph targets, no blending/layers/state machine, no timeline editor.
- **Textures:** PNG only; no JPEG/KTX2, no normal maps/tangents, no mipmaps on the CPU path.
- **Physics:** sphere/box rigid bodies, contacts and friction; no rotation/torque, joints, or CCD.
- **Lighting:** one directional sun with one shadow map; no point/spot lights, no GI/probes.
- **Editor:** real but young — gizmo dragging is axis-only (no plane handles, local space or snapping) and
  rotation is Y-only; no multi-select, copy/paste or drag-and-drop re-parenting; no 2D workspace,
  asset-import UI, material editor or animation timeline. One script per project, attached to the scene
  rather than to single nodes.
- **Performance:** the CPU rasteriser is a correctness/reference path (≈0.5 s for 1280×720 with 2× SSAA),
  not a 144 Hz renderer. The D3D11 path is the interactive one.

Roadmap in order: scene-tree drag-and-drop + multi-select → AstraScript bytecode compiler and arrays/maps →
input & physics bindings → per-node scripts and an animation timeline → skeletal skinning + blending →
Vulkan backend → point/spot lights + shadow cascades → box rotation & joints in physics.

---

## Repository layout

```
native/
  include/astra/     math, scene, render, image, gltf, json, physics, ui, launcher, editor, gpu, font,
                     script (AstraScript VM), gameplay (VM ↔ scene bindings), animation (glTF clips)
  src/               engine core, renderers, importers, codecs, physics, UI painter, launcher,
                     script.cpp, gameplay.cpp, animation.cpp, editor.cpp
  samples/           orbit.astra, bounce.astra — runnable AstraScript examples
  app/               main.cpp (CLI), editor_win32.cpp (editor), launcher_win32.cpp (home screen),
                     win32_main.cpp (viewer shell)
  tests/             self-contained suite + test assets
  assets/            emblem, icons
  CMakeLists.txt     MSVC + gcc builds, ctest targets
  Makefile           dependency-free gcc/clang build
docs/                launcher + render screenshots, native engine guide, branding, gap analysis
installer/           astraforge.iss (Inno Setup), build-deb.sh (Debian package)
.github/workflows/   native.yml — Linux + Windows build, tests, frames, GPU, launcher, editor
                     release.yml — tag v* → Windows installer/zip + .deb/tarball → GitHub Release
```

Engine guide: [docs/native.md](docs/native.md) · Gap analysis vs Unreal/Unity/Godot:
[docs/engine-gap-analysis.md](docs/engine-gap-analysis.md)

---

## License

AstraForge Engine ships under the project's own custom license — see [LICENSE](LICENSE).
