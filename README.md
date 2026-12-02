# AstraForge Engine

<p align="center"><img src="docs/branding/astraforge-engine-logo.jpg" alt="AstraForge Engine" width="520"></p>

**A realtime 3D engine and editor built from scratch in TypeScript on WebGL2 — shipped as a native Windows desktop application.** No three.js, no engine middleware, no runtime dependencies.

AstraForge ships a physically based renderer (procedural sky, cascaded shadow map with soft PCF, bloom, ACES tone mapping, FXAA), a sequential-impulse rigid body solver, keyframe animation, a spatial audio mixer, an input layer, a runtime scripting VM, a complete scene format, and an Unreal/Unity-style editor with hierarchy, inspector, viewport gizmos, asset browser, console and profiler — packaged with Electron into a signed-off NSIS installer and a portable `.exe`.

![editor](docs/editor.svg)

Brand assets live in [`docs/branding/`](docs/branding/) (`astraforge-engine-logo.png` is the full-resolution lockup; the same emblem drives the Windows `.exe`, the editor icon and the About panel).

## Two engines in this repository

| | Stack | Status |
| --- | --- | --- |
| **AstraForge Editor** | TypeScript + WebGL2 + Electron | Shipped: Windows `.exe`, glTF import, 67 tests |
| **AstraForge Native** | C++20, zero dependencies | Software rasterizer + Direct3D 11, glTF/GLB and OBJ import, PBR + textures, shadows, bloom, multithreaded, rigid-body physics, Win32 shell |

The native core is where the real-engine path starts — no browser, no JavaScript, no third-party
engine or math library. It renders textured, PBR-lit, shadowed frames through either a
multithreaded CPU rasterizer (verifiable on any machine) or Direct3D 11, imports glTF 2.0/GLB scenes
(node graphs, materials, PNG base-colour textures) as well as OBJ, and ships a native Win32 window on
Windows.

![native render](docs/native-render.jpg)

```bash
cd native && make test && make render    # gcc/clang, no cmake, no dependencies
```

Details: [native engine](docs/native.md) · [gap analysis vs Unreal/Unity/Godot](docs/engine-gap-analysis.md).

## Download (Windows)

**[⬇ Download the latest AstraForge Engine release — Windows x64](https://github.com/pathakvishesh89-collab/AstraForge-Engine/releases/latest)**

| Asset | Use |
| --- | --- |
| `AstraForge-Engine-Setup-<version>.exe` | NSIS installer — Start-menu shortcut, optional desktop shortcut, `.scene.json` file association, uninstaller |
| `AstraForge-Engine-Portable-<version>.exe` | Single-file portable build — run from anywhere, no install |

**Requirements:** Windows 10/11 x64, a GPU/driver with WebGL2 (any DX11-class card; software rendering falls back automatically). Everything the engine needs is inside the executable: no install of Node, no browser, no network access.

> Every tag builds the installers on `windows-latest` through [`.github/workflows/desktop.yml`](.github/workflows/desktop.yml) and attaches them to the release. Tags also run the full type-check and test suite before packaging, so a release cannot be produced from a red build.

## Build from source

```bash
npm install            # Node 20+ recommended
npm run dev            # browser dev server → http://localhost:5173
npm run desktop:dev    # Vite + the Electron shell, hot reload
npm run desktop        # production bundle + desktop shell
npm run dist:win       # NSIS installer + portable .exe in release/
npm run dist:linux     # AppImage
npm run dist:mac       # dmg
```

`npm run dist:win` works on Windows out of the box and cross-builds from Linux/macOS for the portable target. The CI workflow is the reference build: `npm ci && npm run build && npx electron-builder --win nsis portable --x64 --config desktop/electron-builder.yml`.

If you land in the editor and it is empty, open **File → Load Foundry Demo** (or press the demo card on the start overlay). **Astra Foundry** is a 64-entity scene with a crane, a turret, hovering drones, dynamic crates, forge spheres, animated lights and seven scripts. Press **Play** and fly the survey beacon with WASD.

## Desktop application

The desktop shell (`desktop/main.cjs` + `desktop/preload.cjs`) is a first-class host, not a browser wrapped in a window:

| Capability | Detail |
| --- | --- |
| Native window | Remembered size/position/maximised state, minimum layout size, dark title bar, GPU rasterisation, SwiftShader fallback for VMs |
| Application menu | File / Edit / View / Help with real accelerators (`Ctrl+N/O/S`, `Ctrl+Shift+S`, `Ctrl+E`, `Ctrl+Z/Y`, `Ctrl+D`, `Del`, `F5`, `Shift+F5`, `F1`, `F11`) that drive editor commands over IPC |
| File I/O | Native open/save dialogs, last-path memory, `Ctrl+S` overwrites in place, `Ctrl+Shift+S` saves as, `.scene.json` association |
| Process hygiene | Single-instance lock, window-state persistence in `userData`, uncaught-exception dialog, external links open in the system browser |
| Security | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, a four-method preload bridge, no remote URLs, no telemetry |
| Packaging | electron-builder asar bundle, NSIS installer (`allowElevation`, changeable install dir), portable target, AppImage and dmg targets, generated icons |

Details: [docs/desktop.md](docs/desktop.md).

## Feature matrix

| Area | What ships |
| --- | --- |
| Renderer | WebGL2 / GLSL ES 3.00, HDR `RGBA16F` target, GGX PBR, hemispheric ambient + procedural environment specular, up to 16 point and 8 spot lights, directional shadow map with soft PCF, bloom (5-level down/up sample chain), ACES/Reinhard/linear tone mapping, FXAA, vignette, exponential height fog, procedural sky with sun disk and haze |
| Scene | Entity/component world, hierarchy with world-space transforms, scene serialisation (tolerant v1 format), self-contained scene bundles (built-in meshes by id plus imported geometry, materials, scripts, animation clips), autosave, native JSON import/export |
| Import | **glTF 2.0 / GLB**: node hierarchies, multi-primitive meshes, generated normals, PBR materials, embedded textures, node animations; imported geometry is embedded in saved scenes so a project stays self-contained. See [importing](docs/importing.md) |
| Physics | Box/sphere/capsule colliders, static/dynamic/kinematic bodies, broad-phase sweep, SAT box manifolds, sequential impulses with friction and restitution, sleeping, raycasts, impulses and grounding queries |
| Animation | Keyframe clips with linear/step/eased interpolation, quaternion slerp for rotation tracks, looping, per-entity players, JSON round-trip |
| Audio | WebAudio graph with master/sfx/music/ambient buses, compressor, HRTF panner, procedural synthesised SFX (no audio files), listener sync with the active camera, unlock-on-gesture |
| Input | Keyboard/mouse/gamepad state with pressed/released edges, pointer delta/wheel, named action bindings and axes |
| Scripting | Plain `defaults` + lifecycle functions compiled at runtime with `new Function`, per-instance closure state, inspector-exposed props, hot reload, error isolation |
| Editor | Hierarchy with drag-reparenting and visibility, inspector with schema-driven widgets and undo/redo, viewport with orbit/fly camera, click picking, translate/rotate/scale gizmos and snapping, asset browser, log console, live profiler, application menus, native scene I/O, keyboard shortcuts |
| Desktop | Electron host with native dialogs, menus, window persistence, installer/portable builds and a tag-driven release pipeline |
| Tooling | TypeScript strict, Vite dev/build, Vitest suite (67 tests incl. a jsdom boot smoke test), content exporter, electron-builder packaging |
| Native core | C++20, dependency-free: software rasterizer with shadow map/PCF/GGX/bloom/ACES/SSAA and band-parallel threading, Direct3D 11 backend (hardware + WARP), glTF/GLB + OBJ import, PNG encoder **and** decoder (inflate), JSON parser, rigid-body physics, Win32 window shell, gcc + MSVC CI |

## Quick start (browser)

```bash
npm install
npm run dev        # dev server on 0.0.0.0:5173
npm run typecheck  # tsc --noEmit across packages, app and tests
npm test           # vitest run
npm run build      # typecheck + production bundle in dist/
npm run content    # export samples/astra-foundry.scene.json
```

Requires a WebGL2 capable browser (Chrome/Edge 56+, Firefox 51+, Safari 15+).

## Editor controls

| Action | Binding |
| --- | --- |
| Orbit | `Alt` + LMB, or MMB |
| Look | RMB (pointer lock, falls back to drag) |
| Fly | `W A S D`, `Q`/`E` down/up, `Shift` boost |
| Dolly | Mouse wheel |
| Select | LMB in the viewport, or click a hierarchy row |
| Focus | `F` |
| Gizmo | `1` translate, `2` rotate, `3` scale |
| Snap | Hold `Ctrl` while dragging a gizmo |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` |
| Duplicate / delete | `Ctrl+D` / `Del` |
| Save / save as / new / open | `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+N` / `Ctrl+O` |
| Import model (glTF / GLB) | `Ctrl+I`, or drop a `.glb` on the viewport |
| Export scene | `Ctrl+E` |
| Play / pause | `Ctrl+P` (`F5` in the desktop menu) |
| Stop | `Shift+F5` |
| Grid | `G` |
| Shortcuts | `F1` |

Scene edits autosave to `localStorage` and restore on the next launch. In the desktop app **File → Save Scene As…** writes a real `.scene.json` next to your project; **File → Export Scene…** always prompts for a destination.

## Repository layout

```
packages/math       vectors, quaternions, matrices, AABB, ray, curves, noise, colour
packages/core       ECS world, components, transforms, profiler, logging, scene (de)serialisation
packages/renderer   GL device, mesh/texture/material libraries, PBR + shadow + post passes, gizmos, picking
packages/physics    colliders, rigid bodies, contact generation and the impulse solver
packages/input      keyboard/mouse/gamepad state and named actions
packages/audio      buses, spatialisation and procedural synthesis
packages/animation  clips, tracks and player system
packages/scripting  script library, compiler and host
packages/runtime    Engine: fixed-step loop, play/edit lifecycle, scene mounting
content             "Astra Foundry" demo scene, materials, animations and scripts
apps/editor         the editor application (DOM/SVG UI, no framework)
desktop             Electron main/preload, icons and electron-builder configuration
native              C++20 engine core: math, scene, glTF/OBJ, CPU + D3D11 renderers, PNG codec, Win32 shell
scripts             content exporter, desktop dev launcher
tests               maths, world, physics, scripting, animation, glTF, editor and boot tests
.github/workflows   CI + tag-driven Windows/Linux desktop packaging
```

Dependencies point inwards only: `math ← core ← {renderer, physics, input, audio, animation, scripting} ← runtime ← content/editor ← desktop`. The editor never touches WebGL directly; the runtime owns the loop. The desktop host owns only OS concerns and never imports engine code.

## Architecture in one page

```ts
const engine = new Engine({ canvas });
engine.loadSceneBundle(createFoundryBundle());
engine.play();
```

Each frame the engine advances a fixed-step accumulator (`Time.tick`), steps physics and `onFixedUpdate` scripts at 120 Hz, then runs animation and `onUpdate` scripts once per rendered frame. Transforms are recomposed top-down, the renderer collects draw calls, builds shadow and light lists, renders into an HDR target, applies bloom and tone mapping into the back buffer, and overlays the grid, selection bounds and gizmos.

Editing and playing share the same world. `play()` snapshots the scene with `serializeScene`; `stop()` restores it, so playing can never corrupt authored data.

Details: [architecture](docs/architecture.md) · [renderer](docs/rendering.md) · [physics](docs/physics.md) · [scripting](docs/scripting.md) · [scene format](docs/scene-format.md) · [editor guide](docs/editor-guide.md) · [importing models](docs/importing.md) · [desktop](docs/desktop.md).

How this engine compares to Unreal, Unity and Godot — feature by feature, including what is missing and why — is documented in [engine gap analysis](docs/engine-gap-analysis.md).

## Scripting

Attach a script in the inspector, or create one from the asset browser:

```js
const defaults = {
  speed: 1.4,
  tint: '#ffb454',
};

function onStart(ctx) {
  ctx.log.info(`hello from ${ctx.entity}`, 'script');
}

function onUpdate(dt, ctx) {
  ctx.transform.rotation.multiply(
    Ast.Quat.fromAxisAngle(new Ast.Vec3(0, 1, 0), ctx.speed * dt)
  );
  ctx.transform.markDirty();
}
```

`defaults` becomes the inspector UI; every entry is also proxied on `ctx`. Lifecycle hooks: `onStart`, `onUpdate(dt, ctx)`, `onFixedUpdate(dt, ctx)`, `onDestroy(ctx)`. Runtime errors disable only the offending instance and are reported in the console.

## Testing and CI

67 tests cover vector/quaternion/matrix identities, ray–AABB and frustum maths, world hierarchy and cloning, scene round-trips of the full demo scene, rigid-body settling and raycasts, script lifecycle/hot reload, animation sampling, glTF/GLB parsing (accessors, matrix decomposition, strips, animation channels) and scene-bundle geometry round-trips, editor panel rendering/wiring in jsdom, and a full application boot against a stubbed WebGL2 context (scene load → render graph → play → import → restore).

```bash
npm test
```

The boot smoke test executes the real editor, runtime, renderer and physics against a fake GL context. It proves the wiring end to end — including shader program creation, the post chain, demo scripts and undo — without needing a GPU in CI.

The desktop pipeline ([`.github/workflows/desktop.yml`](.github/workflows/desktop.yml)) runs `npm ci`, the type-check, the test suite and the production build before electron-builder produces the Windows installer, the portable executable and a Linux AppImage. Packaging fails if the built `app.asar` is missing or implausibly small, if an executable is not a real MZ/PE binary, or if the packaged application fails its headless boot check (editor mounted, WebGL2 context acquired, `{"ok":true}`).

## Performance notes

- Single interleaved vertex buffer, one VAO per primitive, material sorting and frustum culling.
- Shadow pass renders only shadow casters within the light volume; the PBR shader receives per-draw uniforms from a cached material table.
- Physics sleeps bodies below a velocity threshold and only runs when playing.
- The editor renders continuously (animated content) but every expensive UI refresh is coalesced into the frame callback.
- Device pixel ratio is clamped to 2 so 4K/high-DPI screens stay interactive.
- The desktop shell enables GPU rasterisation, zero-copy, an ignored GPU blocklist and a SwiftShader fallback so the editor still opens on VMs and remote sessions.

## Status and limits

AstraForge is a complete, self-contained engine rather than a wrapper over an existing one. Known v1 limits:

- Capsule colliders are approximated by their bounding sphere for stability.
- glTF/GLB import covers static meshes, PBR materials and node animations; **skinned meshes, morph targets, FBX/OBJ and texture compression are not implemented** (tracked in the [gap analysis](docs/engine-gap-analysis.md)).
- Materials are per-surface PBR parameters (no node graph), scripts are plain JS (no TypeScript compilation at runtime).
- One shadow-casting directional light.
- The installers are not code-signed: Windows SmartScreen will show a "More info → Run anyway" prompt on first launch until a signing certificate is configured (`CSC_LINK` / `CSC_KEY_PASSWORD` in CI).

## License

**AstraForge Engine License 1.0** — a custom source-available licence: royalty-free use in commercial products with attribution ("Powered by AstraForge Engine"), no redistribution of the engine itself as a competing engine/SDK, and an explicit trademark clause. The full text is in [LICENSE](LICENSE) (`SPDX: LicenseRef-AstraForge-1.0`).
