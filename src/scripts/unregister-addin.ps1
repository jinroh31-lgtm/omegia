#requires -Version 5.1
<#
  Désinscription du complément Eapsilon : supprime exactement les clés écrites par register-addin.ps1 (HKCU, deux vues).
  -RestoreFrom <dossier> réimporte une sauvegarde .reg. Les données et les projets ne sont pas touchés. -WhatIf disponible.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param([string]$RestoreFrom)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$clsid = '{72250E64-6FE8-42E2-B7AE-C465BD8CE57B}'
$progId = 'Loriot.AddIn.Connect'
if (Get-Process -Name POWERPNT -ErrorAction SilentlyContinue) { throw 'Fermez PowerPoint, puis relancez cette commande.' }
foreach ($view in @([Microsoft.Win32.RegistryView]::Registry64, [Microsoft.Win32.RegistryView]::Registry32)) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser, $view)
    try {
        foreach ($p in @("Software\Classes\$progId", "Software\Classes\CLSID\$clsid", "Software\Microsoft\Office\PowerPoint\Addins\$progId")) {
            if ($PSCmdlet.ShouldProcess("HKCU\$p ($view)", 'Supprimer')) { $base.DeleteSubKeyTree($p, $false) }
        }
    } finally { $base.Close() }
}
if ($RestoreFrom) {
    foreach ($f in Get-ChildItem -LiteralPath $RestoreFrom -Filter '*.reg') {
        $v = if ($f.Name -like '*vue32*') { '32' } else { '64' }
        if ($PSCmdlet.ShouldProcess($f.FullName, 'Réimporter')) { & reg.exe import $f.FullName "/reg:$v"; if ($LASTEXITCODE -ne 0) { throw "Réimport impossible : $($f.Name)" } }
    }
}
Write-Output 'Complément Eapsilon désinscrit.'
