# Sol NFC reader helper - start it with Windows, or stop doing that.
#
# Install (default): copies sol-nfc-reader.ps1 from this folder to
#   %LOCALAPPDATA%\SolNfcReader\  (so it keeps working after this folder is
#   deleted), puts a shortcut "Sol NFC reader" in YOUR Windows Startup folder
#   (it starts at sign-in with no window, only an icon next to the clock), and starts it now.
# -Remove: takes the shortcut out of the Startup folder (the copy stays; the
#   helper already open keeps running until its window is closed).
#
# Nothing needs administrator rights. Nothing is sent anywhere.

param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$startup = [Environment]::GetFolderPath('Startup')
$link = Join-Path $startup 'Sol NFC reader.lnk'

if ($Remove) {
  if (Test-Path $link) { Remove-Item $link -Force }
  Write-Host 'Done: the Sol NFC reader no longer starts with Windows.' -ForegroundColor Green
  Write-Host 'Listo: el lector NFC de Sol ya no se abre al iniciar Windows.' -ForegroundColor Green
  exit 0
}

$src = Join-Path $PSScriptRoot 'sol-nfc-reader.ps1'
if (-not (Test-Path $src)) { throw "sol-nfc-reader.ps1 is not next to this file ($PSScriptRoot)." }
$dir = Join-Path $env:LOCALAPPDATA 'SolNfcReader'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$dest = Join-Path $dir 'sol-nfc-reader.ps1'
Copy-Item $src $dest -Force

# A tiny launcher that starts PowerShell with NO window at all (a shortcut to
# powershell.exe itself would flash a console at every start).
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$vbs = Join-Path $dir 'start-hidden.vbs'
$cmdLine = '"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $dest + '"'
Set-Content -Path $vbs -Encoding ASCII -Value ('CreateObject("WScript.Shell").Run "' + $cmdLine.Replace('"', '""') + '", 0, False')
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($link)
$sc.TargetPath = $wscript
$sc.Arguments = '"' + $vbs + '"'
$sc.WorkingDirectory = $dir
$sc.Description = 'Sol Jewelry Suite - NFC tag reader helper'
$sc.Save()

Write-Host 'Done: the Sol NFC reader now starts by itself when you sign in to Windows. It has no window: its icon is next to the clock.' -ForegroundColor Green
Write-Host 'Listo: el lector NFC de Sol ahora se abre solo al iniciar Windows. No tiene ventana: su icono esta junto al reloj.' -ForegroundColor Green

# Start it now too (if it is already open, the new copy closes by itself).
Start-Process -FilePath $wscript -ArgumentList ('"' + $vbs + '"') -WorkingDirectory $dir
