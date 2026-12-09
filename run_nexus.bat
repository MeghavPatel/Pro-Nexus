@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
if exist "%~dp0NEXUS.exe" (
    start "" "%~dp0NEXUS.exe"
) else (
    start "" wscript.exe "%~dp0NEXUS.vbs"
)
exit /b 0
