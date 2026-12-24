#!/usr/bin/env bash
# Mesure complète en nuage : run.sh <dossier du corpus filmé> <dossier de travail> [familles]
set -uo pipefail
export PATH=/opt/dotnet8:$PATH DOTNET_ROOT=/opt/dotnet8 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
B="$(cd "$(dirname "$0")" && pwd)"; S="$B/.."; IN="$1"; W="$2"; F="${3:-EN EX EM PA}"; mkdir -p "$W"
(cd "$S/web" && node scripts/build.mjs >/dev/null); dotnet build "$S/dotnet/Loriot.Bench" -c Release -v q 2>&1 | grep -E ' error ' | sort -u && exit 1 || true
one() { rm -rf "$W/$1/mod"; mkdir -p "$W/$1"; dotnet "$S/dotnet/Loriot.Bench/bin/Release/net8.0/loriot-bench.dll" module --pptx "$IN/$1.pptx" --runtime "$S/web/dist/runtime" --out "$W/$1/mod" >"$W/$1.log" && node "$B/capture.mjs" "$W/$1/mod" "$IN/$1.json" "$W/cap" >>"$W/$1.log" && python3 "$B/compare.py" "$IN/$1.mp4" "$IN/$1.json" "$W/cap" "$W/$1.rapport.json" >"$W/$1.txt" || { echo "ECHEC $1"; tail -5 "$W/$1.log"; }; }
export -f one; export IN W S B; printf '%s\n' $F | xargs -P 2 -I{} bash -c 'one {}'
for f in $F; do cat "$W/$f.txt" 2>/dev/null; done
