#include "astra/ui.hpp"

#include <algorithm>
#include <cmath>

#include "astra/font5x7.hpp"
#include "astra/math.hpp"

namespace astra {
namespace {

UiColor mix(UiColor a, UiColor b, float t) {
  t = clampf(t, 0.0f, 1.0f);
  return UiColor{static_cast<uint8_t>(a.r + (b.r - a.r) * t), static_cast<uint8_t>(a.g + (b.g - a.g) * t),
                 static_cast<uint8_t>(a.b + (b.b - a.b) * t)};
}

}  // namespace

void Canvas::resize(int w, int h) {
  width = std::max(1, w);
  height = std::max(1, h);
  pixels.assign(static_cast<size_t>(width) * height * 3, 0);
}

void Canvas::clear(UiColor color) {
  for (int y = 0; y < height; y++) {
    uint8_t* row = pixels.data() + static_cast<size_t>(y) * width * 3;
    for (int x = 0; x < width; x++) {
      row[x * 3 + 0] = color.r;
      row[x * 3 + 1] = color.g;
      row[x * 3 + 2] = color.b;
    }
  }
}

void Canvas::blendPixel(int x, int y, UiColor color, float alpha) {
  if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0.0f) return;
  alpha = clampf(alpha, 0.0f, 1.0f);
  uint8_t* p = pixels.data() + (static_cast<size_t>(y) * width + x) * 3;
  p[0] = static_cast<uint8_t>(p[0] + (color.r - p[0]) * alpha);
  p[1] = static_cast<uint8_t>(p[1] + (color.g - p[1]) * alpha);
  p[2] = static_cast<uint8_t>(p[2] + (color.b - p[2]) * alpha);
}

void Canvas::fillRect(UiRect rect, UiColor color, float alpha) {
  const int x1 = std::min(width, rect.x + rect.w);
  const int y1 = std::min(height, rect.y + rect.h);
  for (int y = std::max(0, rect.y); y < y1; y++) {
    for (int x = std::max(0, rect.x); x < x1; x++) blendPixel(x, y, color, alpha);
  }
}

void Canvas::verticalGradient(UiRect rect, UiColor top, UiColor bottom) {
  const int y1 = std::min(height, rect.y + rect.h);
  for (int y = std::max(0, rect.y); y < y1; y++) {
    const float t = rect.h <= 1 ? 0.0f : static_cast<float>(y - rect.y) / static_cast<float>(rect.h - 1);
    const UiColor color = mix(top, bottom, t);
    const int x1 = std::min(width, rect.x + rect.w);
    for (int x = std::max(0, rect.x); x < x1; x++) blendPixel(x, y, color, 1.0f);
  }
}

void Canvas::horizontalGradient(UiRect rect, UiColor left, UiColor right) {
  const int x1 = std::min(width, rect.x + rect.w);
  for (int x = std::max(0, rect.x); x < x1; x++) {
    const float t = rect.w <= 1 ? 0.0f : static_cast<float>(x - rect.x) / static_cast<float>(rect.w - 1);
    const UiColor color = mix(left, right, t);
    const int y1 = std::min(height, rect.y + rect.h);
    for (int y = std::max(0, rect.y); y < y1; y++) blendPixel(x, y, color, 1.0f);
  }
}

void Canvas::fillRoundedRect(UiRect rect, int radius, UiColor color, float alpha) {
  radius = std::max(0, std::min(radius, std::min(rect.w, rect.h) / 2));
  const int y1 = std::min(height, rect.y + rect.h);
  for (int y = std::max(0, rect.y); y < y1; y++) {
    for (int x = std::max(0, rect.x); x < std::min(width, rect.x + rect.w); x++) {
      const int dx = std::min(x - rect.x, rect.x + rect.w - 1 - x);
      const int dy = std::min(y - rect.y, rect.y + rect.h - 1 - y);
      if (dx < radius && dy < radius) {
        const int cx = radius - dx;
        const int cy = radius - dy;
        if (cx * cx + cy * cy > radius * radius) continue;  // outside the corner arc
      }
      blendPixel(x, y, color, alpha);
    }
  }
}

void Canvas::strokeRoundedRect(UiRect rect, int radius, UiColor color, int thickness, float alpha) {
  for (int i = 0; i < std::max(1, thickness); i++) {
    const UiRect ring = rect.inset(i);
    const int r = std::max(0, radius - i);
    const int y1 = std::min(height, ring.y + ring.h);
    for (int y = std::max(0, ring.y); y < y1; y++) {
      for (int x = std::max(0, ring.x); x < std::min(width, ring.x + ring.w); x++) {
        const int dx = std::min(x - ring.x, ring.x + ring.w - 1 - x);
        const int dy = std::min(y - ring.y, ring.y + ring.h - 1 - y);
        if (dx > 0 && dy > 0) continue;  // interior, not an edge
        if (dx < r && dy < r) {
          const int cx = r - dx;
          const int cy = r - dy;
          const float distance = std::sqrt(static_cast<float>(cx * cx + cy * cy));
          if (std::fabs(distance - static_cast<float>(r)) > 0.75f) continue;
        }
        blendPixel(x, y, color, alpha);
      }
    }
  }
}

void Canvas::drawLine(int x0, int y0, int x1, int y1, UiColor color, float alpha, int thickness) {
  const int dx = std::abs(x1 - x0);
  const int dy = std::abs(y1 - y0);
  const int steps = std::max(dx, dy);
  if (steps == 0) {
    fillRect({x0, y0, thickness, thickness}, color, alpha);
    return;
  }
  for (int i = 0; i <= steps; i++) {
    const float t = static_cast<float>(i) / static_cast<float>(steps);
    const int x = static_cast<int>(x0 + (x1 - x0) * t);
    const int y = static_cast<int>(y0 + (y1 - y0) * t);
    fillRect({x - thickness / 2, y - thickness / 2, thickness, thickness}, color, alpha);
  }
}

void Canvas::glow(int cx, int cy, int radius, UiColor color, float strength) {
  const int x0 = std::max(0, cx - radius);
  const int y0 = std::max(0, cy - radius);
  const int x1 = std::min(width, cx + radius);
  const int y1 = std::min(height, cy + radius);
  const float r2 = static_cast<float>(radius * radius);
  for (int y = y0; y < y1; y++) {
    for (int x = x0; x < x1; x++) {
      const float dx = static_cast<float>(x - cx);
      const float dy = static_cast<float>(y - cy);
      const float d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      const float falloff = 1.0f - std::sqrt(d2 / r2);
      blendPixel(x, y, color, falloff * falloff * strength);
    }
  }
}

int Canvas::textWidth(const std::string& text, int scale, int tracking) const {
  if (text.empty()) return 0;
  return static_cast<int>(text.size()) * (5 + tracking) * scale - tracking * scale;
}

void Canvas::drawText(int x, int y, const std::string& text, UiColor color, int scale, int tracking, float alpha) {
  scale = std::max(1, scale);
  int cursor = x;
  for (const char c : text) {
    const unsigned char* rows = glyphRows(c);
    if (rows) {
      for (int row = 0; row < 7; row++) {
        const unsigned char bits = rows[row];
        for (int col = 0; col < 5; col++) {
          if ((bits & (1u << (4 - col))) == 0) continue;
          fillRect({cursor + col * scale, y + row * scale, scale, scale}, color, alpha);
        }
      }
    }
    cursor += (5 + tracking) * scale;
  }
}

void Canvas::drawTextCentered(UiRect box, const std::string& text, UiColor color, int scale, int tracking,
                              float alpha) {
  const int w = textWidth(text, scale, tracking);
  drawText(box.x + (box.w - w) / 2, box.y + (box.h - textHeight(scale)) / 2, text, color, scale, tracking, alpha);
}

void Canvas::blitImage(const Image& image, UiRect dst, float alpha) {
  if (image.empty() || dst.w <= 0 || dst.h <= 0) return;
  for (int y = 0; y < dst.h; y++) {
    for (int x = 0; x < dst.w; x++) {
      uint8_t texel[4] = {255, 255, 255, 255};
      sampleImage(image, (static_cast<float>(x) + 0.5f) / static_cast<float>(dst.w),
                  (static_cast<float>(y) + 0.5f) / static_cast<float>(dst.h), texel);
      blendPixel(dst.x + x, dst.y + y, UiColor{texel[0], texel[1], texel[2]}, alpha * (texel[3] / 255.0f));
    }
  }
}

std::vector<uint8_t> Canvas::downsample(int factor) const {
  factor = std::max(1, factor);
  const int outWidth = std::max(1, width / factor);
  const int outHeight = std::max(1, height / factor);
  std::vector<uint8_t> out(static_cast<size_t>(outWidth) * outHeight * 3, 0);
  for (int y = 0; y < outHeight; y++) {
    for (int x = 0; x < outWidth; x++) {
      int sum[3] = {0, 0, 0};
      int count = 0;
      for (int dy = 0; dy < factor; dy++) {
        const int sy = y * factor + dy;
        if (sy >= height) break;
        for (int dx = 0; dx < factor; dx++) {
          const int sx = x * factor + dx;
          if (sx >= width) continue;
          const uint8_t* p = pixels.data() + (static_cast<size_t>(sy) * width + sx) * 3;
          sum[0] += p[0];
          sum[1] += p[1];
          sum[2] += p[2];
          count++;
        }
      }
      if (count == 0) count = 1;
      const size_t index = (static_cast<size_t>(y) * outWidth + x) * 3;
      out[index + 0] = static_cast<uint8_t>(sum[0] / count);
      out[index + 1] = static_cast<uint8_t>(sum[1] / count);
      out[index + 2] = static_cast<uint8_t>(sum[2] / count);
    }
  }
  return out;
}

bool Canvas::writePng(const std::string& path, int factor) const {
  factor = std::max(1, factor);
  if (factor == 1) return astra::writePng(path, width, height, pixels);
  const std::vector<uint8_t> small = downsample(factor);
  return astra::writePng(path, width / factor, height / factor, small);
}

}  // namespace astra
