// AstraForge native — rigid-body physics (spheres and boxes, gravity, restitution, friction).
//
// Deliberately small but real: semi-implicit Euler with fixed substeps, ground-plane
// and AABB/sphere pair resolution, impulse-based separation and a resting threshold.
// Rotational dynamics, joints and continuous collision are not implemented yet.
#pragma once

#include <vector>

#include "astra/math.hpp"

namespace astra {

struct RigidBody {
  enum class Shape { Sphere, Box };

  Shape shape = Shape::Sphere;
  Vec3 position{0, 1, 0};
  Vec3 velocity{0, 0, 0};
  Vec3 halfExtents{0.5f, 0.5f, 0.5f};  // Box
  float radius = 0.5f;                 // Sphere
  float mass = 1.0f;
  float restitution = 0.28f;
  float friction = 0.35f;
  bool dynamic = true;
  bool grounded = false;
  /** Optional binding to a scene node index (useful for demos / tooling). */
  int node = -1;

  float inverseMass() const { return dynamic && mass > 0.0f ? 1.0f / mass : 0.0f; }
  float lowestPoint() const {
    return shape == Shape::Sphere ? position.y - radius : position.y - halfExtents.y;
  }
  bool touchesGround(float groundY) const { return lowestPoint() <= groundY + 1e-4f; }
};

struct PhysicsSettings {
  Vec3 gravity{0.0f, -9.81f, 0.0f};
  float groundY = 0.0f;
  /** Below this speed a grounded body stops and is marked resting. */
  float sleepSpeed = 0.05f;
  int substeps = 2;
};

struct PhysicsWorld {
  PhysicsSettings settings;
  std::vector<RigidBody> bodies;

  int addBody(RigidBody body);
  /** Advances the simulation by `dt` seconds using `settings.substeps` solves. */
  void step(float dt);
  /** Total kinetic energy, used by tests and the HUD. */
  float kineticEnergy() const;
  bool allResting(float groundY) const;
};

}  // namespace astra
