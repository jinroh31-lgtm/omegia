#!/usr/bin/env bash
# Paquet de déploiement → blanche/dist/ : omegia-<version>.zip, SHA256SUMS, deploy.ps1 (à déposer dans le dossier autorisé).
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"; VER="${1:-$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' "$SRC/Directory.Build.props")}"
IN="$SRC/../out/deploy/$VER"; DIST="$SRC/../dist"; mkdir -p "$DIST"
(cd "$IN" && rm -f FICHIERS.sha256 && find . -type f ! -name FICHIERS.sha256 -printf '%P\n' | LC_ALL=C sort | while IFS= read -r f; do sha256sum "$f"; done > /tmp/fichiers.$$ && mv /tmp/fichiers.$$ FICHIERS.sha256)
rm -f "$DIST/omegia-$VER.zip"; (cd "$IN" && zip -qr -X "$(cd "$DIST" && pwd)/omegia-$VER.zip" .)
rm -f "$DIST"/omegia-*.zip.old; find "$DIST" -name "omegia-*.zip" ! -name "omegia-$VER.zip" -delete
cp "$SRC/scripts/deploy.ps1" "$SRC/scripts/unregister-addin.ps1" "$SRC/scripts/installer.ps1" "$SRC/scripts/desinstaller.ps1" "$SRC/scripts/"*Omegia.cmd "$DIST/"
(cd "$DIST" && sha256sum "omegia-$VER.zip" *.ps1 > SHA256SUMS && cat SHA256SUMS && du -h "omegia-$VER.zip")
