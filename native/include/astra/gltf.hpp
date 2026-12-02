// AstraForge native — glTF 2.0 / GLB importer (geometry, materials, textures, node graph).
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "astra/animation.hpp"
#include "astra/scene.hpp"

namespace astra {

struct GltfImportResult {
  bool ok = false;
  std::string error;
  Scene scene;
  size_t meshes = 0;
  size_t triangles = 0;
  size_t materials = 0;
  size_t textures = 0;
  size_t nodes = 0;
  size_t animations = 0;
  std::vector<AnimationClip> clips;   // parsed keyframes, sample with sampleAnimation()
  std::vector<std::string> warnings;
};

/** Imports a `.gltf` (JSON, embedded or external buffers) or `.glb` file. */
GltfImportResult loadGltfFile(const std::string& path);

/** Imports from an already-loaded document. `binary` is the GLB BIN chunk when present. */
GltfImportResult loadGltf(const std::string& json, const std::vector<uint8_t>* binary, const std::string& baseDir,
                          const std::string& name, const std::string& sourcePath = "");

}  // namespace astra
