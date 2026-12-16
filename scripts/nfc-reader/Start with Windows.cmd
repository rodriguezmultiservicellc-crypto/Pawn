@echo off
rem Makes the Sol NFC reader start by itself (no window, an icon next to the clock) every time Windows starts, and starts it now.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sol-nfc-startup.ps1"
pause
