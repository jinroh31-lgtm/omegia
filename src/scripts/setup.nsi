; Installateur d'Omegia : un seul fichier, utilisateur courant, sans droit administrateur.
; makensis -DVERSION=x.y.z -DDIST=<dossier dist> -DICO=<icone> -DLICENCE=<fichier> -DOUT=<fichier.exe> setup.nsi
Unicode true
!include MUI2.nsh
!include x64.nsh
!include LogicLib.nsh
Name "Omegia"
OutFile "${OUT}"
RequestExecutionLevel user
ManifestDPIAware true
SetCompress off
InstallDir "$LOCALAPPDATA\loriot\desinstallation"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductName" "Omegia"
VIAddVersionKey /LANG=0 "FileDescription" "Installation d'Omegia"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "LegalCopyright" "Licence MIT"
!define MUI_ICON "${ICO}"
!define MUI_UNICON "${ICO}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "$(RunIt)"
!define MUI_FINISHPAGE_RUN_FUNCTION Launch
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${LICENCE}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "English"
LangString RunIt ${LANG_FRENCH} "Ouvrir Omegia"
LangString RunIt ${LANG_ENGLISH} "Open Omegia"
LangString Need64 ${LANG_FRENCH} "Omegia demande Windows 10 ou 11 en 64 bits."
LangString Need64 ${LANG_ENGLISH} "Omegia needs 64-bit Windows 10 or 11."
LangString ClosePpt ${LANG_FRENCH} "PowerPoint est ouvert. Enregistrez votre travail, fermez PowerPoint, puis cliquez sur Réessayer."
LangString ClosePpt ${LANG_ENGLISH} "PowerPoint is open. Save your work, close PowerPoint, then click Retry."
LangString Failed ${LANG_FRENCH} "L'installation a échoué. Le détail est dans la liste et dans :"
LangString Failed ${LANG_ENGLISH} "The installation failed. Details are in the list and in:"
LangString UnFailed ${LANG_FRENCH} "La désinstallation a échoué. Fermez PowerPoint et Omegia, puis recommencez."
LangString UnFailed ${LANG_ENGLISH} "The removal failed. Close PowerPoint and Omegia, then try again."
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Omegia"
; PowerShell 64 bits : un installateur 32 bits verrait sinon l'autre moitié du registre
!define PS '"$WINDIR\sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass'
!macro WaitPowerPoint
  ${Do}
    nsExec::Exec `${PS} -Command "exit [int][bool](Get-Process -Name POWERPNT -ErrorAction SilentlyContinue)"`
    Pop $0
    ${If} $0 != "1"
      ${ExitDo}
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(ClosePpt)" /SD IDCANCEL IDRETRY +2
    Abort
  ${Loop}
!macroend
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "$(Need64)" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd
Function Launch
  Exec '"$WINDIR\explorer.exe" "$SMPROGRAMS\Omegia.lnk"'
FunctionEnd
Section
  !insertmacro WaitPowerPoint
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\p"
  File "${DIST}/omegia-${VERSION}.zip"
  File "${DIST}/SHA256SUMS"
  File "${DIST}/deploy.ps1"
  File "${DIST}/installer.ps1"
  File "${DIST}/unregister-addin.ps1"
  nsExec::ExecToLog /OEM `${PS} -File "$PLUGINSDIR\p\installer.ps1" -NoPrompt`
  Pop $0
  CreateDirectory "$LOCALAPPDATA\loriot"
  CopyFiles /SILENT "$PLUGINSDIR\p\installation.log" "$LOCALAPPDATA\loriot\installation.log"
  ${If} $0 != "0"
    MessageBox MB_OK|MB_ICONSTOP "$(Failed)$\r$\n$LOCALAPPDATA\loriot\installation.log" /SD IDOK
    SetErrorLevel 1
    SetOutPath "$TEMP"
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  File "${DIST}/desinstaller.ps1"
  File "${DIST}/unregister-addin.ps1"
  ; nom porté jusqu'à la version 0.34.0
  Delete "$INSTDIR\Desinstaller Eapsilon.exe"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Eapsilon"
  WriteUninstaller "$INSTDIR\Desinstaller Omegia.exe"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Omegia"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Omegia"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$LOCALAPPDATA\loriot\app\${VERSION}\app\Omegia.exe"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Desinstaller Omegia.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Desinstaller Omegia.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${SIZEKB}
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  SetOutPath "$TEMP"
SectionEnd
Section Uninstall
  !insertmacro WaitPowerPoint
  nsExec::ExecToLog /OEM `${PS} -File "$INSTDIR\desinstaller.ps1" -NoPrompt`
  Pop $0
  ${If} $0 != "0"
    MessageBox MB_OK|MB_ICONSTOP "$(UnFailed)" /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  DeleteRegKey HKCU "${UNKEY}"
  Delete "$INSTDIR\desinstaller.ps1"
  Delete "$INSTDIR\unregister-addin.ps1"
  Delete "$INSTDIR\Desinstaller Omegia.exe"
  SetOutPath "$TEMP"
  RMDir "$INSTDIR"
SectionEnd
