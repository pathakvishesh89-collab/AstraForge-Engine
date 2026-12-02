// AstraForge native — glTF animation clips: keyframe sampling into the scene graph.
//
// The importer keeps the animation tracks it reads (times + translation/rotation/scale
// values); this header samples them at a time and writes TRS into the matching nodes.
// No skinning, no morph targets, no blend trees — rigid node animation only.
#pragma once

#include <array>
#include <string>
#include <vector>

#include "astra/scene.hpp"

namespace astra {

enum class AnimationPath { Translation, Rotation, Scale };

const char* animationPathName(AnimationPath path);

struct AnimationTrack {
  std::string targetName;                  // glTF node name, resolved by name like the script bindings
  AnimationPath path = AnimationPath::Translation;
  bool cubic = false;                      // CUBICSPLINE: tangents are stored, sampling keeps the values
  std::vector<float> times;                // seconds, ascending
  std::vector<std::array<float, 4>> values;// translation/scale use xyz, rotation uses xyzw
};

struct AnimationClip {
  std::string name;
  float duration = 0.0f;
  std::vector<AnimationTrack> tracks;
};

struct AnimationSampleStats {
  size_t applied = 0;
  size_t missingNodes = 0;
};

/** Depth-first node lookup by name (first match wins), same rule as AstraScript's bindings. */
Node* findNodeByName(std::vector<Node>& nodes, const std::string& name);

/** Samples `clip` at `time` (clamped to `[0, duration]`) and writes TRS into `scene`. */
AnimationSampleStats sampleAnimation(const AnimationClip& clip, float time, Scene& scene);

/** Total node count held by a clip (for reporting/tests). */
size_t animationTrackCount(const AnimationClip& clip);

}  // namespace astra
