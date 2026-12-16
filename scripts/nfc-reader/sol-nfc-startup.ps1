# Sol NFC reader helper - start it with Windows, or stop doing that.
#
# Install (default): copies sol-nfc-reader.ps1 from this folder to
#   %LOCALAPPDATA%\SolNfcReader\  (so it keeps working after this folder is
#   deleted), puts a shortcut "Sol NFC reader" in YOUR Windows Startup folder
#   (it opens minimized at sign-in), and starts it now.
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

$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$argLine = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$dest`""
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($link)
$sc.TargetPath = $ps
$sc.Arguments = $argLine
$sc.WorkingDirectory = $dir
$sc.WindowStyle = 7   # minimized
$sc.Description = 'Sol Jewelry Suite - NFC tag reader helper'
$sc.Save()

Write-Host 'Done: the Sol NFC reader now starts by itself when you sign in to Windows (minimized).' -ForegroundColor Green
Write-Host 'Listo: el lector NFC de Sol ahora se abre solo al iniciar Windows (minimizado).' -ForegroundColor Green

# Start it now too (if it is already open, the new copy closes by itself).
Start-Process -FilePath $ps -ArgumentList $argLine -WorkingDirectory $dir -WindowStyle Minimized
