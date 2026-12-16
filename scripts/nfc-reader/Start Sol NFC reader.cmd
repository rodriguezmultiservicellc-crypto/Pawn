@echo off
rem Starts the Sol NFC reader helper with no window: its icon appears next to the clock.
start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0sol-nfc-reader.ps1" -Manual
