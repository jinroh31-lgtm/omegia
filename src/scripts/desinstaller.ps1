#requires -Version 5.1
# Désinstallation d'Omegia : retire le complément et les programmes. Les présentations, projets et modules publiés restent en place.
param([switch]$NoPrompt)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
try {
    while (Get-Process -Name POWERPNT -ErrorAction SilentlyContinue) {
        if ($NoPrompt) { throw 'PowerPoint est ouvert.' }
        Read-Host 'PowerPoint est ouvert. Enregistre ton travail, ferme PowerPoint, puis appuie sur Entrée' | Out-Null
    }
    $app = Join-Path $env:LOCALAPPDATA 'loriot\app'
    Get-Process -Name Omegia, Eapsilon -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*\loriot\app\*" } | Stop-Process
    & (Join-Path $here 'unregister-addin.ps1')
    $lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Omegia.lnk'; if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force }
    Start-Sleep -Seconds 1
    if (Test-Path -LiteralPath $app) { Remove-Item -LiteralPath $app -Recurse -Force }
    Write-Host 'Omegia est désinstallé.'
    exit 0
}
catch { Write-Host ('ÉCHEC : ' + $_.Exception.Message); exit 1 }
