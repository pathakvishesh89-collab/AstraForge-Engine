# Scripting with AstraForge

Short answer: **gameplay code today is C++**, compiled against the engine core. There is **no embedded
scripting VM in this build**, and nothing in the launcher or docs claims otherwise.

## How a game is built right now

A game is a C++ target that links `astra_core` and drives the engine:

```cpp
#include "astra/physics.hpp"
#include "astra/render.hpp"
#include "astra/scene.hpp"

using namespace astra;

int main() {
  Scene scene;
  PhysicsWorld physics;
  Camera camera;

  RigidBody ball;
  ball.shape = RigidBody::Shape::Sphere;
  ball.radius = 0.4f;
  ball.position = {0.0f, 6.0f, 0.0f};
  physics.addBody(ball);

  Node& ballNode = scene.addRoot("Ball");
  ballNode.mesh = scene.addMesh(makeSphere(1.0f, 40, 20));
  ballNode.material = scene.addMaterial(Material{"Rubber", Vec3{0.2f, 0.5f, 0.8f}, 0.0f, 0.6f});

  camera.target = {0.0f, 1.0f, 0.0f};
  orbitCamera(camera, 35.0f, 18.0f, 8.0f);

  Framebuffer frame;
  frame.resize(1280, 720);

  for (int tick = 0; tick < 300; ++tick) {
    physics.step(1.0f / 60.0f);                       // simulate
    ballNode.transform.position = physics.bodies[0].position;  // drive the node
    renderScene(scene, camera, frame);                // CPU rasteriser
  }
}
```

Build it the same way the engine's own apps are built (CMake target linking `astra_core`, or a `g++`
command in the Makefile). Everything the engine can do — scenes, materials, textures, glTF import,
physics, both renderers — is available to that code.

### Why C++ first, scripting second

Unreal exposes C++ as the primary layer; Unity exposes C# with a native core; Godot's fastest path is
GDExtension. An engine that ships a real renderer, importer and solver but pretends a scripting VM
exists would be lying about the most important part of its toolchain. So the native layer comes first.

## Roadmap: AstraScript

The planned in-editor language is **AstraScript**, a small real interpreter:

| Stage | Deliverable |
| --- | --- |
| 1 | Lexer + parser for a C-like syntax (`fn`, `let`, `if`, `while`, structs, arrays) |
| 2 | Bytecode compiler + stack VM with proper error locations |
| 3 | Bindings: `Scene`, `Node`, `Transform`, `Input`, `PhysicsWorld`, `Audio` |
| 4 | Hot reload from the editor; per-scene script components |
| 5 | Deterministic replay for tests (script + inputs → state hash) |

It will only be advertised once it executes scripts, has tests, and the launcher/editor can attach a
script to a node without a rebuild.
