// AstraForge native — software rasterizer.
//
// A complete forward pipeline on the CPU: vertex transform, near-plane clipping,
// backface culling, perspective-correct interpolation, shadow-map pass with PCF,
// GGX-ish specular + Lambert diffuse, procedural sky, height fog, ACES tonemap
// and sRGB encode. It exists so the engine has a renderer that can be verified
// on any machine, with no GPU, driver or window system.
#pragma once

#include <cstdint>
#include <vector>

#include "astra/math.hpp"
#include "astra/scene.hpp"

namespace astra {

struct Framebuffer {
  int width = 0;
  int height = 0;
  std::vector<float> color;  // linear RGB, 3 floats per pixel
  std::vector<float> depth;

  void resize(int w_arg, int h_arg);
  void clear(const Vec3& colorValue);
  Vec3 pixel(int x, int y) const;
};

struct Camera {
  Vec3 position{7.0f, 4.4f, 8.5f};
  Vec3 target{0.0f, 1.1f, 0.0f};
  Vec3 up{0.0f, 1.0f, 0.0f};
  float fovYDegrees = 48.0f;
  float nearZ = 0.1f;
  float farZ = 200.0f;

  Mat4 view() const { return Mat4::lookAt(position, target, up); }
  Mat4 projection(float aspect) const {
    return Mat4::perspective(radians(fovYDegrees), aspect, nearZ, farZ);
  }
};

struct RenderStats {
  int triangles = 0;
  int trianglesCulled = 0;
  int shadowTriangles = 0;
  int pixelsShaded = 0;
  int threadsUsed = 1;
  double milliseconds = 0.0;
};

struct RenderOptions {
  bool shadows = true;
  int shadowMapSize = 1024;
  bool wireframe = false;
  /** Worker threads for rasterisation; 0 = auto (hardware concurrency, max 16). */
  int threads = 0;
};

// Renders the scene into the framebuffer (linear HDR), applying post-processing.
RenderStats renderScene(const Scene& scene, const Camera& camera, Framebuffer& target,
                        const RenderOptions& options = {});

// Exposure + ACES + gamma, returning 8-bit RGB.
std::vector<uint8_t> resolveToLdr(const Framebuffer& fb, const PostSettings& post);

// Box-filter downsample (supersampling resolve). Depth is discarded.
Framebuffer downsampleFramebuffer(const Framebuffer& source, int width, int height);

// Bounds used to fit the shadow frustum: the scene minus very large surfaces
// (a 400-unit ground plane would otherwise waste the whole shadow map).
AABB shadowFocusBounds(const Scene& scene);

// Utility used by the CLI and the desktop shell.
void orbitCamera(Camera& camera, float yawDegrees, float pitchDegrees, float distance);

}  // namespace astra
