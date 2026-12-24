#!/usr/bin/env bash
# CI de Dev B (nuage). PWSH=<chemin de pwsh> pour essayer aussi les scripts PowerShell sur le paquet produit.
set -euo pipefail
export PATH=/opt/dotnet8:$PATH DOTNET_ROOT=/opt/dotnet8 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
cd "$(dirname "$0")/.."
(cd web && npx tsc -p tsconfig.devb.json --noEmit && node scripts/build-player.mjs >/dev/null && npx vitest run)
dotnet build dotnet/Loriot.AddIn -c Release -v q
dotnet build Loriot.sln -c Release -v q
dotnet test Loriot.sln -c Release --no-build
(cd web && node e2e/devb/run-devb.mjs)
if [ -n "${PWSH:-}" ] && [ -d ../dist ]; then "$PWSH" -NoProfile -File scripts/test-scripts.ps1 -Dist "$PWD/../dist" -Version 0.1.0; fi
echo "CI Dev B : vert"
