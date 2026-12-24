#!/usr/bin/env bash
# Construit le cours d'accueil : présentation, projet, puis module dans tutoriel/module. Il faut python-pptx, la police Inter et le lecteur déjà construit.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 tutoriel/make.py
FONTS="${INTER_DIR:-/usr/share/fonts/opentype/inter}"
rm -rf tutoriel/module
dotnet run --project dotnet/tools/Loriot.PublishCli -c Release -- --pptx tutoriel/sortie/accueil.pptx --presets tables/provisional/presets.csv --fonts "$FONTS" --project tutoriel/sortie/projet.json --content tutoriel/sortie --runtime web/dist/player-runtime --out tutoriel/module --check
