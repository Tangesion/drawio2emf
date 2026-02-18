@echo off
set SCRIPT_DIR=%~dp0
powershell -ExecutionPolicy Bypass -File "%SCRIPT_DIR%scripts\start_drawio_with_bridge.ps1" -ConfigPath "%SCRIPT_DIR%config\user-config.json"
