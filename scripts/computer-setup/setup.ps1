# Sol Jewelry Suite - set up this computer (Windows). Run once per shop computer
# through "Set up this computer.cmd" (same folder). Safe to run again.
#
# 1. The NFC reader helper (ACR122U): installed for YOU and started with
#    Windows (sol-nfc-startup.ps1) - no window, an icon next to the clock.
# 2. DYMO Connect: checked; when it is missing, DYMO's site opens so it can be
#    installed (Sol cannot install DYMO's own program).
# 3. Chrome may reach DYMO Connect / Zebra Browser Print on this computer
#    (sol-dymo-fix.ps1, as administrator: Windows asks once).
#
# Nothing is sent anywhere. Nothing is deleted.

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot

function Step($n, $text) { Write-Host ''; Write-Host ("$n. $text") -ForegroundColor Cyan }

Write-Host 'Sol Jewelry Suite - setting up this computer / configurando esta computadora' -ForegroundColor Yellow

# ── 1. NFC reader helper ────────────────────────────────────────────────
Step 1 'NFC reader helper / Lector NFC'
try {
  & (Join-Path $here 'sol-nfc-startup.ps1')
} catch {
  Write-Host ('   Could not install it: ' + $_.Exception.Message) -ForegroundColor Yellow
}

# ── 2. DYMO Connect installed? ──────────────────────────────────────────
Step 2 'DYMO Connect'
$keys = @(
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$dymo = @(Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'DYMO Connect*' -or $_.DisplayName -like 'DYMO Label*' })
if ($dymo.Count -gt 0) {
  Write-Host ('   Installed / Instalado: ' + (($dymo | ForEach-Object { $_.DisplayName }) -join ', ')) -ForegroundColor Green
  $dymoMissing = $false
} else {
  Write-Host '   DYMO Connect is not installed. Opening dymo.com: download "DYMO Connect for Desktop" (Windows), install it, then run this setup again.' -ForegroundColor Yellow
  Write-Host '   DYMO Connect no esta instalado. Se abre dymo.com: descargue "DYMO Connect for Desktop" (Windows), instalelo y vuelva a correr esta configuracion.' -ForegroundColor Yellow
  Start-Process 'https://www.dymo.com/'
  $dymoMissing = $true
}

# ── 3. Chrome may reach the label printer apps ──────────────────────────
Step 3 'Chrome -> label printer / impresora de etiquetas (Windows asks for administrator / Windows pide administrador)'
$fix = Join-Path $here 'sol-dymo-fix.ps1'
$fixed = $false
try {
  $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$fix`"", '-NoElevate', '-Pause')
  $fixed = ($p.ExitCode -eq 0)
} catch {
  Write-Host '   Skipped: administrator rights were not given. Run this setup again and press Yes.' -ForegroundColor Yellow
  Write-Host '   Omitido: no se dieron permisos de administrador. Vuelva a correrlo y pulse Si.' -ForegroundColor Yellow
}
if ($fixed) { Write-Host '   Done / Listo.' -ForegroundColor Green }

# ── What is left ────────────────────────────────────────────────────────
Write-Host ''
Write-Host 'NEXT / SIGUIENTE:' -ForegroundColor Cyan
Write-Host '  - Close EVERY Chrome window and open Chrome again. / Cierre TODAS las ventanas de Chrome y abralo otra vez.'
if ($dymoMissing) { Write-Host '  - Install DYMO Connect, then run this setup again. / Instale DYMO Connect y vuelva a correr esto.' }
Write-Host '  - In Sol: Settings > Tags & labels > pick the printer and print a test label. / En Sol: Ajustes > Etiquetas > elija la impresora e imprima una prueba.'
Write-Host '  - Touch a tag to the NFC reader with the cursor in a Sol scan box. / Toque una etiqueta en el lector NFC con el cursor en una casilla de Sol.'
