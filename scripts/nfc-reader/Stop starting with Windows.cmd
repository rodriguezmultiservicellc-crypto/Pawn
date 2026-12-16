@echo off
rem Stops the Sol NFC reader from opening by itself when Windows starts.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sol-nfc-startup.ps1" -Remove
pause
