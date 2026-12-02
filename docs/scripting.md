# Scripting

AstraForge scripts are plain JavaScript, compiled at runtime, attached per entity. There is no build step: edits in the editor take effect immediately (and hot-reload running instances during play).

## Anatomy

```js
// defaults become inspector fields and are proxied on ctx
const defaults = {
  speed: 1.6,
  bob: 0.35,
  tint: '#46c8ff',
  axis: [0, 1, 0],
};

function onStart(ctx) {
  ctx.baseY = ctx.transform.position.y;
  ctx.log.info('ready', 'script');
}

function onUpdate(dt, ctx) {
  ctx.time0 = (ctx.time0 ?? 0) + dt;
  ctx.transform.position.y = ctx.baseY + Math.sin(ctx.time0 * ctx.speed) * ctx.bob;
  ctx.transform.markDirty();
}

function onFixedUpdate(dt, ctx) {
  // runs at the fixed physics rate (120 Hz) during play
}

function onDestroy(ctx) {
  ctx.log.info('bye', 'script');
}
```

All four functions are optional. Closures declared at the top of the file persist for the lifetime of the instance — `let ticks = 0` behaves as per-entity state.

## Lifecycle

| Hook | When |
| --- | --- |
| `onStart(ctx)` | once when play starts (or when the component is added while playing) |
| `onUpdate(dt, ctx)` | once per rendered frame during play |
| `onFixedUpdate(dt, ctx)` | once per fixed physics step (120 Hz) during play |
| `onDestroy(ctx)` | when play stops, the entity/component is removed, or the script is reloaded |

Edit mode never executes scripts. This keeps authoring safe and makes Play a clean sandbox.

## Context

| Member | Description |
| --- | --- |
| `ctx.entity`, `ctx.world`, `ctx.transform` | the owning entity, the ECS world and its transform |
| `ctx.props` | the raw props bag stored on `ScriptComponent` |
| `ctx.<prop>` | proxy to `ctx.props[prop]`, falling back to the declared default |
| `ctx.input` | `action(name)`, `actionPressed(name)`, `axis(neg, pos)`, `isKeyDown/​isKeyPressed`, `mouse`, `gamepadAxis` |
| `ctx.time` | `deltaTime`, `fixedDeltaTime`, `elapsed`, `fps` |
| `ctx.audio` | `play(kind, { position, volume, bus })`, `setBusVolume`, `mute`, `unlock` |
| `ctx.physics` | `raycast(origin, dir)`, `applyImpulse(entity, impulse)`, `isGrounded(entity, world)` |
| `ctx.log` | `debug/info/warn/error(message, channel)` |
| `ctx.find(name)` | entity id by name |
| `ctx.spawn(name, options)` | create an entity at runtime |
| `ctx.destroy(entity)` | remove an entity |
| `ctx.random()` | deterministic PRNG seeded per script |
| `ctx.engine` | the runtime `Engine` (advanced use) |

Globals: `Ast.Vec3`, `Ast.Quat`, `Ast.Color`, `Ast.clamp`, `Ast.lerp`, `Ast.random`.

Assignments to unknown `ctx` properties (like `ctx.baseY`) live for the lifetime of the instance but are not serialised; put persistent state in `defaults`.

## Adding a script

1. **Assets → Scripts → Create** (or right-click → New Script). A template opens in the modal editor.
2. Save; the script appears in the asset browser and in every `ScriptComponent` picker.
3. Attach it: select an entity, **Add Component → Script Component**, pick the asset, or double-click the script card.
4. Declared defaults appear in the inspector; edits are undoable and serialised with the scene.

Scene bundles embed script sources, so exported scenes are self-contained.

## Input actions

Default bindings (see `InputSystem`): `forward/back/left/right` (WASD + arrows), `up/down` (QE/Space/Ctrl), `jump` (Space), `sprint` (Shift), `fire` (mouse 0). Add bindings with `input.bindAction('name', ['KeyR'])`.

## Error handling

- Compile errors are reported in the console when the script is attached or reloaded, and the component renders a hint in the inspector.
- Runtime errors are logged with stack traces, disable only that instance (`enabled = false`) and leave other scripts untouched.
- A script cannot corrupt the editor: play mode always restores the pre-play snapshot on stop.

## Demo scripts

`content/src/scripts.ts` ships seven scripts used by the Foundry scene:

| Id | Behaviour |
| --- | --- |
| `script:orbit` | orbits the entity around its parent origin |
| `script:bob` | gentle vertical bobbing plus a constant Y spin |
| `script:crane` | sine-driven two-joint robotic arm |
| `script:pulse` | scale breathing for the energy core |
| `script:flicker` | noisy light intensity for a worn industrial lamp |
| `script:turret` | aims the head at the beacon when it is within range |
| `script:beacon` | WASD/QE flight with velocity damping, banking and light feedback |

Read them as reference implementations: they only use the public context.
