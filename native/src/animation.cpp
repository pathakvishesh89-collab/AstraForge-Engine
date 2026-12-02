#include "astra/animation.hpp"

#include <algorithm>
#include <cmath>

namespace astra {

const char* animationPathName(AnimationPath path) {
  switch (path) {
    case AnimationPath::Translation: return "translation";
    case AnimationPath::Rotation: return "rotation";
    case AnimationPath::Scale: return "scale";
  }
  return "translation";
}

Node* findNodeByName(std::vector<Node>& nodes, const std::string& name) {
  for (Node& node : nodes) {
    if (node.name == name) return &node;
    if (Node* found = findNodeByName(node.children, name)) return found;
  }
  return nullptr;
}

size_t animationTrackCount(const AnimationClip& clip) { return clip.tracks.size(); }

namespace {

// Index of the first key at or before `time`, plus the local interpolation factor.
void locateKey(const std::vector<float>& times, float time, size_t& index, float& blend) {
  index = 0;
  blend = 0.0f;
  if (times.size() < 2) return;
  if (time <= times.front()) return;
  if (time >= times.back()) {
    index = times.size() - 1;
    return;
  }
  size_t low = 0;
  size_t high = times.size() - 1;
  while (high - low > 1) {
    const size_t mid = (low + high) / 2;
    if (times[mid] <= time) {
      low = mid;
    } else {
      high = mid;
    }
  }
  index = low;
  const float span = times[high] - times[low];
  blend = span > 0.0f ? (time - times[low]) / span : 0.0f;
}

std::array<float, 4> valueAt(const AnimationTrack& track, size_t index) {
  if (index >= track.values.size()) return {0, 0, 0, 0};
  return track.values[index];
}

Vec3 vec3Of(const std::array<float, 4>& value) { return Vec3{value[0], value[1], value[2]}; }

Quat quatOf(const std::array<float, 4>& value) { return Quat{value[0], value[1], value[2], value[3]}.normalized(); }

}  // namespace

AnimationSampleStats sampleAnimation(const AnimationClip& clip, float time, Scene& scene) {
  AnimationSampleStats stats;
  const float clamped = clip.duration > 0.0f ? std::max(0.0f, std::min(time, clip.duration)) : 0.0f;
  for (const AnimationTrack& track : clip.tracks) {
    Node* node = findNodeByName(scene.roots, track.targetName);
    if (!node) {
      stats.missingNodes++;
      continue;
    }
    if (track.values.empty() || track.times.empty()) continue;
    size_t index = 0;
    float blend = 0.0f;
    locateKey(track.times, clamped, index, blend);
    const size_t next = std::min(index + 1, track.values.size() - 1);
    const std::array<float, 4> a = valueAt(track, index);
    const std::array<float, 4> b = valueAt(track, next);

    switch (track.path) {
      case AnimationPath::Translation: {
        const Vec3 va = vec3Of(a);
        const Vec3 vb = vec3Of(b);
        node->transform.position = Vec3{va.x + (vb.x - va.x) * blend, va.y + (vb.y - va.y) * blend,
                                        va.z + (vb.z - va.z) * blend};
        break;
      }
      case AnimationPath::Scale: {
        const Vec3 va = vec3Of(a);
        const Vec3 vb = vec3Of(b);
        node->transform.scale = Vec3{va.x + (vb.x - va.x) * blend, va.y + (vb.y - va.y) * blend,
                                     va.z + (vb.z - va.z) * blend};
        break;
      }
      case AnimationPath::Rotation:
        node->transform.rotation = Quat::slerp(quatOf(a), quatOf(b), blend);
        break;
    }
    stats.applied++;
  }
  return stats;
}

}  // namespace astra
