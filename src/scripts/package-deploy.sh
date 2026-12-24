#!/usr/bin/env bash
# Paquet de déploiement → blanche/dist/ : eapsilon-<version>.zip, SHA256SUMS, deploy.ps1 (à déposer dans le dossier autorisé).
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"; VER="${1:-$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' "$SRC/Directory.Build.props")}"
IN="$SRC/../out/deploy/$VER"; DIST="$SRC/../dist"; mkdir -p "$DIST"
(cd "$IN" && rm -f FICHIERS.sha256 && find . -type f ! -name FICHIERS.sha256 -printf '%P\n' | LC_ALL=C sort | while IFS= read -r f; do sha256sum "$f"; done > /tmp/fichiers.$$ && mv /tmp/fichiers.$$ FICHIERS.sha256)
rm -f "$DIST/eapsilon-$VER.zip"; (cd "$IN" && zip -qr -X "$(cd "$DIST" && pwd)/eapsilon-$VER.zip" .)
rm -f "$DIST"/eapsilon-*.zip.old; find "$DIST" -name "eapsilon-*.zip" ! -name "eapsilon-$VER.zip" -delete
cp "$SRC/scripts/deploy.ps1" "$SRC/scripts/unregister-addin.ps1" "$SRC/scripts/installer.ps1" "$SRC/scripts/desinstaller.ps1" "$SRC/scripts/"*Eapsilon.cmd "$DIST/"
(cd "$DIST" && sha256sum "eapsilon-$VER.zip" *.ps1 > SHA256SUMS && cat SHA256SUMS && du -h "eapsilon-$VER.zip")
