#!/usr/bin/env bash
# Installateur en un seul fichier → blanche/dist/Eapsilon-Setup-<version>.exe (NSIS : makensis). À lancer après package-deploy.sh.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"; VER="${1:-$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' "$SRC/Directory.Build.props")}"; DIST="$(cd "$SRC/../dist" && pwd)"; LIC="$(mktemp --suffix=.txt)"
printf '\xef\xbb\xbf' > "$LIC"; cat "$SRC/../LICENSE" >> "$LIC"
makensis -V2 -INPUTCHARSET UTF8 -DVERSION="$VER" -DDIST="$DIST" -DICO="$SRC/../design/logo/eapsilon.ico" -DLICENCE="$LIC" -DSIZEKB="$(du -sk "$SRC/../out/deploy/$VER" | cut -f1)" -DOUT="$DIST/Eapsilon-Setup-$VER.exe" "$SRC/scripts/setup.nsi"
rm -f "$LIC"; (cd "$DIST" && sha256sum "Eapsilon-Setup-$VER.exe" | tee "Eapsilon-Setup-$VER.exe.sha256")
