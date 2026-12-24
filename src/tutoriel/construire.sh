#!/usr/bin/env bash
# Construit le cours d'accueil en français et en anglais : présentation, projet, puis module. Il faut python-pptx, la police Inter et le lecteur déjà construit.
set -euo pipefail
cd "$(dirname "$0")/.."
FONTS="${INTER_DIR:-/usr/share/fonts/opentype/inter}"
for L in fr en; do
  python3 tutoriel/make.py $L; S=tutoriel/sortie/$L; M=tutoriel/module; if [ $L = en ]; then M=tutoriel/module-en; fi
  rm -rf $M
  dotnet run --project dotnet/tools/Loriot.PublishCli -c Release -- --pptx $S/accueil.pptx --presets tables/provisional/presets.csv --fonts "$FONTS" --project $S/projet.json --content $S --runtime web/dist/player-runtime --out $M --check
done
