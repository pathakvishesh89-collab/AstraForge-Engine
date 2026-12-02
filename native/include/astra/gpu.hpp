// AstraForge native — GPU rendering backend (Direct3D 11).
//
// The CPU rasterizer is always available; this backend adds a real hardware
// path on Windows. It renders offscreen through D3D11 (hardware device, or WARP
// when no GPU is present), so it also runs headless in CI.
#pragma once

#include <string>

#include "astra/render.hpp"
#include "astra/scene.hpp"

namespace astra {

struct GpuInfo {
  bool available = false;
  std::string backend;   // "d3d11" or "unavailable"
  std::string device;    // adapter name
  std::string driver;    // "hardware", "warp", ...
  std::string featureLevel;
  std::string error;
};

/** Reports whether a GPU backend can be created on this machine. */
GpuInfo gpuProbe();

/**
 * Renders the scene with the D3D11 backend into `target` (linear HDR, same
 * layout as the CPU renderer). Returns false and fills `info.error` when the
 * backend is unavailable or the device is lost.
 */
bool renderSceneGpu(const Scene& scene, const Camera& camera, Framebuffer& target, const RenderOptions& options,
                    GpuInfo* info = nullptr);

}  // namespace astra
