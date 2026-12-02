# Native engine (C++20)

![native render](native-render.jpg)

`native/` is the engine — a **dependency-free C++20 core** — no Electron, no browser, no JavaScript,
no third-party engine or math library. It is the only engine in this repository: the earlier
TypeScript/WebGL2 prototype was removed. Everything below is written from scratch: the
rasteriser, the PNG encoder *and* decoder (inflate included), the JSON parser, the glTF importer,
and the Direct3D 11 backend.

Two render paths share one scene representation:

| Path | Where | Status |
| --- | --- | --- |
| CPU software rasteriser | every platform, every CI job | reference path, verified by tests |
| Direct3D 11 | Windows (hardware, or WARP without a GPU) | compiled by the Windows CI job and rendered headless through WARP |

## What exists today

| Layer | Implementation |
| --- | --- |
| Math | `Vec2/3/4`, column-major `Mat4` (perspective, ortho, lookAt), quaternions (axis-angle, Euler, slerp), TRS composition, AABB, ray/box intersection, matrix decomposition |
| Scene | Node graph with hierarchical transforms, meshes, PBR materials with **texture slots**, directional sun, sky, fog, post settings, scene bounds, shadow-focus bounds |
| Geometry | Cube, sphere, torus, cylinder, subdivided plane; **Wavefront OBJ importer** (v/vn/vt, n-gons, negative indices, generated normals) |
| glTF 2.0 | **`.gltf` and `.glb` importer**: buffers (embedded data URIs, external files, GLB BIN chunk), accessors (strides, all component types, normalised), sparse rejection, node graph (TRS and matrix transforms, decomposed), meshes with multiple primitives, PBR metallic-roughness materials, base-colour textures, generated normals when absent |
| Images | **PNG decoder written from scratch**: DEFLATE inflater (stored, fixed and dynamic Huffman blocks), PNG filters 0–4, colour types 0/2/4/6, bit depths 1–16 (no interlacing). Plus the original PNG encoder (CRC32, Adler-32, stored deflate). Bilinear sampling with wrap addressing |
| CPU renderer | HDR software rasteriser: near-plane clipping, backface culling, perspective-correct interpolation, depth buffer, shadow map with 3×3 PCF, GGX specular + Lambert diffuse, sampler-based albedo textures (sRGB→linear), hemisphere ambient, Fresnel sky reflection, distance fog, procedural sky with sun, **bloom**, ACES tone mapping, saturation/contrast/vignette, gamma encode, up to 3× SSAA, **multithreaded by screen bands** |
| GPU renderer | **Direct3D 11**: runtime-compiled HLSL (GGX, PCF shadow map, sky, fog, textures), offscreen HDR render target, depth-only shadow pass, readback → same tone-mapping/post path as the CPU renderer. Falls back to WARP when there is no hardware device, so it renders headless in CI |
| Physics | Rigid bodies (spheres/boxes): gravity, fixed substeps, ground and pair contacts with impulse resolution, restitution, Coulomb-ish friction, resting threshold, energy query. `--drop <seconds>` simulates a drop and renders the result |
| Animation | glTF clips parsed from accessor data (LINEAR and CUBICSPLINE), sampled by name into node TRS with quaternion slerp (`src/animation.cpp`), `--animate` bakes a time for still frames. No skinning/morph targets/blending |
| Scripting | **AstraScript** — lexer, recursive-descent parser and tree-walking interpreter (`src/script.cpp`); `GameplayRuntime` (`src/gameplay.cpp`) binds node transforms by name and drives `update(dt)` from the frame loop |
| Editor | Main screen (`src/editor.cpp`, `app/editor_win32.cpp`): menu bar, toolbar with transform tools, undo/redo and play/pause/stop, scene tree, inspector with transform steppers, rename field, material/script sections, real viewport with a draggable X/Y/Z gizmo (move/rotate/scale) plus orbit/zoom, output + filesystem docks, status bar, `scenes/main.astra.scene` JSON save/load, undo/redo snapshots, script hot reload, play mode that runs AstraScript and pipes `print()` into the console |
| Launcher / UI | Software UI canvas (rounded panels, gradients, glows, embedded 5x7 font, image blits, 2x supersampling), project browser that scans a projects folder, real project creation with a `project.astra` manifest, template cards, mouse + keyboard, Win32 launcher window |
| Apps | `astraforge` CLI, `astraforge_launcher` (home screen, Windows), `astraforge_shell` (engine window: orbit/zoom, `F5` wireframe, `F6` shadows, `S` saves a PNG, `Esc` quits) |
| Tests | Self-contained C++ suite (math, primitives, OBJ, PNG encode + decode, JSON/base64, glTF import, texture sampling, multithreaded vs serial equality, rasteriser, depth ordering, shadows, post) — over 72 000 assertions, zero test frameworks |
| Build | `Makefile` (gcc/clang) and `CMakeLists.txt` (MSVC + gcc, static CRT on Windows, ctest targets) |

Rigid-body simulation feeding the renderer (`--drop 3.5`):

![physics drop](native-physics.jpg)

## Build and run

```bash
cd native
make            # build/astraforge and build/astra_tests
make test       # full suite
make render     # 1600x900 demo frame -> build/astraforge-demo.png

# or with cmake
cmake -S native -B build-native -DCMAKE_BUILD_TYPE=Release
cmake --build build-native --parallel
ctest --test-dir build-native --output-on-failure
```

```bash
# launcher home screen as a PNG (the same pixels the Win32 launcher blits)
./build/astraforge --home home.png

# create a real project folder from a template
./build/astraforge --new-project "MY WORLD" --template physics

# built-in demo scene (textured, shadowed, bloomed)
./build/astraforge --width 1920 --height 1080 --ssaa 2 --out frame.png

# import a glTF/GLB scene with materials and textures
./build/astraforge --gltf scene.glb --width 1600 --height 900 --out scene.png

# OBJ, textures, camera and threading control
./build/astraforge --obj model.obj --texture albedo.png --yaw 35 --pitch 18 --distance 6 --out model.png
./build/astraforge --threads 4 --ssaa 3 --out big.png
./build/astraforge --gpu --out gpu.png          # Direct3D 11 (Windows); --gpu-fallback allows CPU
./build/astraforge --info                       # capabilities, adapters, importer list
```

CLI flags: `--out --width --height --scene --obj --gltf/--glb --texture --yaw --pitch --distance
--ssaa --threads --wireframe --no-shadows --gpu --gpu-fallback --drop --template --home --script --seconds --animate --version
--editor <png> --editor-project <dir> --editor-select <node> --editor-tool <t> --editor-play --editor-seconds <n>
--new-project --projects --info`.

Templates: `empty` (bare lit deck), `scene-3d` (geometry, PBR, shadows, sky, bloom) and `physics`
(spheres settled by the rigid-body solver). `--home` renders the launcher home screen for a given
`--projects` folder, which is also how CI verifies the UI without a display.

## Pipeline

```
scene graph ──► instance list ──► shadow pass (ortho fitted to the visible objects, PCF)
                              └─► main pass
                                     vertex: model → view-proj, normal → world
                                     clip:   near plane (w > ε), polygon fan
                                     raster: bbox, edge functions, depth test (banded across threads)
                                     shade:  albedo × texture, GGX + Lambert, ambient + sky reflection, fog
                                     post:   bloom (bright pass + separable blur), SSAA resolve,
                                             ACES, grade, gamma
output: PNG, Win32 GDI blit, or D3D11 readback → the same post path
```

The shadow frustum is fitted to the scene *excluding* very large surfaces (the 400-unit ground
plane), otherwise the map would be spent on empty space; that change alone turned flat, invisible
shadows into the framed shadows in the render above.

## Verified behaviour

- 72 000+ assertions pass locally (`make test`) and in CI (`ctest`): matrix/quaternion identities,
  primitive winding and bounds, OBJ triangulation, PNG CRC/Adler/header, **PNG round-trip through the
  encoder *and* decoder with zero pixel mismatches**, JSON/base64 parsing, glTF import counts and
  texture binding, texture sampling changing shaded pixels, multithreaded rendering being
  **bit-identical** to single-threaded, rigid-body free fall, resting and stacking in the physics
  solver, depth ordering, shadow darkening, post-processing range.
- The decoder was additionally checked against images produced by ImageMagick (dynamic Huffman,
  4-bit greyscale palette-free, filters): **0 mismatching pixels** compared to ImageMagick's own raw
  output.
- CI renders a 1600×900 frame on Linux and a 1280×720 frame on Windows, asserting PNG signature,
  dimensions and payload size.
- CI imports `native/tests/assets/textured_cube.gltf` and asserts the exact mesh/triangle/material/
  texture/node counts.
- CI runs the Direct3D 11 path headless through WARP and fails unless the backend actually rendered.
- CI checks that every Windows executable is a real MZ/PE binary before uploading it.

## Honest limits (what is still missing)

This is a real renderer and a real asset pipeline, but it is **not** yet Unreal/Unity/Godot:

1. **GPU coverage.** Direct3D 11 on Windows only. No Vulkan/D3D12, no Linux/macOS GPU path, and the
   Win32 shell still presents the CPU renderer.
2. **Import coverage.** glTF 2.0 (static meshes, materials, base-colour textures) and OBJ. No
   FBX/USD/Blender files, no JPEG/KTX2/Basis textures yet, no glTF animations/skins/morph targets
   (they are counted and reported, not played), no tangents/normal maps.
3. **Runtime systems.** Physics is present but minimal (sphere/box bodies, gravity, ground and pair
   contacts; no rotation/torque, joints, or continuous collision). Scripting is AstraScript only (no
   arrays/maps/closures/`for`, no input/audio bindings, no hot reload; see [scripting](scripting.md)), no
   audio, no input mapping, no scene serialization format of our own.
4. **Editor.** Real (scene tree, inspector with rename, draggable gizmo, undo/redo, hot reload, viewport,
   console, play mode, scene JSON save/load), but with no multi-select, copy/paste or drag-and-drop
   re-parenting, no plane/local-space gizmo handles, no 2D workspace, asset-import UI, material editor or
   animation timeline. See [editor](editor.md).
5. **Scripting.** AstraScript is shipped and executes in the CLI and the shell (`--script`), but it is a
   tree-walking interpreter with a small standard library. No bytecode compiler, no arrays/maps/closures,
   no `for` loops, no string escapes, no input or audio bindings, no hot reload. See
   [scripting](scripting.md).
6. **Animation.** glTF translation/rotation/scale clips play (sampled by name, slerped rotations), but there
   is no skeletal skinning, no morph targets, no blending/layers, no state machine and no timeline.
7. **Scale.** Single directional light with one shadow map; no point/spot lights, no GI/probes, no
   post stack beyond bloom + tonemap/grade, no LOD/streaming, no instancing batching on the CPU path.

The CPU rasteriser is a correctness/reference path — it is fast enough for stills (≈0.5 s for
1280×720 with 2× SSAA on two cores), not for interactive frame rates.
