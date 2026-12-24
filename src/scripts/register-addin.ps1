#requires -Version 5.1
<#
  Inscription du complément Eapsilon pour l'utilisateur courant (architecture §8.2, action M4) : HKCU seulement, deux vues
  du registre pour la classe COM. Sauvegarde préalable des clés de même nom. -WhatIf montre sans rien écrire.
  Annulation : unregister-addin.ps1.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param([Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$clsid = '{72250E64-6FE8-42E2-B7AE-C465BD8CE57B}'
$progId = 'Loriot.AddIn.Connect'
$root = Join-Path $env:LOCALAPPDATA 'loriot'
$dll = Join-Path $root "app\$Version\addin\Loriot.AddIn.dll"
if (-not (Test-Path -LiteralPath $dll)) { throw "Complément absent : $dll (lancer d'abord deploy.ps1)" }
if (Get-Process -Name POWERPNT -ErrorAction SilentlyContinue) { throw 'Fermez PowerPoint, puis relancez cette commande.' }
$name = [System.Reflection.AssemblyName]::GetAssemblyName($dll)
$asm = $name.FullName
$codeBase = ([System.Uri]$dll).AbsoluteUri
$ver = $name.Version.ToString()
$addin = "Software\Microsoft\Office\PowerPoint\Addins\$progId"

# Sauvegarde des clés existantes (une par vue)
$bak = Join-Path $root ('sauvegarde-registre\' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$keys = @(@("Software\Classes\$progId", '64'), @("Software\Classes\$progId", '32'), @("Software\Classes\CLSID\$clsid", '64'), @("Software\Classes\CLSID\$clsid", '32'), @($addin, '64'))
$i = 0
foreach ($k in $keys) {
    $i++
    & cmd.exe /d /c "reg query ""HKCU\$($k[0])"" /reg:$($k[1]) >nul 2>nul"
    if ($LASTEXITCODE -eq 0 -and $PSCmdlet.ShouldProcess("HKCU\$($k[0]) (vue $($k[1]))", 'Sauvegarder')) {
        New-Item -ItemType Directory -Path $bak -Force | Out-Null
        & reg.exe export "HKCU\$($k[0])" (Join-Path $bak "$i-vue$($k[1]).reg") /y "/reg:$($k[1])" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Sauvegarde impossible : HKCU\$($k[0])" }
    }
}

function Set-Key($base, [string]$path, [hashtable]$values) {
    $k = $base.CreateSubKey($path)
    try { foreach ($v in $values.GetEnumerator()) { $k.SetValue($v.Key, $v.Value) } } finally { $k.Close() }
}
foreach ($view in @([Microsoft.Win32.RegistryView]::Registry64, [Microsoft.Win32.RegistryView]::Registry32)) {
    if (-not $PSCmdlet.ShouldProcess("HKCU\Software\Classes ($view)", "Inscrire $progId")) { continue }
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::CurrentUser, $view)
    try {
        $c = "Software\Classes\CLSID\$clsid"
        $srv = @{ 'Class' = $progId; 'Assembly' = $asm; 'RuntimeVersion' = 'v4.0.30319'; 'CodeBase' = $codeBase }
        Set-Key $base "Software\Classes\$progId" @{ '' = $progId }
        Set-Key $base "Software\Classes\$progId\CLSID" @{ '' = $clsid }
        Set-Key $base $c @{ '' = $progId }
        Set-Key $base "$c\ProgId" @{ '' = $progId }
        Set-Key $base "$c\InprocServer32" ($srv + @{ '' = 'mscoree.dll'; 'ThreadingModel' = 'Both' })
        Set-Key $base "$c\InprocServer32\$ver" $srv
        Set-Key $base "$c\Implemented Categories\{62C8FE65-4EBB-45E7-B440-6E39B2CDBF29}" @{}
    } finally { $base.Close() }
}
if ($PSCmdlet.ShouldProcess("HKCU\$addin", 'Déclarer le complément à PowerPoint')) {
    $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($addin)
    try {
        $k.SetValue('FriendlyName', 'Eapsilon')
        $k.SetValue('Description', 'Complément Eapsilon pour PowerPoint')
        $k.SetValue('LoadBehavior', 3, [Microsoft.Win32.RegistryValueKind]::DWord)
    } finally { $k.Close() }
    Write-Output "Complément Eapsilon $Version inscrit pour l'utilisateur courant. Ouvrez PowerPoint : l'onglet « Eapsilon » doit apparaître."
}
