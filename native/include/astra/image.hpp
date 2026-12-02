// AstraForge native — dependency-free PNG writer.
//
// Deflate "stored" blocks are valid zlib output, so the engine can write PNG
// frames without zlib, libpng or any external dependency.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace astra {

// rgb is 3 bytes per pixel, top-left origin.
bool writePng(const std::string& path, int width, int height, const std::vector<uint8_t>& rgb);

// Exposed for tests.
std::vector<uint8_t> encodePng(int width, int height, const std::vector<uint8_t>& rgb);
uint32_t crc32(const uint8_t* data, size_t length);
uint32_t adler32(const uint8_t* data, size_t length);

}  // namespace astra
