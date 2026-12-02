#include "astra/physics.hpp"

#include <algorithm>
#include <cmath>

namespace astra {
namespace {

struct Contact {
  Vec3 normal{0, 1, 0};
  float depth = 0.0f;
};

bool sphereSphere(const RigidBody& a, const RigidBody& b, Contact& contact) {
  const Vec3 delta = b.position - a.position;
  const float distance = length(delta);
  const float total = a.radius + b.radius;
  if (distance >= total || distance <= 1e-6f) return false;
  contact.normal = delta * (1.0f / distance);
  contact.depth = total - distance;
  return true;
}

bool boxBox(const RigidBody& a, const RigidBody& b, Contact& contact) {
  const Vec3 delta = b.position - a.position;
  const Vec3 overlap{(a.halfExtents.x + b.halfExtents.x) - std::fabs(delta.x),
                     (a.halfExtents.y + b.halfExtents.y) - std::fabs(delta.y),
                     (a.halfExtents.z + b.halfExtents.z) - std::fabs(delta.z)};
  if (overlap.x <= 0.0f || overlap.y <= 0.0f || overlap.z <= 0.0f) return false;
  // Resolve along the axis of least penetration.
  if (overlap.x <= overlap.y && overlap.x <= overlap.z) {
    contact.normal = {delta.x < 0.0f ? -1.0f : 1.0f, 0.0f, 0.0f};
    contact.depth = overlap.x;
  } else if (overlap.y <= overlap.z) {
    contact.normal = {0.0f, delta.y < 0.0f ? -1.0f : 1.0f, 0.0f};
    contact.depth = overlap.y;
  } else {
    contact.normal = {0.0f, 0.0f, delta.z < 0.0f ? -1.0f : 1.0f};
    contact.depth = overlap.z;
  }
  return true;
}

bool sphereBox(const RigidBody& sphere, const RigidBody& box, Contact& contact) {
  const Vec3 closest{clampf(sphere.position.x, box.position.x - box.halfExtents.x, box.position.x + box.halfExtents.x),
                     clampf(sphere.position.y, box.position.y - box.halfExtents.y, box.position.y + box.halfExtents.y),
                     clampf(sphere.position.z, box.position.z - box.halfExtents.z, box.position.z + box.halfExtents.z)};
  const Vec3 delta = sphere.position - closest;
  const float distance = length(delta);
  if (distance > sphere.radius) return false;
  if (distance <= 1e-6f) {
    // Centre inside the box: push out along the least-penetrating face.
    const Vec3 local = sphere.position - box.position;
    const float dx = box.halfExtents.x - std::fabs(local.x);
    const float dy = box.halfExtents.y - std::fabs(local.y);
    const float dz = box.halfExtents.z - std::fabs(local.z);
    if (dx <= dy && dx <= dz) {
      contact.normal = {local.x < 0.0f ? -1.0f : 1.0f, 0.0f, 0.0f};
      contact.depth = dx + sphere.radius;
    } else if (dy <= dz) {
      contact.normal = {0.0f, local.y < 0.0f ? -1.0f : 1.0f, 0.0f};
      contact.depth = dy + sphere.radius;
    } else {
      contact.normal = {0.0f, 0.0f, local.z < 0.0f ? -1.0f : 1.0f};
      contact.depth = dz + sphere.radius;
    }
    // `normal` points from the box towards the sphere's escape direction.
    contact.normal = -contact.normal;
    return true;
  }
  contact.normal = delta * (1.0f / distance);  // box -> sphere
  contact.depth = sphere.radius - distance;
  return true;
}

void applyImpulse(RigidBody& a, RigidBody& b, const Vec3& normal, float depth, float restitution) {
  const float inverseMassA = a.inverseMass();
  const float inverseMassB = b.inverseMass();
  const float inverseMassSum = inverseMassA + inverseMassB;
  if (inverseMassSum <= 0.0f) return;

  // Positional correction (Baumgarte-style, no slop accumulation).
  const Vec3 correction = normal * (depth * 0.85f / inverseMassSum);
  a.position = a.position - correction * inverseMassA;
  b.position += correction * inverseMassB;

  const Vec3 relativeVelocity = b.velocity - a.velocity;
  const float separating = dot(relativeVelocity, normal);
  if (separating > 0.0f) return;  // already moving apart

  const float e = clampf(restitution, 0.0f, 1.0f);
  const float magnitude = -(1.0f + e) * separating / inverseMassSum;
  const Vec3 impulse = normal * magnitude;
  a.velocity = a.velocity - impulse * inverseMassA;
  b.velocity += impulse * inverseMassB;

  // Coulomb-ish friction on the tangential component.
  const Vec3 tangent = relativeVelocity - normal * separating;
  const float tangentLength = length(tangent);
  if (tangentLength > 1e-5f) {
    const float frictionCoefficient = std::sqrt(std::max(a.friction, 0.0f) * std::max(b.friction, 0.0f));
    const float frictionMagnitude = std::min(magnitude * frictionCoefficient, tangentLength / inverseMassSum);
    const Vec3 frictionImpulse = tangent * (-frictionMagnitude / tangentLength);
    a.velocity = a.velocity - frictionImpulse * inverseMassA;
    b.velocity += frictionImpulse * inverseMassB;
  }

  const float threshold = 1.0f;
  if (std::fabs(a.velocity.y) < threshold && a.grounded) a.velocity.x *= 0.98f, a.velocity.z *= 0.98f;
  if (std::fabs(b.velocity.y) < threshold && b.grounded) b.velocity.x *= 0.98f, b.velocity.z *= 0.98f;
}

void resolveGround(RigidBody& body, const PhysicsSettings& settings, float dt) {
  const float depth = settings.groundY - body.lowestPoint();
  if (depth <= 0.0f) {
    body.grounded = false;
    return;
  }
  body.position.y += depth;
  body.grounded = true;
  if (body.velocity.y < 0.0f) {
    body.velocity.y = -body.velocity.y * clampf(body.restitution, 0.0f, 1.0f);
    if (std::fabs(body.velocity.y) < settings.sleepSpeed) body.velocity.y = 0.0f;
  }
  // Friction on the contact plane.
  const float damping = std::max(0.0f, 1.0f - body.friction * dt * 12.0f);
  body.velocity.x *= damping;
  body.velocity.z *= damping;
  if (length(Vec3{body.velocity.x, 0.0f, body.velocity.z}) < settings.sleepSpeed) {
    body.velocity.x = 0.0f;
    body.velocity.z = 0.0f;
  }
}

}  // namespace

int PhysicsWorld::addBody(RigidBody body) {
  bodies.push_back(body);
  return static_cast<int>(bodies.size()) - 1;
}

void PhysicsWorld::step(float dt) {
  if (dt <= 0.0f || bodies.empty()) return;
  const int substeps = std::max(1, settings.substeps);
  const float h = dt / static_cast<float>(substeps);

  for (int stepIndex = 0; stepIndex < substeps; stepIndex++) {
    // Integrate.
    for (RigidBody& body : bodies) {
      if (!body.dynamic) continue;
      body.velocity += settings.gravity * h;
      body.position += body.velocity * h;
    }

    // Ground contacts.
    for (RigidBody& body : bodies) {
      if (!body.dynamic) continue;
      resolveGround(body, settings, h);
    }

    // Pair contacts (O(n²); fine for the scene sizes this engine targets today).
    for (size_t i = 0; i < bodies.size(); i++) {
      if (!bodies[i].dynamic) continue;
      for (size_t j = i + 1; j < bodies.size(); j++) {
        if (!bodies[j].dynamic) continue;
        RigidBody& a = bodies[i];
        RigidBody& b = bodies[j];
        Contact contact;
        bool hit = false;
        if (a.shape == RigidBody::Shape::Sphere && b.shape == RigidBody::Shape::Sphere) {
          hit = sphereSphere(a, b, contact);
        } else if (a.shape == RigidBody::Shape::Box && b.shape == RigidBody::Shape::Box) {
          hit = boxBox(a, b, contact);
        } else if (a.shape == RigidBody::Shape::Sphere) {
          hit = sphereBox(a, b, contact);
          contact.normal = -contact.normal;
        } else {
          hit = sphereBox(b, a, contact);
        }
        if (hit) applyImpulse(a, b, contact.normal, contact.depth, std::min(a.restitution, b.restitution));
      }
    }

    // Re-settle against the ground after pair resolution.
    for (RigidBody& body : bodies) {
      if (!body.dynamic) continue;
      const float penetration = settings.groundY - body.lowestPoint();
      if (penetration > 0.0f) {
        body.position.y += penetration;
        if (body.velocity.y < 0.0f) body.velocity.y = 0.0f;
        body.grounded = true;
      }
    }
  }
}

float PhysicsWorld::kineticEnergy() const {
  float total = 0.0f;
  for (const RigidBody& body : bodies) {
    if (!body.dynamic) continue;
    total += 0.5f * body.mass * dot(body.velocity, body.velocity);
  }
  return total;
}

bool PhysicsWorld::allResting(float groundY) const {
  for (const RigidBody& body : bodies) {
    if (!body.dynamic) continue;
    if (length(body.velocity) > settings.sleepSpeed * 4.0f) return false;
    if (!body.touchesGround(groundY)) return false;
  }
  return true;
}

}  // namespace astra
