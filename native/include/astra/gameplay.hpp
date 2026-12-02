// AstraForge native — gameplay runtime: AstraScript + engine bindings.
//
// Wraps a ScriptEngine with the bindings a game actually needs (node transforms by
// name, dt/time/frame globals) and a fixed-step tick. The CLI, the Win32 shell and
// the launcher's projects all go through this one path.
#pragma once

#include <memory>
#include <string>

#include "astra/physics.hpp"
#include "astra/scene.hpp"
#include "astra/script.hpp"

namespace astra {

struct GameplayRuntime {
  ScriptEngine engine;
  // Bindings capture this shared holder (not `this`), so the runtime can be moved
  // without leaving the script pointing at a destroyed object.
  std::shared_ptr<Scene*> sceneHolder = std::make_shared<Scene*>(nullptr);
  Scene*& scene = *sceneHolder;
  PhysicsWorld* physics = nullptr;
  double time = 0.0;
  long long frame = 0;
  int updates = 0;
  std::string lastError;

  GameplayRuntime();

  bool loadFile(const std::string& path, std::string* error);
  bool loadSource(const std::string& source, std::string* error);

  /** Tests the script compiles and exposes the update() entry point. */
  bool validate(std::string* error) const;

  /** Advances by `dt`: updates globals and calls `update(dt)` when present. */
  bool tick(float dt);

  /** Fresh VM + bindings (used for play/stop); keeps the scene pointer. */
  void reset();

 private:
  void bindScene();
};

}  // namespace astra
