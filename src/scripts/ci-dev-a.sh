#!/usr/bin/env bash
# CI du périmètre Dev A (nuage) : web (types, unitaires, runtime, module d'exemple, e2e) + .NET (compilation, tests) + banc win-x64.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
export PATH=/opt/dotnet8:$PATH DOTNET_ROOT=/opt/dotnet8 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
cd "$here/web"
npm ci --no-audit --no-fund >/dev/null
npx tsc -p tsconfig.json --noEmit
node scripts/gen-schema.mjs --check
node fixtures/build-fixture.mjs
npx vitest run packages/engine packages/model-types
node scripts/build.mjs
node scripts/publish-sample.mjs
node e2e/run-e2e.mjs
cd "$here"
for t in Loriot.Ooxml.Tests Loriot.Convert.Tests Loriot.Publish.Scene.Tests Loriot.Bench.Metrics.Tests Loriot.Bench.Tests; do
  dotnet test "dotnet/tests/$t" -v q
done
"$here/scripts/publish-bench-win-x64.sh"
