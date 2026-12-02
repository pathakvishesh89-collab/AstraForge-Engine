// AstraForge native — built-in UI font access.
#pragma once

namespace astra {

/** Returns 7 rows of 5-bit masks for `c` (lowercase folds to uppercase), or nullptr. */
const unsigned char* glyphRows(char c);

}  // namespace astra
