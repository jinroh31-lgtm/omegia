# Essai des scripts dans le nuage (pwsh sous Linux, bac à sable) : analyse syntaxique des trois scripts, déploiement réel
# dans un dossier temporaire, refus d'un paquet altéré, refus d'un second déploiement. Le registre n'est pas testable ici.
param([string]$Dist, [string]$Version)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
foreach ($s in 'deploy', 'register-addin', 'unregister-addin') {
    $e = $null; $t = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile("$here/$s.ps1", [ref]$t, [ref]$e)
    if ($e.Count) { throw "$s : $($e[0].Message)" }
}
$box = Join-Path ([IO.Path]::GetTempPath()) ('eaps-deploy-' + [guid]::NewGuid().ToString('N').Substring(0, 6))
New-Item -ItemType Directory $box | Out-Null
$env:LOCALAPPDATA = $box
function global:Unblock-File { process { } }
& "$here/deploy.ps1" -Version $Version -Source $Dist -WhatIf | Out-Null
if (Test-Path "$box/loriot") { throw '-WhatIf a écrit' }
& "$here/deploy.ps1" -Version $Version -Source $Dist
if (-not (Test-Path "$box/loriot/app/$Version/app/Eapsilon.exe") -or (Get-Content -Raw "$box/loriot/current.txt") -ne $Version) { throw 'déploiement incomplet' }
$again = $false; try { & "$here/deploy.ps1" -Version $Version -Source $Dist } catch { $again = $true }
if (-not $again) { throw 'second déploiement accepté' }
Remove-Item -Recurse -Force "$box/loriot"
$bad = Join-Path $box 'altere'; New-Item -ItemType Directory $bad | Out-Null
Copy-Item "$Dist/SHA256SUMS" $bad; Set-Content "$bad/eapsilon-$Version.zip" 'x'
$ref = $false; try { & "$here/deploy.ps1" -Version $Version -Source $bad } catch { $ref = $_.Exception.Message -match 'Empreinte' }
if (-not $ref -or (Test-Path "$box/loriot")) { throw 'paquet altéré accepté' }
Remove-Item -Recurse -Force $box
Write-Output 'scripts : OK'
