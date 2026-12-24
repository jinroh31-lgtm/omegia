#!/usr/bin/env bash
# run-tr.sh <corpus> <travail> <plage> [planche cas]
set -uo pipefail; export PATH=/opt/dotnet8:$PATH DOTNET_ROOT=/opt/dotnet8; B="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$2/TR"
(cd "$B/../web" && node scripts/build.mjs >/dev/null); dotnet build "$B/../dotnet/Loriot.Bench" -c Release -v q 2>&1 | grep -E ' error '
rm -rf "$2/TR/mod" "$2"/cap/TR-*; dotnet "$B/../dotnet/Loriot.Bench/bin/Release/net8.0/loriot-bench.dll" module --pptx "$1/TR.pptx" --runtime "$B/../web/dist/runtime" --out "$2/TR/mod" >/dev/null
node "$B/capture-tr.mjs" "$2/TR/mod" "$1/TR.json" "$2/cap" "$3"; python3 "$B/compare-tr.py" "$1/TR.mp4" "$1/TR.json" "$2/cap" "$2/TR.rapport.json"
