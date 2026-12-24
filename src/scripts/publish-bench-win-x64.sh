#!/usr/bin/env bash
# Publication autonome win-x64 de loriot-bench (aucun SDK ni runtime à installer sur le poste).
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
export PATH=/opt/dotnet8:$PATH DOTNET_ROOT=/opt/dotnet8 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
out="$here/../out/bench-win-x64"
dotnet publish "$here/dotnet/Loriot.Bench/Loriot.Bench.csproj" -c Release -r win-x64 --self-contained true -o "$out" -v q
cp "$here/tables/provisional/presets.csv" "$out/" 
(cd "$out" && sha256sum * > SHA256SUMS 2>/dev/null || true)
echo "banc publié : $out"
