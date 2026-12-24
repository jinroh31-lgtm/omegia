#requires -Version 5.1
# Installation guidée d'Omegia (lancée par « Installer Omegia.cmd ») : utilisateur courant, sans droit administrateur.
param([switch]$NoPrompt)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $here 'installation.log'
function Say([string]$t) { Write-Host $t; Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $t) -Encoding UTF8 }
try {
    $zip = Get-ChildItem -LiteralPath $here -Filter 'omegia-*.zip' | Where-Object { $_.Name -match '^omegia-\d+\.\d+\.\d+\.zip$' } | Sort-Object { [version]($_.BaseName -replace '^omegia-', '') } | Select-Object -Last 1
    if (-not $zip) { throw 'Le paquet omegia-x.y.z.zip est absent de ce dossier.' }
    $version = $zip.BaseName -replace '^omegia-', ''
    Say "Installation d'Omegia $version"
    while (Get-Process -Name POWERPNT -ErrorAction SilentlyContinue) {
        if ($NoPrompt) { throw 'PowerPoint est ouvert.' }
        Read-Host 'PowerPoint est ouvert. Enregistre ton travail, ferme PowerPoint, puis appuie sur Entrée' | Out-Null
    }
    $root = Join-Path $env:LOCALAPPDATA 'loriot'
    Get-Process -Name Omegia, Eapsilon -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*\loriot\app\*" } | Stop-Process
    $target = Join-Path $root "app\$version"
    if (Test-Path -LiteralPath $target) { Say 'Version déjà copiée : elle est remplacée.'; Start-Sleep -Seconds 1; Remove-Item -LiteralPath $target -Recurse -Force }
    & (Join-Path $here 'deploy.ps1') -Version $version -Source $here | ForEach-Object { if ($_ -notlike 'Étape suivante*') { Say $_ } }
    & (Join-Path $target 'scripts\register-addin.ps1') -Version $version | ForEach-Object { Say $_ }
    try {
        $lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Omegia.lnk'; $sh = New-Object -ComObject WScript.Shell; $s = $sh.CreateShortcut($lnk)
        $s.TargetPath = Join-Path $target 'app\Omegia.exe'; $s.WorkingDirectory = Join-Path $target 'app'; $s.IconLocation = $s.TargetPath + ',0'; $s.Description = 'Omegia'; $s.Save()
        $former = Join-Path ([Environment]::GetFolderPath('Programs')) 'Eapsilon.lnk'; if (Test-Path -LiteralPath $former) { Remove-Item -LiteralPath $former -Force } # nom porté jusqu'à la version 0.34.0
        Say 'Raccourci « Omegia » ajouté au menu Démarrer.'
    }
    catch { Say ('Raccourci non créé : ' + $_.Exception.Message) }
    # Ménage : cette version et la précédente restent, les plus anciennes sont supprimées.
    try {
        $old = @(Get-ChildItem -LiteralPath (Join-Path $root 'app') -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' -and [version]$_.Name -lt [version]$version } | Sort-Object { [version]$_.Name } -Descending | Select-Object -Skip 1)
        foreach ($d in $old) { Remove-Item -LiteralPath $d.FullName -Recurse -Force }
        if ($old.Count) { Say "$($old.Count) ancienne(s) version(s) supprimée(s)." }
    }
    catch { Say ('Ménage incomplet : ' + $_.Exception.Message) }
    Say 'Terminé.'
    exit 0
}
catch { Say ('ÉCHEC : ' + $_.Exception.Message); exit 1 }
