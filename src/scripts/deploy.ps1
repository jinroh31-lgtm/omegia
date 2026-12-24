#requires -Version 5.1
<#
  Déploiement d'Eapsilon pour l'utilisateur courant (architecture §8.1). Aucun droit administrateur, aucun téléchargement.
  Actions : M2 (copie des binaires sous %LOCALAPPDATA%\loriot\app\<version>), M3 (Unblock-File sur ces fichiers).
  N'inscrit PAS le complément : voir scripts\register-addin.ps1 (M4). -WhatIf montre sans rien écrire.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [string]$Source
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
if (-not $Source) { $Source = Split-Path -Parent $MyInvocation.MyCommand.Path }
$zip = Join-Path $Source "eapsilon-$Version.zip"
$sums = Join-Path $Source 'SHA256SUMS'
foreach ($f in @($zip, $sums)) { if (-not (Test-Path -LiteralPath $f)) { throw "Fichier absent : $f" } }
$line = Get-Content -LiteralPath $sums | Where-Object { $_ -match "\s\*?eapsilon-$([regex]::Escape($Version))\.zip$" } | Select-Object -First 1
if (-not $line) { throw "SHA256SUMS ne contient pas eapsilon-$Version.zip" }
$expected = ($line -split '\s+')[0]
$actual = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
if ($actual -ne $expected) { throw 'Empreinte du paquet différente : déploiement refusé.' }

$root = Join-Path $env:LOCALAPPDATA 'loriot'
$target = Join-Path (Join-Path $root 'app') $Version
if (Test-Path -LiteralPath $target) { throw "La version $Version est déjà déployée : $target (supprimez ce dossier pour la réinstaller)." }
if (-not $PSCmdlet.ShouldProcess($target, "Extraire Eapsilon $Version")) { return }

$tmp = "$target.partiel"
if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    New-Item -ItemType Directory -Path (Split-Path $tmp) -Force | Out-Null
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
    # Chaque fichier extrait est comparé à l'inventaire du paquet.
    $n = 0
    foreach ($l in Get-Content -LiteralPath (Join-Path $tmp 'FICHIERS.sha256') -Encoding UTF8) {
        if ($l -notmatch '^([0-9a-f]{64})\s+\*?(.+)$') { continue }
        $h = $Matches[1]; $p = Join-Path $tmp $Matches[2]
        if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $h) { throw "Empreinte différente : $p" }
        $n++
    }
    if ($n -lt 10) { throw 'Inventaire du paquet incomplet.' }
    Get-ChildItem -LiteralPath $tmp -Recurse -File | Unblock-File
    Move-Item -LiteralPath $tmp -Destination $target
}
catch { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }; throw }
[System.IO.File]::WriteAllText((Join-Path $root 'current.txt'), $Version)
Write-Output "Eapsilon $Version déployé : $target ($n fichiers vérifiés)."
Write-Output "Étape suivante, PowerPoint fermé : & '$target\scripts\register-addin.ps1' -Version $Version"
