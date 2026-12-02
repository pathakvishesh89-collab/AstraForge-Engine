// AstraForge native — image I/O (PNG encoder + decoder, no dependencies).
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace astra {

struct Image {
  int width = 0;
  int height = 0;
  int channels = 4;  // 4 = RGBA, 3 = RGB
  std::vector<uint8_t> pixels;

  bool empty() const { return width <= 0 || height <= 0 || pixels.empty(); }
  const uint8_t* texel(int x, int y) const;
};

// rgb is 3 bytes per pixel, top-left origin.
bool writePng(const std::string& path, int width, int height, const std::vector<uint8_t>& rgb);

// Exposed for tests.
std::vector<uint8_t> encodePng(int width, int height, const std::vector<uint8_t>& rgb);
uint32_t crc32(const uint8_t* data, size_t length);
uint32_t adler32(const uint8_t* data, size_t length);

// Decodes 8/16-bit PNG (colour types 0/2/4/6, no interlace). Returns an empty
// image and fills `error` when the payload is unsupported or corrupt.
Image decodePng(const uint8_t* data, size_t size, std::string* error = nullptr);
Image loadPng(const std::string& path, std::string* error = nullptr);

// Nearest/bilinear sample in UV space with wrap addressing (used by the CPU
// rasterizer). Returns straight RGBA.
void sampleImage(const Image& image, float u, float v, uint8_t out[4]);

}  // namespace astra
