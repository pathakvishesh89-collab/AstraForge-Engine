# Physics

A compact rigid body solver written for games rather than simulation accuracy: fixed-step, sequential impulses, sleeping, and analytic raycasts. Lives in `packages/physics`.

## Components

| Component | Fields |
| --- | --- |
| `RigidBody` | `type` (`dynamic`/`static`/`kinematic`), `mass`, `friction`, `restitution`, `linearDamping`, `angularDamping`, `gravityScale`, `useGravity`, `continuous` |
| `BoxCollider` | `size`, `offset` |
| `SphereCollider` | `radius`, `offset` |
| `CapsuleCollider` | `radius`, `height`, `offset` (approximated by its bounding sphere in v1) |

An entity needs a `Transform` and a `RigidBody` to participate. A static body without a collider becomes an infinite ground plane at its position — convenient for quick test scenes.

```ts
const crate = engine.spawn('Crate', { position: [0, 4, 0], physics: 'dynamic' });
```

## Stepping

`PhysicsWorld.step(world, dt)` runs from the runtime's fixed-step accumulator at 120 Hz:

1. `sync(world)` refreshes body definitions from components, seeds new bodies from world transforms, refreshes matrices first so a just-spawned entity never simulates at the origin, and drops bodies whose entity died.
2. Gravity is copied from `world.settings.gravity`; damping is applied.
3. Broad phase: bodies sorted by AABB minimum X, swept until the X interval stops overlapping, then AABB tests.
4. Narrow phase: sphere–sphere, sphere–box, sphere–plane, box–plane and SAT box–box manifolds. Every manifold normal points from body A to body B, which is what the solver assumes.
5. Sequential impulses: 8 iterations of normal impulses (with restitution only above 1.1 m/s), then Coulomb friction clamped by `friction × jn`.
6. Positional correction: 42 % of penetration beyond a 0.4 cm slop, applied to dynamic bodies only, so stacks settle without jitter.
7. Integration, angular integration via axis-angle quaternions, sleep bookkeeping, NaN guard, bounds update.
8. Write-back: dynamic, awake bodies copy their pose into the ECS transform and mark it dirty.

Sleeping bodies stop integrating and are woken when a moving body generates a manifold against them. Thresholds: `sleepThreshold = 0.12`, `sleepDelay = 0.6 s`.

## Queries

```ts
const hit = engine.physics.raycast(origin, direction, maxDistance, ignoreEntity);
if (hit) {
  console.log(hit.entity, hit.point, hit.normal, hit.distance);
}

engine.physics.applyImpulse(entity, new Vec3(0, 6, 0));
engine.physics.applyImpulse(entity, new Vec3(3, 0, 0), worldPoint); // adds spin
const grounded = engine.physics.isGrounded(entity, world);
```

`raycast` tests spheres analytically and boxes in their local space, returning the nearest hit with a world-space normal. `isGrounded` casts 1.2 m downwards ignoring the entity itself.

## Tunables

| Field | Default | Meaning |
| --- | --- | --- |
| `iterationCount` | 8 | solver iterations |
| `allowSleep` | true | enable body sleeping |
| `sleepThreshold` | 0.12 | squared velocity threshold |
| `sleepDelay` | 0.6 s | time below threshold before sleeping |
| gravity | `(0, -19.62, 0)` | from scene settings; 2 g reads better for game feel |

Gravity is a scene setting (**Inspector → Scene → Physics**), so it is serialised with the scene and can be changed per level.

## Gameplay integration

- The runtime steps physics only in play mode; the editor never simulates while paused, so authoring is deterministic.
- `play()` resets the physics world so every run starts from the authored poses; `stop()` restores the scene snapshot and resets again.
- Scripts receive `ctx.physics` and can call `raycast`, `applyImpulse` and `isGrounded` directly.
- The demo scene uses six dynamic crates, three forge spheres, and kinematic-independent animated props; the profiler exposes `Rigid bodies` and `Contacts`.

## Limits

- Capsules collide as bounding spheres (documented limitation, stable for gameplay).
- No continuous collision detection yet; fast small bodies can tunnel through thin colliders. Enable `continuous` on a body for future support — the flag is serialised but v1 does not sweep.
- Box–box manifolds use vertex-in-reference-box clipping capped to four points; hedgehog configurations fall back to support points.
- No joints, motors or character controllers.
