# AstraForge Engine

A production-shaped realtime 3D engine and editor built from scratch in TypeScript on **WebGL2** — no three.js, no engine middleware, **zero runtime dependencies**.

AstraForge ships a physically based renderer (image-based sky, cascaded shadow map, bloom, ACES tone mapping), a sequential-impulse rigid body solver, skeletal-free keyframe animation, a spatial audio mixer, an input system, a runtime scripting layer compiled from plain JavaScript, a complete asset pipeline, and an Unreal/Unity-style editor with hierarchy, inspector, viewport gizmos, asset browser, console and profiler.

![editor](docs/editor.svg)

```bash
npm install
npm run dev          # http://localhost:5173
```

Open the preview, and you land in **Astra Foundry** — a demo scene with a crane, a turret, hovering drones, dynamic crates, forge spheres, animated lights and scripts. Press **Play** and fly the survey beacon with WASD.

## Feature matrix

| Area | What ships |
| --- | --- |
| Renderer | WebGL2 / GLSL ES 3.00, HDR `RGBA16F` target, GGX PBR, hemispheric ambient + procedural environment specular, up to 16 point and 8 spot lights, directional shadow map with soft PCF, bloom (5-level down/up sample chain), ACES/Reinhard/linear tone mapping, FXAA, vignette, exponential height fog, procedural sky with sun disk and haze |
| Scene | Entity/component world, hierarchy with world-space transforms, scene serialisation (v1.1), self-contained scene bundles (meshes by id, materials, scripts, animation clips), autosave, JSON import/export |
| Physics | Box/sphere/capsule colliders, static/dynamic/kinematic bodies, broad-phase sweep, SAT box manifolds, sequential impulses with friction and restitution, sleeping, raycasts, impulses and grounding queries |
| Animation | Keyframe clips with linear/step/eased interpolation, quaternion slerp for rotation tracks, looping, per-entity players, JSON round-trip |
| Audio | WebAudio graph with master/sfx/music/ambient buses, compressor, HRTF panner, procedural synthesised SFX (no audio files), listener sync with the active camera, unlock-on-gesture |
| Input | Keyboard/mouse/gamepad state with pressed/released edges, pointer delta/wheel, named action bindings and axes |
| Scripting | Plain `defaults` + lifecycle functions compiled at runtime with `new Function`, per-instance closure state, inspector-exposed props, hot reload, error isolation |
| Editor | Hierarchy with drag-reparenting and visibility, inspector with schema-driven widgets and undo/redo, viewport with orbit/fly camera, click picking, translate/rotate/scale gizmos and snapping, asset browser, log console, live profiler, menus, scene I/O, keyboard shortcuts |
| Tooling | TypeScript strict, Vite dev/build, Vitest suite (60 tests incl. a jsdom boot smoke test), content exporter |

## Quick start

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
| Save / new / open | `Ctrl+S` / `Ctrl+N` / `Ctrl+O` |
| Play / pause | `Ctrl+P` |
| Grid | `G` |
| Shortcuts | `F1` |

Scene edits autosave to `localStorage` and restore on the next visit; **File → Export Scene** downloads a self-contained `.astra.json`.

## Packages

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
tests               maths, world, physics, scripting, animation and scene tests
```

Dependencies point inwards only: `math ← core ← {renderer, physics, input, audio, animation, scripting} ← runtime ← content/editor`. The editor never touches WebGL directly; the runtime owns the loop.

## Architecture in one page

```ts
const engine = new Engine({ canvas });
engine.loadSceneBundle(createFoundryBundle());
engine.play();
```

Each frame the engine advances a fixed-step accumulator (`Time.tick`), steps physics and `onFixedUpdate` scripts at 120 Hz, then runs animation and `onUpdate` scripts once per rendered frame. Transforms are recomposed top-down, the renderer collects draw calls, builds shadow and light lists, renders into an HDR target, applies bloom and tone mapping into the back buffer, and overlays the grid, selection bounds and gizmos.

Editing and playing share the same world. `play()` snapshots the scene with `serializeScene`; `stop()` restores it, so playing can never corrupt authored data.

Details: [architecture](docs/architecture.md) · [renderer](docs/rendering.md) · [physics](docs/physics.md) · [scripting](docs/scripting.md) · [scene format](docs/scene-format.md) · [editor guide](docs/editor-guide.md).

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

## Testing

60 tests cover vector/quaternion/matrix identities, ray–AABB and frustum maths, world hierarchy and cloning, scene round-trips of the full demo scene, rigid-body settling and raycasts, script lifecycle/hot reload, animation sampling, editor panel rendering/wiring in jsdom, and a full application boot against a stubbed WebGL2 context (scene load → render graph → play → restore).

```bash
npm test
```

The boot smoke test executes the real editor, runtime, renderer and physics against a fake GL context. It proves the wiring end to end — including shader program creation, the post chain, demo scripts and undo — without needing a GPU in CI.

```bash
npm test
```

## Performance notes

- Single interleaved vertex buffer, one VAO per primitive, material sorting and frustum culling.
- Shadow pass renders only shadow casters within the light volume; the PBR shader receives per-draw uniforms from a cached material table.
- Physics sleeps bodies below a velocity threshold and only runs when playing.
- The editor renders continuously (animated content) but every expensive UI refresh is coalesced into the frame callback.
- Device pixel ratio is clamped to 2 so 4K/high-DPI screens stay interactive.

## Status and limits

AstraForge is a complete, self-contained engine rather than a wrapper over an existing one. Known v1 limits:

- Capsule colliders are approximated by their bounding sphere for stability.
- Skinned meshes and glTF import are out of scope; meshes are procedural primitives registered in `MeshLibrary`.
- Materials are per-surface PBR parameters (no node graph), scripts are plain JS (no TypeScript compilation at runtime).
- One shadow-casting directional light.

## License

Unlicense — see [LICENSE](LICENSE).
