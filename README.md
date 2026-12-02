<div align="center">

<img src="docs/branding/astraforge-engine-logo.jpg" width="360" alt="AstraForge Engine logo" />

# AstraForge Engine

**A native C++20 game engine and launcher built from scratch — renderer, asset pipeline, physics and UI.**

No Unity, no Unreal, no Godot, no SDL, no OpenGL wrapper, no zlib, no libpng, no third-party math library.
Every subsystem in this repository is written here, compiled here, and verified in CI.

![C++20](https://img.shields.io/badge/C%2B%2B-20-6f5cff?style=for-the-badge&logo=cplusplus&logoColor=white)
![Renderer](https://img.shields.io/badge/renderer-CPU%20%2B%20D3D11-38d9ff?style=for-the-badge)
![Tests](https://img.shields.io/badge/tests-72k%20assertions%2C%200%20failures-36d399?style=for-the-badge)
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

## Quick start

### Windows (prebuilt launcher + shell)

```
astraforge_launcher.exe      → home screen (templates, projects, create, open)
astraforge_shell.exe         → the engine window (orbit, zoom, wireframe, shadows, PNG export)
astraforge.exe               → command-line renderer / importer / project tooling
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
└── README.md         # generated notes + the exact command to re-render it
```

`project.astra` is JSON parsed by the engine's own parser; the launcher scans the folder on every open
(`F5` refreshes). Opening a project launches the engine shell with that project's template.

**Launcher controls** — `←/→` pick a template · `↑/↓` pick a project · `Tab` focus the name field ·
`Enter` create or open · `F5` rescan the projects folder · `Esc` quit. Mouse works too.

---

## What is inside (all from scratch)

| Layer | Implementation |
| --- | --- |
| **Launcher / UI** | Immediate-mode software canvas: rounded panels, gradients, glows, lines, an embedded 5×7 font, image blits, 2× supersampled output. Win32 window + PNG previews share one painter. |
| **Renderers** | CPU software rasteriser (HDR, near-plane clipping, perspective-correct interpolation, shadow map + 3×3 PCF, GGX + Lambert, textures, fog, procedural sky, bloom, ACES, SSAA, band-parallel threads) and a **Direct3D 11** backend (runtime HLSL, offscreen HDR target, WARP fallback). |
| **Importers** | glTF 2.0 / GLB (buffers, accessors, node graph, PBR materials, base-colour textures, generated normals) and Wavefront OBJ. |
| **Image codec** | PNG encoder **and** decoder written here: DEFLATE inflate, filters 0–4, colour types 0/2/4/6, bit depths 1–16. Plus JSON parser and base64, because a file format should not need a dependency. |
| **Math** | Vectors, column-major matrices, quaternions + slerp, TRS composition, AABB, ray/box, matrix decomposition. |
| **Scene** | Node graph with hierarchical transforms, meshes, PBR materials with texture slots, sun, sky, fog, post settings. |
| **Physics** | Rigid bodies (spheres/boxes), gravity, substepped contacts, impulse resolution, restitution, friction, resting threshold, energy queries. |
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

## Scripting: how you actually build a game with it

**Today: gameplay is C++.** Projects are compiled against the engine core — the same `Scene`, `Node`,
`Camera`, `PhysicsWorld` and renderer types the engine itself uses. That is exactly how Unreal (C++),
Unity (C#/Burst) and Godot (GDExtension) expose their native layer, and it is the honest answer right
now: there is **no embedded scripting VM yet**, so nothing pretends `.astra` scripts run.

A gameplay module looks like this:

```cpp
#include "astra/physics.hpp"
#include "astra/render.hpp"

using namespace astra;

int main() {
  Scene scene;                                   // your world
  PhysicsWorld physics;                          // your simulation
  RigidBody ball;
  ball.shape = RigidBody::Shape::Sphere;
  ball.position = {0.0f, 6.0f, 0.0f};
  physics.addBody(ball);

  Camera camera;
  camera.target = {0.0f, 1.0f, 0.0f};
  orbitCamera(camera, 35.0f, 18.0f, 9.0f);

  Framebuffer frame;
  frame.resize(1280, 720);
  for (int tick = 0; tick < 240; ++tick) {
    physics.step(1.0f / 60.0f);                  // simulate
    scene.roots[0].transform.position = physics.bodies[0].position;  // drive the node
    renderScene(scene, camera, frame);           // render: CPU or D3D11
  }
}
```

**Next: AstraScript** — a small, real bytecode VM (lexer → parser → compiler → VM) planned as the
in-editor scripting language, with bindings to `Scene`, input, audio and physics. It is on the roadmap
below, not in this build; the launcher and docs will only advertise it once it executes scripts.

---

## Verified, not claimed

Every push runs `.github/workflows/native.yml` on **Ubuntu (gcc)** and **Windows (MSVC)**:

- builds the whole engine (core, CLI, tests, Win32 shell, Win32 launcher),
- runs **72 146 assertions** — math, primitives, OBJ, PNG encode **and** decode round-trips, JSON/base64,
  glTF import, texture sampling changing pixels, serial vs parallel bit-identical rendering, physics
  resting/stacking, launcher project creation + manifest parsing + hit testing, depth ordering, shadows,
  post-processing,
- renders a 1600×900 frame and asserts the PNG signature, dimensions and payload,
- imports `native/tests/assets/textured_cube.gltf` and asserts mesh/triangle/material/texture/node counts,
- **renders the launcher home screen** at 1280×720 and asserts the PNG,
- **creates a project** with `--new-project`, checks the folder + manifest on disk, re-scans and asserts
  the project count,
- renders a frame through **Direct3D 11 on WARP** and fails unless the GPU path really ran,
- verifies every Windows executable is a real MZ/PE binary before uploading it.

---

## Honest limits

- **GPU:** Direct3D 11 on Windows only (hardware or WARP). No Vulkan/D3D12, no Linux/macOS GPU path.
- **Scripting:** none embedded yet (see above); C++ modules are the current route.
- **Animation:** no skeletal/morph animation, no glTF animation playback yet (tracks are counted, not played).
- **Textures:** PNG only; no JPEG/KTX2, no normal maps/tangents, no mipmaps on the CPU path.
- **Physics:** sphere/box rigid bodies, contacts and friction; no rotation/torque, joints, or CCD.
- **Lighting:** one directional sun with one shadow map; no point/spot lights, no GI/probes.
- **Editor:** the launcher is real; a full scene editor (viewport gizmos, inspector, asset browser) is the
  next milestone, not this one.
- **Performance:** the CPU rasteriser is a correctness/reference path (≈0.5 s for 1280×720 with 2× SSAA),
  not a 144 Hz renderer. The D3D11 path is the interactive one.

Roadmap in order: AstraScript VM → glTF animation + skinning → native editor viewport → Vulkan backend →
point/spot lights + shadow cascades → box rotation & joints in physics.

---

## Repository layout

```
native/
  include/astra/     math, scene, render, image, gltf, json, physics, ui, launcher, gpu, font
  src/               engine core, renderers, importers, codecs, physics, UI painter, launcher
  app/               main.cpp (CLI), win32_main.cpp (engine shell), launcher_win32.cpp (home screen)
  tests/             self-contained suite + test assets
  assets/            emblem, icons
  CMakeLists.txt     MSVC + gcc builds, ctest targets
  Makefile           dependency-free gcc/clang build
docs/                launcher + render screenshots, native engine guide, branding, gap analysis
.github/workflows/   native.yml — Linux + Windows build, tests, frames, GPU, launcher
```

Engine guide: [docs/native.md](docs/native.md) · Gap analysis vs Unreal/Unity/Godot:
[docs/engine-gap-analysis.md](docs/engine-gap-analysis.md)

---

## License

AstraForge Engine ships under the project's own custom license — see [LICENSE](LICENSE).
