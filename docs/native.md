# Native engine (C++20)

![native render](native-render.jpg)

`native/` is a **separate, dependency-free C++20 engine core** — no Electron, no browser, no
JavaScript. It is the start of the native path (milestone M6 in the
[gap analysis](engine-gap-analysis.md)), not a port of the TypeScript engine.

The first milestone is deliberately verifiable on any machine: instead of binding a GPU API that
cannot be tested without hardware, it ships a complete **software rasterizer**. Every push builds it
on Linux (gcc) and Windows (MSVC), runs the test suite and renders a frame whose PNG header and size
are asserted in CI.

## What exists today

| Layer | Implementation |
| --- | --- |
| Math | `Vec2/3/4`, column-major `Mat4` (perspective, ortho, lookAt), quaternions (axis-angle, Euler, slerp), TRS composition, AABB, ray/box intersection |
| Scene | Node graph with hierarchical transforms, meshes, PBR-ish materials, directional sun, sky, fog, post settings, scene bounds |
| Geometry | Cube, sphere, torus, cylinder, subdivided plane; **Wavefront OBJ importer** (v/vn/vt indices, n-gons, negative indices, generated normals) |
| Renderer | HDR software rasterizer: near-plane clipping, backface culling, perspective-correct interpolation, depth buffer, 1024² shadow map with 3×3 PCF, GGX specular + Lambert diffuse, ambient hemisphere, Fresnel sky reflection, height-independent distance fog, procedural sky with sun, ACES tone mapping, saturation/contrast/vignette, gamma encode, 2× SSAA |
| Output | PNG writer implemented from scratch (CRC32, Adler-32, stored-deflate blocks) — no zlib, no libpng |
| Apps | `astraforge` CLI (render to PNG, OBJ import, orbit camera) and `astraforge_shell`, a native Win32 window with orbit/zoom/wireframe/shadow toggles and PNG export |
| Tests | Self-contained C++ suite (math, primitives, OBJ, PNG, rasterizer, depth ordering, shadow deltas, scene graph) — tens of thousands of assertions, zero test frameworks |

## Build and run

```bash
# No cmake needed:
cd native
make            # builds build/astraforge and build/astra_tests
make test       # runs the suite
make render     # 1600x900 demo frame -> build/astraforge-demo.png

# Or with cmake:
cmake -S native -B build-native -DCMAKE_BUILD_TYPE=Release
cmake --build build-native --parallel
ctest --test-dir build-native --output-on-failure
```

```bash
./build/astraforge --width 1920 --height 1080 --ssaa 2 --out frame.png
./build/astraforge --obj model.obj --yaw 35 --pitch 18 --distance 6 --out model.png
./build/astraforge --info
```

`astraforge_shell` (Windows) opens the same scene in a native window: left-drag orbits, the wheel
zooms, `F5` toggles wireframe, `F6` toggles shadows, `S` writes `astraforge-native.png` and `Esc`
quits. It is compiled by the Windows CI job and shipped as an artifact.

## Pipeline

```
scene graph ──► instance list ──► shadow pass (ortho, 1024², PCF)
                              └─► main pass
                                     vertex: model → view-proj, normal → world
                                     clip:   near plane (w > ε), polygon fan
                                     raster: bbox, edge functions, depth test
                                     shade:  GGX + Lambert + ambient + sky reflection + fog
                                     post:   2× box downsample, ACES, grade, gamma
output: PNG (stored deflate) or Win32 GDI blit
```

Rendering the 1280×720 demo with 2× SSAA takes ~0.5 s on one core of the CI machine — a CPU
rasterizer is not a frame-rate renderer, and it is not pretending to be one.

## Verified behaviour

- Unit tests assert projection/look-at/quaternion identities against matrix results, ray/box hits,
  primitive bounds and winding, OBJ triangulation and generated normals, PNG CRC/Adler and header
  fields, depth ordering (a near cube occludes a far one), that shadows actually darken pixels, and
  that scene-graph transforms compose.
- CI renders a 1600×900 frame and fails if the PNG signature, dimensions or payload size are wrong.
- CI checks that every Windows executable is a real MZ/PE binary before uploading it.

## Honest limits (and the next steps)

Missing right now, in the order they will be tackled:

1. **GPU backend.** Vulkan (Windows/Linux) and D3D12. The software renderer is the reference path
   that keeps the scene/material/shading semantics testable without a GPU.
2. **Asset formats.** glTF/GLB (meshes, PBR materials, textures), textures/compression, skeletal
   animation.
3. **Runtime systems.** Jobs/threading, transform hierarchy updates on multiple cores, physics
   (the TypeScript engine has a solver; the native core has none yet).
4. **Editor.** The current native surface is a viewer, not an editor. The existing DOM editor stays
   the authoring tool until the native one exists.
5. **Platforms.** Windows shell exists; Linux/macOS window shells (X11/Cocoa) are next after the
   GPU backend.

What this is *not*: Unreal/Unity/Godot parity. See the
[gap analysis](engine-gap-analysis.md) for the full comparison and why the remaining work is a
team-and-years problem, not a weekend one.
