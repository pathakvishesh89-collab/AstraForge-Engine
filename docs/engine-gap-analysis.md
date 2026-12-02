# AstraForge vs Unreal Engine, Unity and Godot

An honest capability comparison for the **native C++20 engine in this repository**, plus what each gap
would actually take to close.

> **Context.** Godot is ~2.4 million lines of C++ maintained since 2014 by hundreds of contributors.
> Unreal is ~5 million lines plus ~100 GB of tools, since 1998. Unity is closed source with thousands of
> engineers. AstraForge is a from-scratch engine written for this project: ~20,000 lines of C++20, one
> author, built in a handful of sessions. Everything it claims is compiled and tested in CI on Linux and
> Windows — but it is **not** at parity with those products, and this document exists so the gap is
> measured instead of guessed.
>
> The earlier TypeScript/WebGL2 prototype that lived in this repository was **removed**; the native core
> replaced it. Older comparisons written for that prototype no longer apply.

## 1. Structural comparison

| Dimension | Unreal 5 | Unity 6 | Godot 4 | **AstraForge (this repo)** |
| --- | --- | --- | --- | --- |
| Implementation | C++ modules + Blueprints | C++ core + C# | C++ core + GDScript/C# | **C++20, zero dependencies** |
| Graphics API | DX12, Vulkan, Metal, RT | DX11/12, Vulkan, Metal | Vulkan, DX12, Metal, GL | **D3D11 (Windows) + CPU rasteriser** |
| Shading model | Deferred, Nanite, Lumen | Deferred/forward+, SRP | Clustered forward+ | **Forward: GGX + Lambert, PCF shadows, bloom, ACES** |
| Textures | Streaming, virtual texturing | Streaming + variants | Streaming + VRAM compression | **PNG, sRGB sampling (no mips yet)** |
| Animation | Skeletal, morph, sequencer | Skeletal, timeline | Skeletal, AnimationTree | **glTF TRS clips (no skinning yet)** |
| Physics | Chaos (full) | PhysX (full) | Jolt/Godot Physics | **Sphere/box bodies, contacts, friction** |
| Scripting | C++ / Blueprints / Verse | C# / Burst | GDScript / C# / GDExtension | **AstraScript (own VM) + C++ modules** |
| Editor | Full DCC-class editor | Full editor | Full editor | **Editor: tree, inspector, viewport, console, play mode** |
| Platforms | Win/Mac/Linux/consoles/mobile | Same | Same | **Windows (shell + launcher), Linux CLI** |
| Distribution | Source + binary | Closed | Source | **Source, custom license** |
| Verification in CI | Internal | Internal | Public CI | **Two OSes: tests, frames, glTF import, D3D11 WARP, launcher** |

## 2. Gap by gap

| Area | Current state | What closing it needs |
| --- | --- | --- |
| **GPU coverage** | D3D11 offscreen renderer (hardware + WARP), CPU reference path | Vulkan + D3D12 backends, pipeline caching, GPU memory management, frame graph |
| **Materials** | PBR metallic-roughness, base-colour textures, emissive, fog | Normal/ORM maps, tangents, IBL probes, shadow cascades, point/spot lights |
| **Assets** | glTF 2.0/GLB + OBJ, PNG (own codec), JSON (own parser) | FBX/USD, KTX2/Basis, JPEG, asset database with GUIDs and hot reload |
| **Scripting** | AstraScript interpreter (numbers/strings, functions, recursion, `if`/`while`, math stdlib, six scene bindings, step budget) — no arrays, maps, closures, input or audio | Bytecode compiler, arrays/maps, string library, input/physics bindings, hot reload, coroutines |
| **Animation** | glTF translation/rotation/scale clips are parsed and sampled into node transforms (slerped, clamped); no skinning or morph targets | Skinning (CPU + GPU), joint palettes, morph weights, blending layers, state machine, timeline |
| **Physics** | Rigid bodies with gravity, contacts, impulses, friction | Inertia tensors and rotation, joints/constraints, broadphase, CCD, character controller |
| **Scripting** | AstraScript: lexer, parser, tree-walking VM with functions/recursion/`if`/`while`, math stdlib, six scene bindings, step budget, console output in the editor — plus C++ modules | Bytecode compiler, arrays/maps/closures, input + physics bindings, hot reload, per-node scripts |
| **Editor** | Scene tree, inspector with transform steppers and renaming, draggable X/Y/Z gizmo, undo/redo, hot reload, play/pause/stop with AstraScript output, scene JSON save/load, output/filesystem docks | Multi-select, copy/paste, drag-and-drop re-parenting, plane/local-space handles, 2D workspace, asset-import UI, material/shader editors, animation timeline |
| **Editor: what is still missing** | Multi-select, copy/paste, drag-and-drop re-parenting, plane/local-space gizmo handles, snapping, 2D workspace, asset-import UI, material/shader editors, animation timeline | Those are UI work on top of the existing scene/serialisation + undo layer, not new engine subsystems |
| **Audio / input** | Not implemented | Mixer + decoding, action mapping, gamepad support |
| **Scale** | Single sun + one shadow map, no LOD/streaming, O(n²) physics pairs | Job system, culling, LOD, streaming, batching, GPU-driven rendering |

## 3. What "real" means here

Nothing in this repository is a screenshot from another engine, and nothing is stubbed into a claim:

- The frames in the README are produced by `astraforge` on the CPU rasteriser (and the D3D11 path is
  executed headlessly in CI through WARP).
- The launcher UI is painted by the engine's canvas; CI renders it to PNG and asserts size and content.
- Projects are real directories with a manifest the engine parses; CI creates one and re-scans it.
- The PNG decoder, JSON parser, deflate inflater, font, physics solver and rasteriser are all in `native/`.

## 4. Roadmap

1. **AstraScript depth** — a bytecode compiler plus arrays/maps/closures/`for`, string library, input and
   physics bindings, hot reload. (The interpreter itself now ships: gameplay no longer needs a rebuild.)
2. **glTF animation + skinning** — play the animation tracks the importer already parses.
3. **Native editor** — viewport, hierarchy, inspector, gizmos, save/load.
4. **Vulkan backend** — portable GPU path beyond Windows.
5. **Lighting depth** — cascaded shadow maps, point/spot lights, IBL.
6. **Physics depth** — rotational dynamics, joints, character controller.
