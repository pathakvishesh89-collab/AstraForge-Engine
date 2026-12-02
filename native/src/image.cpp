#include "astra/image.hpp"

#include <cstdio>
#include <cstring>

namespace astra {
namespace {

uint32_t crcTableEntry(uint32_t n) {
  uint32_t c = n;
  for (int k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320u ^ (c >> 1)) : (c >> 1);
  return c;
}

const uint32_t* crcTable() {
  static uint32_t table[256];
  static bool ready = false;
  if (!ready) {
    for (uint32_t i = 0; i < 256; i++) table[i] = crcTableEntry(i);
    ready = true;
  }
  return table;
}

// PNG and zlib store 32-bit fields big-endian.
void pushU32(std::vector<uint8_t>& out, uint32_t value) {
  out.push_back(static_cast<uint8_t>((value >> 24) & 0xff));
  out.push_back(static_cast<uint8_t>((value >> 16) & 0xff));
  out.push_back(static_cast<uint8_t>((value >> 8) & 0xff));
  out.push_back(static_cast<uint8_t>(value & 0xff));
}

void pushChunk(std::vector<uint8_t>& out, const char type[5], const std::vector<uint8_t>& data) {
  pushU32(out, static_cast<uint32_t>(data.size()));
  const size_t typeStart = out.size();
  for (int i = 0; i < 4; i++) out.push_back(static_cast<uint8_t>(type[i]));
  out.insert(out.end(), data.begin(), data.end());
  const uint32_t crc = crc32(out.data() + typeStart, out.size() - typeStart);
  pushU32(out, crc);
}

// Deflate "stored" blocks (BTYPE=00) wrapped in a zlib stream. Valid output,
// zero dependencies.
std::vector<uint8_t> zlibStore(const std::vector<uint8_t>& raw) {
  std::vector<uint8_t> out;
  out.reserve(raw.size() + raw.size() / 65535 * 5 + 16);
  out.push_back(0x78);
  out.push_back(0x01);
  size_t offset = 0;
  while (offset < raw.size()) {
    const size_t chunk = std::min<size_t>(65535, raw.size() - offset);
    const bool last = offset + chunk >= raw.size();
    out.push_back(last ? 1 : 0);
    out.push_back(static_cast<uint8_t>(chunk & 0xff));
    out.push_back(static_cast<uint8_t>((chunk >> 8) & 0xff));
    out.push_back(static_cast<uint8_t>(~chunk & 0xff));
    out.push_back(static_cast<uint8_t>((~chunk >> 8) & 0xff));
    out.insert(out.end(), raw.begin() + static_cast<long>(offset), raw.begin() + static_cast<long>(offset + chunk));
    offset += chunk;
  }
  if (raw.empty()) {
    out.push_back(1);
    out.push_back(0);
    out.push_back(0);
    out.push_back(0xff);
    out.push_back(0xff);
  }
  pushU32(out, adler32(raw.data(), raw.size()));
  return out;
}

}  // namespace

uint32_t crc32(const uint8_t* data, size_t length) {
  const uint32_t* table = crcTable();
  uint32_t crc = 0xffffffffu;
  for (size_t i = 0; i < length; i++) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >> 8);
  return crc ^ 0xffffffffu;
}

uint32_t adler32(const uint8_t* data, size_t length) {
  uint32_t a = 1, b = 0;
  for (size_t i = 0; i < length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return (b << 16) | a;
}

std::vector<uint8_t> encodePng(int width, int height, const std::vector<uint8_t>& rgb) {
  std::vector<uint8_t> out;
  const uint8_t signature[8] = {0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
  out.insert(out.end(), signature, signature + 8);

  std::vector<uint8_t> ihdr;
  pushU32(ihdr, static_cast<uint32_t>(width));
  pushU32(ihdr, static_cast<uint32_t>(height));
  ihdr.push_back(8);  // bit depth
  ihdr.push_back(2);  // colour type: RGB
  ihdr.push_back(0);  // compression
  ihdr.push_back(0);  // filter
  ihdr.push_back(0);  // interlace
  pushChunk(out, "IHDR", ihdr);

  std::vector<uint8_t> raw;
  raw.reserve(static_cast<size_t>(height) * (static_cast<size_t>(width) * 3 + 1));
  for (int y = 0; y < height; y++) {
    raw.push_back(0);  // filter: none
    const size_t rowStart = static_cast<size_t>(y) * static_cast<size_t>(width) * 3;
    raw.insert(raw.end(), rgb.begin() + static_cast<long>(rowStart),
               rgb.begin() + static_cast<long>(rowStart + static_cast<size_t>(width) * 3));
  }

  pushChunk(out, "IDAT", zlibStore(raw));
  pushChunk(out, "IEND", {});
  return out;
}

bool writePng(const std::string& path, int width, int height, const std::vector<uint8_t>& rgb) {
  const std::vector<uint8_t> png = encodePng(width, height, rgb);
  std::FILE* file = std::fopen(path.c_str(), "wb");
  if (!file) return false;
  const size_t written = std::fwrite(png.data(), 1, png.size(), file);
  std::fclose(file);
  return written == png.size();
}

}  // namespace astra
