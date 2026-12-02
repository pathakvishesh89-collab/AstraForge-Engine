// AstraForge native — PNG decoder with a from-scratch DEFLATE (RFC 1951) inflater.
//
// Supports colour types 0 (grey), 2 (RGB), 4 (grey+alpha) and 6 (RGBA) at bit
// depths 1/2/4/8/16, no interlacing, and all five filter types. That covers
// every PNG a glTF exporter or texture tool produces in practice.

#include "astra/image.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace astra {
namespace {

struct BitReader {
  const uint8_t* data = nullptr;
  size_t size = 0;
  size_t pos = 0;
  uint32_t buffer = 0;
  int bits = 0;
  bool failed = false;

  uint32_t take(int count) {
    if (count <= 0) return 0;
    int padding = 0;
    while (bits < count) {
      if (pos < size) {
        buffer |= static_cast<uint32_t>(data[pos++]) << bits;
        bits += 8;
      } else if (padding < 4) {
        // The last code of a stream may be implicitly zero-padded.
        padding++;
        bits += 8;
      } else {
        failed = true;
        return 0;
      }
    }
    const uint32_t value = buffer & ((1u << count) - 1u);
    buffer >>= count;
    bits -= count;
    return value;
  }

  void alignToByte() {
    const int drop = bits % 8;
    buffer >>= drop;
    bits -= drop;
  }
};

struct Huffman {
  static constexpr int kMaxBits = 15;
  // Canonical code lookup by (length, code).
  std::vector<int> counts;
  std::vector<int> symbols;

  bool build(const uint8_t* lengths, int count) {
    counts.assign(kMaxBits + 1, 0);
    symbols.assign(static_cast<size_t>(count), 0);
    for (int i = 0; i < count; i++) {
      if (lengths[i] > kMaxBits) return false;
      counts[lengths[i]]++;
    }
    if (counts[0] == count) return true;  // no codes
    int left = 1;
    for (int len = 1; len <= kMaxBits; len++) {
      left = (left << 1) - counts[len];
      if (left < 0) return false;
    }
    std::vector<int> offsets(kMaxBits + 1, 0);
    for (int len = 1; len < kMaxBits; len++) offsets[len + 1] = offsets[len] + counts[len];
    for (int symbol = 0; symbol < count; symbol++) {
      if (lengths[symbol] != 0) symbols[static_cast<size_t>(offsets[lengths[symbol]]++)] = symbol;
    }
    return true;
  }

  int decode(BitReader& reader) const {
    int code = 0;
    int first = 0;
    int index = 0;
    for (int len = 1; len <= kMaxBits; len++) {
      code |= static_cast<int>(reader.take(1));
      const int count = counts[static_cast<size_t>(len)];
      if (code - first < count) return symbols[static_cast<size_t>(index + (code - first))];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    return -1;
  }
};

const int kLengthBase[29] = {3,  4,  5,  6,  7,  8,  9,  10, 11,  13,  15,  17,  19,  23, 27,
                             31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258};
const int kLengthExtra[29] = {0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2,
                              2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
const int kDistanceBase[30] = {1,    2,    3,    4,    5,    7,     9,     13,    17,   25,
                               33,   49,   65,   97,   129,  193,   257,   385,   513,  769,
                               1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577};
const int kDistanceExtra[30] = {0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6,
                                6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};

bool inflateCodes(BitReader& reader, const Huffman& literal, const Huffman& distance,
                  std::vector<uint8_t>& out) {
  while (true) {
    const int symbol = literal.decode(reader);
    if (symbol < 0 || reader.failed) return false;
    if (symbol < 256) {
      out.push_back(static_cast<uint8_t>(symbol));
    } else if (symbol == 256) {
      return true;
    } else {
      const int lengthIndex = symbol - 257;
      if (lengthIndex >= 29) return false;
      const int length = kLengthBase[lengthIndex] + static_cast<int>(reader.take(kLengthExtra[lengthIndex]));
      const int distanceSymbol = distance.decode(reader);
      if (distanceSymbol < 0 || distanceSymbol >= 30) return false;
      const int distanceValue =
          kDistanceBase[distanceSymbol] + static_cast<int>(reader.take(kDistanceExtra[distanceSymbol]));
      if (distanceValue <= 0 || static_cast<size_t>(distanceValue) > out.size()) return false;
      const size_t start = out.size() - static_cast<size_t>(distanceValue);
      for (int i = 0; i < length; i++) out.push_back(out[start + static_cast<size_t>(i)]);
    }
    if (out.size() > (1u << 28)) return false;
  }
}

bool inflate(const uint8_t* data, size_t size, std::vector<uint8_t>& out) {
  if (size < 2) return false;
  // zlib header: CMF/FLG. Only deflate (CM=8) with 32K window is valid for PNG.
  if ((data[0] & 0x0f) != 8) return false;
  if (((data[0] << 8) | data[1]) % 31 != 0) return false;

  BitReader reader;
  reader.data = data + 2;
  reader.size = size - 2;

  bool last = false;
  while (!last) {
    last = reader.take(1) != 0;
    const int type = static_cast<int>(reader.take(2));
    if (type == 0) {
      reader.alignToByte();
      const uint32_t length = reader.take(16);
      const uint32_t inverse = reader.take(16);
      if ((length ^ 0xffffu) != inverse) return false;
      for (uint32_t i = 0; i < length; i++) {
        out.push_back(static_cast<uint8_t>(reader.take(8)));
      }
    } else if (type == 1) {
      uint8_t lengths[288];
      for (int i = 0; i < 144; i++) lengths[i] = 8;
      for (int i = 144; i < 256; i++) lengths[i] = 9;
      for (int i = 256; i < 280; i++) lengths[i] = 7;
      for (int i = 280; i < 288; i++) lengths[i] = 8;
      Huffman literal, distance;
      if (!literal.build(lengths, 288)) return false;
      uint8_t distanceLengths[30];
      for (int i = 0; i < 30; i++) distanceLengths[i] = 5;
      if (!distance.build(distanceLengths, 30)) return false;
      if (!inflateCodes(reader, literal, distance, out)) return false;
    } else if (type == 2) {
      const int literalCount = static_cast<int>(reader.take(5)) + 257;
      const int distanceCount = static_cast<int>(reader.take(5)) + 1;
      const int codeCount = static_cast<int>(reader.take(4)) + 4;
      if (literalCount > 286 || distanceCount > 30) return false;
      const int order[19] = {16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15};
      uint8_t codeLengths[19] = {0};
      for (int i = 0; i < codeCount; i++) codeLengths[order[i]] = static_cast<uint8_t>(reader.take(3));
      Huffman codeHuffman;
      if (!codeHuffman.build(codeLengths, 19)) return false;

      uint8_t lengths[288 + 30] = {0};
      const int total = literalCount + distanceCount;
      int index = 0;
      while (index < total) {
        const int symbol = codeHuffman.decode(reader);
        if (symbol < 0 || reader.failed) return false;
        if (symbol < 16) {
          lengths[index++] = static_cast<uint8_t>(symbol);
        } else if (symbol == 16) {
          if (index == 0) return false;
          const int repeat = 3 + static_cast<int>(reader.take(2));
          const uint8_t previous = lengths[index - 1];
          for (int i = 0; i < repeat && index < total; i++) lengths[index++] = previous;
        } else if (symbol == 17) {
          const int repeat = 3 + static_cast<int>(reader.take(3));
          for (int i = 0; i < repeat && index < total; i++) lengths[index++] = 0;
        } else if (symbol == 18) {
          const int repeat = 11 + static_cast<int>(reader.take(7));
          for (int i = 0; i < repeat && index < total; i++) lengths[index++] = 0;
        } else {
          return false;
        }
      }
      Huffman literal, distance;
      if (!literal.build(lengths, literalCount)) return false;
      if (!distance.build(lengths + literalCount, distanceCount)) return false;
      if (!inflateCodes(reader, literal, distance, out)) return false;
    } else {
      return false;
    }
  }
  return true;
}

uint32_t readU32(const uint8_t* p) {
  return (static_cast<uint32_t>(p[0]) << 24) | (static_cast<uint32_t>(p[1]) << 16) |
         (static_cast<uint32_t>(p[2]) << 8) | static_cast<uint32_t>(p[3]);
}

int paeth(int a, int b, int c) {
  const int p = a + b - c;
  const int pa = std::abs(p - a);
  const int pb = std::abs(p - b);
  const int pc = std::abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

}  // namespace

const uint8_t* Image::texel(int x, int y) const {
  if (x < 0 || y < 0 || x >= width || y >= height) return nullptr;
  const size_t stride = static_cast<size_t>(channels);
  return pixels.data() + (static_cast<size_t>(y) * width + x) * stride;
}

Image decodePng(const uint8_t* data, size_t size, std::string* error) {
  auto fail = [&](const char* message) {
    if (error) *error = message;
    return Image{};
  };
  if (!data || size < 8) return fail("PNG payload too small");
  static const uint8_t signature[8] = {0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
  if (std::memcmp(data, signature, 8) != 0) return fail("missing PNG signature");

  int width = 0;
  int height = 0;
  int bitDepth = 8;
  int colourType = 0;
  int interlace = 0;
  std::vector<uint8_t> imageData;

  size_t offset = 8;
  while (offset + 8 <= size) {
    const uint32_t length = readU32(data + offset);
    const char* type = reinterpret_cast<const char*>(data + offset + 4);
    const size_t payload = offset + 8;
    if (payload + length + 4 > size) return fail("truncated PNG chunk");

    if (std::memcmp(type, "IHDR", 4) == 0) {
      if (length < 13) return fail("IHDR too short");
      width = static_cast<int>(readU32(data + payload));
      height = static_cast<int>(readU32(data + payload + 4));
      bitDepth = data[payload + 8];
      colourType = data[payload + 9];
      interlace = data[payload + 12];
    } else if (std::memcmp(type, "IDAT", 4) == 0) {
      imageData.insert(imageData.end(), data + payload, data + payload + length);
    } else if (std::memcmp(type, "IEND", 4) == 0) {
      break;
    }
    offset = payload + length + 4;
  }

  if (width <= 0 || height <= 0) return fail("missing or invalid IHDR");
  if (interlace != 0) return fail("interlaced PNG is not supported");
  if (!(bitDepth == 1 || bitDepth == 2 || bitDepth == 4 || bitDepth == 8 || bitDepth == 16)) {
    return fail("unsupported bit depth");
  }
  if (!(colourType == 0 || colourType == 2 || colourType == 4 || colourType == 6)) {
    return fail("unsupported colour type");
  }
  if (imageData.empty()) return fail("no image data");

  std::vector<uint8_t> raw;
  if (!inflate(imageData.data(), imageData.size(), raw)) return fail("inflate failed");

  int channels = 1;
  if (colourType == 2) channels = 3;
  else if (colourType == 4) channels = 2;
  else if (colourType == 6) channels = 4;

  const size_t bitsPerPixel = static_cast<size_t>(channels) * bitDepth;
  const size_t bytesPerRow = (static_cast<size_t>(width) * bitsPerPixel + 7) / 8;
  const size_t expected = (bytesPerRow + 1) * static_cast<size_t>(height);
  if (raw.size() < expected) return fail("decompressed PNG is short");

  std::vector<uint8_t> unfiltered(expected - static_cast<size_t>(height));
  const size_t bpp = std::max<size_t>(1, bitsPerPixel / 8);
  for (int y = 0; y < height; y++) {
    const uint8_t filter = raw[static_cast<size_t>(y) * (bytesPerRow + 1)];
    const uint8_t* source = raw.data() + static_cast<size_t>(y) * (bytesPerRow + 1) + 1;
    uint8_t* target = unfiltered.data() + static_cast<size_t>(y) * bytesPerRow;
    const uint8_t* prior = y > 0 ? unfiltered.data() + static_cast<size_t>(y - 1) * bytesPerRow : nullptr;
    for (size_t x = 0; x < bytesPerRow; x++) {
      const int a = x >= bpp ? target[x - bpp] : 0;
      const int b = prior ? prior[x] : 0;
      const int c = (prior && x >= bpp) ? prior[x - bpp] : 0;
      const int value = source[x];
      switch (filter) {
        case 0: target[x] = static_cast<uint8_t>(value); break;
        case 1: target[x] = static_cast<uint8_t>(value + a); break;
        case 2: target[x] = static_cast<uint8_t>(value + b); break;
        case 3: target[x] = static_cast<uint8_t>(value + ((a + b) >> 1)); break;
        case 4: target[x] = static_cast<uint8_t>(value + paeth(a, b, c)); break;
        default: return fail("invalid PNG filter");
      }
    }
  }

  Image image;
  image.width = width;
  image.height = height;
  image.channels = channels;
  image.pixels.resize(static_cast<size_t>(width) * height * channels);

  const int maxValue = (1 << bitDepth) - 1;
  for (int y = 0; y < height; y++) {
    const uint8_t* row = unfiltered.data() + static_cast<size_t>(y) * bytesPerRow;
    for (int x = 0; x < width; x++) {
      for (int c = 0; c < channels; c++) {
        int value = 0;
        if (bitDepth == 8) {
          value = row[static_cast<size_t>(x) * channels + c];
        } else if (bitDepth == 16) {
          const size_t at = (static_cast<size_t>(x) * channels + c) * 2;
          value = row[at];  // take the high byte
        } else {
          const size_t bitIndex = (static_cast<size_t>(x) * channels + c) * bitDepth;
          const size_t byteIndex = bitIndex / 8;
          const int shift = 8 - bitDepth - static_cast<int>(bitIndex % 8);
          const int packed = (row[byteIndex] >> shift) & maxValue;
          value = packed * 255 / maxValue;
        }
        image.pixels[(static_cast<size_t>(y) * width + x) * channels + c] = static_cast<uint8_t>(value);
      }
    }
  }
  if (error) error->clear();
  return image;
}

Image loadPng(const std::string& path, std::string* error) {
  std::FILE* file = std::fopen(path.c_str(), "rb");
  if (!file) {
    if (error) *error = "could not open " + path;
    return Image{};
  }
  std::fseek(file, 0, SEEK_END);
  const long length = std::ftell(file);
  std::fseek(file, 0, SEEK_SET);
  if (length <= 0) {
    std::fclose(file);
    if (error) *error = "empty file";
    return Image{};
  }
  std::vector<uint8_t> buffer(static_cast<size_t>(length));
  const size_t read = std::fread(buffer.data(), 1, buffer.size(), file);
  std::fclose(file);
  if (read != buffer.size()) {
    if (error) *error = "short read";
    return Image{};
  }
  return decodePng(buffer.data(), buffer.size(), error);
}

void sampleImage(const Image& image, float u, float v, uint8_t out[4]) {
  out[0] = out[1] = out[2] = 255;
  out[3] = 255;
  if (image.empty()) return;
  u = u - std::floor(u);
  v = v - std::floor(v);
  const float fx = u * static_cast<float>(image.width) - 0.5f;
  const float fy = v * static_cast<float>(image.height) - 0.5f;
  const int x0 = static_cast<int>(std::floor(fx));
  const int y0 = static_cast<int>(std::floor(fy));
  const float tx = fx - static_cast<float>(x0);
  const float ty = fy - static_cast<float>(y0);
  auto wrap = [](int value, int limit) {
    const int m = value % limit;
    return m < 0 ? m + limit : m;
  };
  const int channels = image.channels;
  float accum[4] = {0, 0, 0, 0};
  for (int dy = 0; dy < 2; dy++) {
    for (int dx = 0; dx < 2; dx++) {
      const int sx = wrap(x0 + dx, image.width);
      const int sy = wrap(y0 + dy, image.height);
      const uint8_t* texel = image.texel(sx, sy);
      const float weight = (dx == 0 ? 1.0f - tx : tx) * (dy == 0 ? 1.0f - ty : ty);
      for (int c = 0; c < 4; c++) {
        const int source = channels == 4 ? c : (channels == 3 ? std::min(c, 2) : (c == 3 ? 0 : c));
        accum[c] += static_cast<float>(texel[source]) * weight;
      }
    }
  }
  for (int c = 0; c < 4; c++) out[c] = static_cast<uint8_t>(std::clamp(accum[c], 0.0f, 255.0f));
}

}  // namespace astra
