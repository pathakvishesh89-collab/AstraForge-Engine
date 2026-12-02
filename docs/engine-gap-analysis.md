# AstraForge vs Unreal Engine, Unity and Godot

An honest capability comparison, plus what it would actually take to close each gap.

> **Read this first.** Godot is ~2.4 million lines of C++ maintained since 2014 by hundreds of
> contributors. Unreal is ~5 million lines plus ~100 GB of tools and content, built since 1998.
> Unity is closed source with thousands of engineers. AstraForge is a from-scratch engine written
> for this project: ~18,000 lines of TypeScript, one author, built in a handful of sessions.
>
> It is a real engine — its own renderer, physics, animation, audio, scripting VM, scene format,
> editor and desktop packaging — but it is **not** at parity with those products, and no honest
> claim can make it so. This document exists so the gap is measured instead of guessed.

## 1. The structural difference

| Dimension | Unreal 5 | Unity 6 | Godot 4 | AstraForge 1.1 |
| --- | --- | --- | --- | --- |
| Implementation language | C++ (modules), Blueprints | C++ core, C# scripting | C++ core, GDScript/C# | TypeScript |
| Graphics API | DX12, Vulkan, Metal + RT hardware | DX11/12, Vulkan, Metal | Vulkan, DX12, Metal, OpenGL | WebGL2 only |
| Compute shaders | Yes (Niagara, Lumen, post) | Yes | Yes (RenderingDevice) | **No** (WebGL2 has no compute) |
| Rendering model | Deferred + Nanite virtualised geometry + Lumen GI | Deferred/forward+, SRP, GPU Resident Drawer | Clustered forward+ | Forward, single pass + shadow map |
| Editor UI | Slate (C++) | UI Toolkit/IMGUI | Own immediate-mode UI | DOM/SVG |
| Distribution | Win/Mac/Linux/consoles/mobile | Same + consoles | Same + consoles | **Windows .exe** (desktop), browser |
| Extensibility | C++ plugins, Blueprints, marketplace | Packages, Asset Store | GDExtension, Asset Library | Source modules (fork) |

The single biggest consequence: **WebGL2 has no compute shaders, no storage buffers, no bindless
resources, no GPU timers and no ray tracing.** Anything in the table below that says "GPU driven"
or "compute based" is therefore impossible in the current renderer without moving to WebGPU,
Vulkan or DX12.

## 2. Renderer

| Capability | Unreal | Unity | Godot | AstraForge | Gap |
| --- | --- | --- | --- | --- | --- |
| Physically based BRDF | Full Disney/Substrate | Full | Full | GGX + hemispheric ambient + env specular | Small-ish (no clearcoat/sheen/transmission/anisotropy) |
| Image-based lighting | Lumen + reflection captures | Reflection probes, APV | Reflection probes + SDFGI | Procedural sky + analytic env term | Large (no probes, no baked/real GI) |
| Global illumination | Lumen (SW+RT), path tracer | Enlighten/APV/baking | SDFGI, VoxelGI, lightmaps | **None** (ambient only) | Very large |
| Shadows | Virtual shadow maps, CSM, RT | CSM, screen-space, ray-traced | CSM + soft shadows | 1 directional CSM, PCF | Large |
| Point/spot shadows | Yes, atlas | Yes | Yes, clustered | **No shadows** for point/spot | Medium |
| Clustered/deferred lighting | Yes | Yes | Clustered forward+ | Forward, per-object light list | Large at scale |
| Post processing | Dozens of effects, custom post graph | Volume stack, custom | Environment + compositor | Bloom, ACES, vignette, FXAA, saturation/contrast | Large |
| Anti-aliasing | TSR/TAA/MSAA/FXAA | TAA/MSAA/SMAA | TAA/FXAA/MSAA | FXAA only | Medium |
| Volumetrics | Volumetric fog, clouds | Volumetric fog | Volumetric fog | Height fog only | Medium |
| Water / terrain | Water system, landscape | Terrain tools, HDRP water | Terrain + water | **None** (mesh + height fog) | Large |
| Particles / VFX | Niagara | VFX Graph | GPUParticles | **None** | Large |
| Skinned meshes | Full, plus morph targets | Full | Full | **None** (static geometry only) | Large |
| GPU instancing / indirect | Yes | Yes | Yes | No (batched by mesh id) | Medium |
| Occlusion culling | Software + GPU | Umbra | Occluder instances | Frustum only | Medium |
| LOD / streaming | Nanite + HLOD + streaming | LOD groups + Addressables | LOD + visibility ranges | **None** | Large |
| Render pipeline customisation | Full source | SRP (URP/HDRP) | Compositor | Fork the renderer | Large |

## 3. Asset pipeline

| Capability | Unreal | Unity | Godot | AstraForge | Gap |
| --- | --- | --- | --- | --- | --- |
| glTF 2.0 import | Yes | Yes | Yes | **Yes (new in 1.1)** — GLB/glTF, meshes, PBR materials, embedded textures, node animations | Feature-level parity for static content |
| FBX / OBJ / USD | FBX, USD, Datasmith | FBX, OBJ, USD | FBX, OBJ, glTF, Blender | **No** | Large |
| Skinned/animated import | Yes | Yes | Yes | Animations parsed per node, **no skinning** | Large |
| Texture compression (BCn/ASTC) | Yes | Yes | Yes | **None** (RGBA8 only) | Large |
| Texture streaming / virtual textures | Yes | Yes | Partial | No | Large |
| Model reimport + source metadata | Yes | Yes | Yes | Import only (no re-import, no .meta) | Medium |
| Audio import (wav/ogg/mp3) | Yes | Yes | Yes | **Procedural synthesis only** (no file import) | Medium |
| Font import | Yes | Yes | Yes | No | Small |
| Animation retargeting | Yes | Yes | Yes (4.x) | No | Large |
| Asset dependency graph / cooker | Yes | Yes | Yes | No | Large |
| Thumbnails / previews | Yes | Yes | Yes | Procedural texture previews only | Small |

## 4. Editor and tools

| Capability | Unreal | Unity | Godot | AstraForge | Gap |
| --- | --- | --- | --- | --- | --- |
| Scene hierarchy + inspector | Yes | Yes | Yes | Yes | Parity for basics |
| Gizmos / snapping / focus | Yes | Yes | Yes | Yes | Parity |
| Undo/redo | Full, transactional | Full | Full | Command stack (most edits, imports) | Medium |
| Prefabs / scene instancing | Blueprints + levels | Prefabs, nested | Scenes + inherited | **No** | Large |
| Material editor | Node graph | Shader Graph | Visual shader | Parameter inspector only | Large |
| Animation editor | Sequencer | Timeline | AnimationPlayer editor | No timeline (scripts/API only) | Large |
| Terrain / foliage / landscape | Yes | Yes | Yes | No | Large |
| Level design tools (BSP/CSG) | Yes | ProBuilder | CSG nodes | No | Large |
| Particle editor | Niagara | VFX Graph | Particles editor | No | Large |
| Audio mixer | Yes | Yes | Yes | Programmatic buses only | Medium |
| UI system | UMG | uGUI/UI Toolkit | Control nodes | No in-engine UI (editor uses DOM) | Large (for game UI) |
| Navigation / navmesh | Yes | Yes | Yes | No | Large |
| Build & export UI | Yes | Yes | Yes | npm/electron-builder scripts | Medium |
| Live debugging / profiler | Yes | Yes | Yes | Log console + frame profiler | Medium |
| Multi-window / dockable layouts | Yes | Yes | Yes | Fixed dock layout | Small |
| Plugin/extension API | Yes | Yes | Yes | None (fork) | Large |
| Collaborative editing | Yes | Yes | Partial | No | Large |

## 5. Scripting and gameplay

| Capability | Unreal | Unity | Godot | AstraForge | Gap |
| --- | --- | --- | --- | --- | --- |
| Language | C++ / Blueprints | C# | GDScript / C# / C++ | JavaScript (plain functions) | Medium |
| Static typing / IDE support | Yes | Yes | Yes | None (no TS at runtime) | Medium |
| Debugger / breakpoints | Yes | Yes | Yes | No (console logs) | Large |
| Visual scripting | Blueprints | Bolt/Visual Graph | VisualScript (removed in 4) | No | Large |
| Hot reload | Yes | Yes (domain reload) | Yes | Scripts hot reload | Partial parity |
| Serialised properties | Yes | Yes | Yes | Schema-driven | Partial |
| Networking | Replication, RPCs | Netcode | High-level multiplayer | **No** | Large |
| Save/load, serialisation | Yes | Yes | Yes | Scene bundles + JSON | Good for single player |
| Input remapping | Enhanced Input | Input System | Input Map | Named actions/axes (code-defined) | Small |
| Physics API surface | Chaos (full) | PhysX/Havok | Jolt/Godot Physics | Custom impulse solver | Large |
| Character controller | Yes | Yes | Yes | No dedicated controller | Medium |
| Joints/constraints | Yes | Yes | Yes | No | Medium |
| CCD / convex hulls | Yes | Yes | Yes | **No** (box/sphere/capsule) | Medium |

## 6. Platform, production and ecosystem

| Capability | Unreal | Unity | Godot | AstraForge |
| --- | --- | --- | --- | --- |
| Console exports | Yes (licensed) | Yes | Yes (licensed) | No |
| Mobile exports | Yes | Yes | Yes | No |
| Web export | Yes (limited) | Yes | Yes | Browser build (editor + runtime) |
| Native desktop player export | Yes | Yes | Yes | Desktop editor; no standalone player builder |
| Code signing / notarisation | Tooling | Tooling | Tooling | CI hook documented, unsigned |
| Automated tests in CI | Yes | Yes | Yes | 67 tests + headless packaged-app boot check |
| Documentation | Extensive | Extensive | Extensive | 9 documents in `docs/` |
| Sample projects / marketplace | Huge | Huge | Growing | One demo scene |
| Multi-year LTS, support | Yes | Yes | Community | None |
| Team workflow (VCS, locking) | Yes | Yes | Partial | JSON scenes, no asset locking |

## 7. What "production level" actually requires

Closing the large gaps is not a code-style problem, it is a scale problem:

1. **A native renderer.** WebGPU first (compute + storage buffers, still cross-platform), then
   Vulkan/DX12 backends. This is where GI, volumetrics, particles, skinning and GPU culling live.
2. **A content pipeline.** FBX/USD import, texture compression, asset database with deterministic
   reimport, dependency tracking, cooking per platform.
3. **Editor depth.** Prefabs, material graph, animation timeline, terrain, UI builder, navmesh
   baking, build settings — each of these is weeks of work on its own.
4. **A runtime platform layer.** Window/input/audio devices, threading, file system, packaging and
   export templates for Windows/Linux/Android/web.
5. **QA and documentation.** A demo/benchmark suite, regression tests on real GPUs, and a manual.

Realistically: a small team, multiple years. Nothing in this repository pretends otherwise.

## 8. What has been done, and the order of what comes next

**Done (native, milestone 1):** C++20 engine core, software rasterizer (near-plane clipping,
perspective-correct interpolation, PCF shadow map, GGX + sky reflection, ACES, SSAA), OBJ import,
scratch-built PNG writer, Win32 window shell, gcc/MSVC CI that renders and verifies a frame.

**Done (editor, 1.0–1.1):** engine core (ECS, transforms, scene format), forward PBR renderer with shadow
map, bloom, ACES, FXAA, procedural sky, height fog, grid; rigid-body physics; keyframe animation;
spatial audio with synthesis; input; JavaScript scripting VM with hot reload; full editor
(hierarchy, inspector, gizmos, picking, asset browser, console, profiler, undo); desktop `.exe`
packaging with native menus/dialogs; CI that packages and headlessly boots the app;
**glTF/GLB import** with scene-embedded geometry.

**Next, in the order that removes the most "it doesn't feel like a real engine" per unit of work:**

| Milestone | Scope | Why first |
| --- | --- | --- |
| M2 — Asset depth | Skeletal meshes + GPU skinning, morph targets, tangents/bitangents, BCn/ASTC texture compression, OBJ import, texture/audio file import | Importing a character and seeing it animate is the single biggest credibility jump |
| M3 — Renderer depth | WebGPU backend with compute: clustered lights, TAA, SSAO/SSR, volumetrics, GPU particles, point/spot shadows, LOD + instancing, GPU timings | Turns "looks decent" into "looks modern" |
| M4 — Editor depth | Prefabs/instancing, material graph, animation timeline, terrain, UI builder, navmesh bake, build/export settings | Makes the editor feel complete instead of a viewer |
| M5 — Runtime and platforms | Standalone player export (Windows/Linux/Web), asset cooker, C#-style scripting or embedded Lua/QuickJS, networking | Turns the editor into a tool that ships games |
| M6 — Native core | C++/Rust core with Vulkan/DX12 backends, shared scene format | The only route to console-class performance. **In progress**: `native/` ships a dependency-free C++20 core with a software rasterizer *and* a Direct3D 11 backend (hardware + WARP), glTF 2.0/GLB + OBJ import, PNG encoder/decoder, textures, PBR + shadows + bloom, band-parallel threading and a Win32 shell — see [native engine](native.md) |

## 9. The native question, answered directly

A native engine was started in this repository instead of being argued about, and every claim about
it is checked by CI on two platforms:

- `native/` is a dependency-free C++20 engine core: software rasterizer **and** Direct3D 11 backend,
  glTF 2.0/GLB + OBJ import, PNG encode *and* decode (own inflate), textures, PBR shading, shadow
  map with PCF, bloom, ACES, SSAA, multithreaded rasterisation, Win32 window shell.
- CI builds it with gcc and MSVC, runs ~72 000 assertions, imports a glTF asset, renders a frame with
  the CPU rasterizer, and renders another frame through **Direct3D 11 on WARP** — so the GPU path is
  executed, not merely compiled.
- What it still is not: Vulkan/D3D12, skeletal animation, a full physics engine (only sphere/box
  rigid bodies with contacts), scripting, audio, a native editor, or console-class performance.
  Those are listed honestly in [native engine](native.md).

The TS/WebGL2 engine remains shipped as the editor application; the native core is the path that
replaces it, and it is no longer a promise — it has builds, tests and frames behind it.
