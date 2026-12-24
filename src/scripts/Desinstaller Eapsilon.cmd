@echo off
chcp 65001 >nul
title Eapsilon
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstaller.ps1"
echo.
pause
