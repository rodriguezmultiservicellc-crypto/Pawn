@echo off
rem Starts the Sol NFC reader helper (see sol-nfc-reader.ps1 in this folder).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sol-nfc-reader.ps1"
pause
