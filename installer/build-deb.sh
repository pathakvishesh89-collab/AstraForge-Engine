#!/usr/bin/env bash
# Builds a Debian package for the Linux build. Usage: build-deb.sh <version> <bin-dir> <out-dir>
set -euo pipefail
version="${1:?version}"
version="${version#v}"  # Debian versions must start with a digit
bindir="${2:?bin dir}"
outdir="${3:?out dir}"
root="astraforge_${version}_amd64"

rm -rf "$root"
mkdir -p "$root/DEBIAN" "$root/usr/bin" "$root/usr/share/astraforge/samples" "$root/usr/share/doc/astraforge"
install -m 0755 "$bindir/astraforge" "$root/usr/bin/astraforge"
install -m 0755 "$bindir/astra_tests" "$root/usr/bin/astra_tests"
cp samples/*.astra "$root/usr/share/astraforge/samples/" 2>/dev/null || cp native/samples/*.astra "$root/usr/share/astraforge/samples/"
cp LICENSE README.md "$root/usr/share/doc/astraforge/"
cp docs/scripting.md docs/editor.md "$root/usr/share/doc/astraforge/" 2>/dev/null || true

cat > "$root/DEBIAN/control" <<CONTROL
Package: astraforge
Version: ${version#v}
Section: graphics
Priority: optional
Architecture: amd64
Maintainer: AstraForge <astraforge@example.com>
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Description: AstraForge Engine — native C++20 game engine, editor and AstraScript runtime
 A from-scratch 3D game engine: software rasteriser plus Direct3D 11 on Windows, glTF/OBJ
 import, rigid-body physics, AstraScript gameplay language and an editor with scene tree,
 inspector, viewport and console. This package installs the command-line engine.
CONTROL

mkdir -p "$outdir"
dpkg-deb --build --root-owner-group "$root" "$outdir/${root}.deb"
echo "built $outdir/${root}.deb"
