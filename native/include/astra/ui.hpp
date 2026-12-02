// AstraForge native — immediate-mode 2D canvas used by the launcher and editor UI.
//
// Pure software drawing into an 8-bit RGB buffer: rounded panels, gradients, lines,
// the built-in 5x7 font and scaled image blits. No window system, no font files, no
// dependency — so the same code paints the Win32 launcher and the PNG previews that
// CI renders and checks.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "astra/image.hpp"

namespace astra {

struct UiColor {
  uint8_t r = 0, g = 0, b = 0;
};

constexpr UiColor rgb(uint8_t r, uint8_t g, uint8_t b) { return UiColor{r, g, b}; }
constexpr UiColor withAlpha(UiColor color, float alpha) {
  return UiColor{static_cast<uint8_t>(color.r * alpha), static_cast<uint8_t>(color.g * alpha),
                 static_cast<uint8_t>(color.b * alpha)};
}

struct UiRect {
  int x = 0, y = 0, w = 0, h = 0;
  bool contains(int px, int py) const { return px >= x && py >= y && px < x + w && py < y + h; }
  UiRect inset(int amount) const { return {x + amount, y + amount, w - 2 * amount, h - 2 * amount}; }
};

struct Canvas {
  int width = 0;
  int height = 0;
  std::vector<uint8_t> pixels;  // RGB, top-left origin

  Canvas() = default;
  Canvas(int w, int h) { resize(w, h); }

  void resize(int w, int h);
  void clear(UiColor color);

  void blendPixel(int x, int y, UiColor color, float alpha);
  void fillRect(UiRect rect, UiColor color, float alpha = 1.0f);
  void verticalGradient(UiRect rect, UiColor top, UiColor bottom);
  void horizontalGradient(UiRect rect, UiColor left, UiColor right);
  void fillRoundedRect(UiRect rect, int radius, UiColor color, float alpha = 1.0f);
  void strokeRoundedRect(UiRect rect, int radius, UiColor color, int thickness = 1, float alpha = 1.0f);
  void drawLine(int x0, int y0, int x1, int y1, UiColor color, float alpha = 1.0f, int thickness = 1);
  /** Soft radial glow around (cx, cy). */
  void glow(int cx, int cy, int radius, UiColor color, float strength);

  // Text: the built-in 5x7 font, integer scaling, one blank column of tracking.
  int textWidth(const std::string& text, int scale = 1, int tracking = 1) const;
  int textHeight(int scale = 1) const { return 7 * scale; }
  void drawText(int x, int y, const std::string& text, UiColor color, int scale = 1, int tracking = 1,
                float alpha = 1.0f);
  void drawTextCentered(UiRect box, const std::string& text, UiColor color, int scale = 1, int tracking = 1,
                        float alpha = 1.0f);

  /** Bilinear blit of a decoded image into `dst` (aspect ratio is not preserved). */
  void blitImage(const Image& image, UiRect dst, float alpha = 1.0f);

  /** Box-filter downsample by an integer factor into an RGB buffer. */
  std::vector<uint8_t> downsample(int factor) const;

  bool writePng(const std::string& path, int factor = 1) const;
};

}  // namespace astra
