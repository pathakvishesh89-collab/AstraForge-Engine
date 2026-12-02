# Architecture

AstraForge is split into ten small packages with a strict, one-directional dependency graph. Nothing depends on the editor, and the editor never talks to WebGL directly.

```
@astra/math
   ↑
@astra/core ──┬── @astra/renderer ──┐
              ├── @astra/physics  ──┤
              ├── @astra/input    ──┤
              ├── @astra/audio    ──┼── @astra/runtime ── content ── apps/editor
              ├── @astra/animation┤
              └── @astra/scripting┘
```

| Package | Responsibility |
| --- | --- |
| `@astra/math` | `Vec2/3/4`, `Quat`, `Mat3/4`, `AABB`, `Frustum`, `Ray`, easing curves, noise, `Color` |
| `@astra/core` | ECS `World`, component registry, `Transform`, logging, `Time`, `Profiler`, scene serialisation |
| `@astra/renderer` | WebGL device, mesh/texture/material libraries, PBR + shadow + post passes, grid, gizmos, picking |
| `@astra/physics` | Colliders, rigid bodies, contact generation, the impulse solver |
| `@astra/input` | Device state and named actions |
| `@astra/audio` | WebAudio buses, spatialisation, procedural SFX |
| `@astra/animation` | Clips, tracks, players |
| `@astra/scripting` | Script assets, runtime compiler, host |
| `@astra/runtime` | `Engine`: loop, mode lifecycle, subsystem wiring |
| `content` | Demo scene, materials, clips and scripts |
| `apps/editor` | The editor UI |
| `desktop` | Electron host: window, menu, dialogs, packaging (no engine code) |

The engine graph stops at `apps/editor`. `desktop/` is a separate host layer that owns only OS concerns and communicates with the editor through a four-method, context-isolated preload bridge; the same `dist/` bundle still runs unmodified in a browser. See [desktop](desktop.md).

## The world

`World` is an integer-keyed entity store with typed component stores. Components are declared once with a schema:

```ts
export const PointLight = defineComponent('PointLight', {
  color: { type: 'color', default: [1, 0.85, 0.65, 1] },
  intensity: { type: 'number', default: 20, min: 0, step: 0.1 },
  range: { type: 'number', default: 12, min: 0.1 },
  enabled: { type: 'boolean', default: true },
});
```

The schema drives four things at once: runtime defaults, the inspector UI, JSON serialisation and value coercion. Adding a component type therefore needs no editor code.

Transforms hold local TRS plus cached matrices. `updateWorldTransforms(world)` recomposes the hierarchy top-down once per frame; `markDirty()` exists for clarity but the pass is unconditional, which removes an entire class of stale-matrix bugs.

## The frame

`Engine.tick(rawDt)` is the only place that advances time:

1. `profiler.beginFrame()`, `input.beginFrame()`.
2. `time.tick(rawDt)` returns the number of fixed steps to run (120 Hz, max 8 per frame).
3. In play mode: for each fixed step, `physics.step(world, dt)` then `scripts.fixedUpdate(dt)`.
4. In play mode: `animation.update(world, dt)` then `scripts.update(dt)`.
5. `updateWorldTransforms(world)`.
6. Pick the camera: the primary `Camera` component while playing, the free editor camera otherwise.
7. `renderer.render(world, camera, renderOptions)`.
8. `audio.updateListener(camera.position, forward, up)`.
9. `onFrame(dt)` — the editor refreshes widgets here, never inside input handlers.
10. `input.endFrame()` — clears pressed/released edges.

The editor sets `engine.onFrame` and mutates `renderOptions` (grid, selection, gizmo mode/hover).

## Edit vs play

Playing never mutates authored data permanently:

- `play()` calls `serializeScene(world)` into a snapshot, resets physics and time, starts scripts and `AudioSource.playOnStart` entries.
- `pause()` / `resume()` toggle the mode; paused still renders and updates the editor camera.
- `stop()` deserialises the snapshot back into the same world, resets physics and animation, and fires `onSceneRestored` so the editor can clear its selection.

Because the snapshot is the same JSON format that is written to disk, play mode exercises the serialiser on every session — bugs surface immediately instead of at load time.

## Scene bundles

A scene file is the serialised world plus the assets it needs:

```ts
interface SceneBundle extends SceneData {
  materials: MaterialJson[];
  scripts: ScriptAsset[];
  animations: AnimationClipJson[];
}
```

`engine.loadSceneBundle(bundle)` loads materials, scripts and clips first, then rebuilds the entity graph, so component references (`mesh`, `material`, `clip`, `script`) resolve immediately. Every demo and autosave file is therefore a self-contained document.

See [scene-format.md](scene-format.md).

## Subsystem contracts

**Renderer** — consumes a `World` and a `Camera`; returns statistics. It caches GPU meshes by id, materials by id and textures by id, and never mutates the world. `pickEntity` and `computeEntityBounds` are pure queries used by the editor.

**Physics** — a `PhysicsWorld` maintains its own body list, synchronised from the ECS each step. Dynamic bodies write their pose back into transforms; static and kinematic bodies are driven by transforms. See [physics.md](physics.md).

**Scripting** — `ScriptHost` owns one closure per entity instance, created by `new Function('Ast', source + return …)`. The script context proxies component props, so `ctx.speed` reads the inspector value. A throwing script is disabled individually. See [scripting.md](scripting.md).

**Audio** — a lazy `AudioContext` with a compressor and four buses. Sounds are synthesised on the fly (oscillator bursts, filtered noise, FM chimes), so the engine ships without binary assets and still has spatial audio. The listener follows the active camera every frame.

**Input** — a DOM listener attached once, exposing `keysDown/keysPressed`, pointer delta/wheel and gamepad axes. Named actions map key codes to semantic names (`forward`, `jump`, …).

## Editor structure

```
apps/editor/src
├── main.ts            boots WebGL2 support check, constructs the editor, hides the splash
├── editor.ts          application controller: selection, commands, undo, scene IO, menus
├── styles.css         design tokens and panel styling
└── ui/
    ├── dom.ts         hyperscript, ~40 inline SVG glyphs, buttons
    ├── widgets.ts     numeric/vec3/colour/text/toggle/select/slider fields, sections, menus, modals, toasts
    ├── viewport.ts    canvas host, orbit/fly camera, picking, gizmo dragging, HUD
    ├── hierarchy.ts   outliner with search, reparenting, context menus
    ├── inspector.ts   entity/material/environment editors
    └── dock.ts        asset browser, console, profiler
```

The editor is a fixed three-column layout (no docking library) because the preview runs inside a sandboxed iframe with no network access: every style and icon is inline or bundled by Vite.

State flows one way: UI events call controller methods, controller methods mutate the world and queue a panel refresh, and the queued refresh runs once per frame. Undo/redo is an explicit command stack; each command captures the before/after value it needs rather than serialising the whole scene.

## Extending the engine

- **New component** — `defineComponent` in any package, then `world.addComponent`. It appears in the inspector automatically.
- **New primitive** — add a factory to `PRIMITIVE_FACTORIES` in `packages/renderer/src/mesh.ts`.
- **New material** — add a builtin in `MaterialLibrary.registerBuiltins` or create one at runtime in the editor.
- **New pass** — add a shader pair in `shaders.ts`, a target in `Renderer.resize`, and a fullscreen draw in the post chain.
- **New script** — create it in the asset browser; no build step, no bundler.
