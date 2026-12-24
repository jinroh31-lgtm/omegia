#!/usr/bin/env bash
# Publication (nuage) : application autonome win-x64 + complément net48 → blanche/out/deploy/<version>/
set -euo pipefail
export PATH=/opt/dotnet8:$PATH DOTNET_ROOT=/opt/dotnet8 DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
SRC="$(cd "$(dirname "$0")/.." && pwd)"; VER="${1:-$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' "$SRC/Directory.Build.props")}"
OUT="$SRC/../out/deploy/$VER"; rm -rf "$OUT"; mkdir -p "$OUT/addin" "$OUT/scripts"
(cd "$SRC/web" && node scripts/build-player.mjs >/dev/null)
dotnet build "$SRC/dotnet/Loriot.Launcher" -c Release -v q
dotnet publish "$SRC/dotnet/Loriot.App" -c Release -r win-x64 --self-contained true -o "$OUT/app" -v q
dotnet build "$SRC/dotnet/Loriot.AddIn" -c Release -v q
cp "$SRC/dotnet/Loriot.AddIn/bin/Release/net48/Loriot.AddIn.dll" "$OUT/addin/"
if [ -f "$SRC/../out/bench-win-x64/loriot-bench.exe" ]; then cp -r "$SRC/../out/bench-win-x64" "$OUT/bench"; fi
cp "$SRC"/scripts/{register-addin,unregister-addin}.ps1 "$OUT/scripts/"
find "$OUT" -name '*.pdb' -delete
if [ -d "$OUT/app/runtimes" ]; then find "$OUT/app/runtimes" -mindepth 1 -maxdepth 2 -type d \( -name 'linux-*' -o -name 'macos-*' -o -name 'win-arm64' -o -name 'win-x86' \) -prune -exec rm -rf {} +; fi
test -f "$OUT/app/stable-diffusion.dll" && test -f "$OUT/app/runtimes/vulkan/win-x64/whisper.dll" && test -f "$OUT/app/Omegia.exe" && test -f "$OUT/app/lanceur/module.exe" && test -f "$OUT/app/web/tutoriel/index.html" && test -f "$OUT/app/web/tutorial/index.html" && test -f "$OUT/app/web/player-runtime/runtime-manifest.json" && test -f "$OUT/app/theme/Tokens.Clair.xaml"
echo "$OUT"
