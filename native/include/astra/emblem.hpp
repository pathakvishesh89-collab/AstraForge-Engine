// AstraForge native — embedded branding emblem (decoded at runtime by our PNG decoder).
#pragma once

#include "astra/image.hpp"

namespace astra {

/** Decoded 128x128 launcher emblem, loaded once from the bytes compiled into the binary. */
const Image& loadEmblemImage();

}  // namespace astra
