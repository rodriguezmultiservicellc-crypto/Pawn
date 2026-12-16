@echo off
rem Makes the Sol NFC reader open by itself (minimized) every time Windows starts, and starts it now.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sol-nfc-startup.ps1"
pause
