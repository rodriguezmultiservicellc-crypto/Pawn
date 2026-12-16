<#
  Sol Jewelry Suite — let Chrome reach DYMO Connect / Zebra Browser Print
  (Eddy, 2026-12-16).

  Since Chrome 142 a website must be allowed to reach programs on this
  computer ("Local network access"). After Sol moved to
  app.soljewelrysuite.com Chrome blocked it, and the label printer looked
  "not installed". This script:

    1. Allows Sol's addresses through Chrome POLICY (HKLM), so nobody can
       click it away and it survives updates. It writes the three policy
       names Chrome has used (LocalNetworkAccessAllowedForUrls, then
       LocalNetworkAllowedForUrls + LoopbackNetworkAllowedForUrls); Chrome
       ignores a name it does not know. Entries already there are kept.
    2. Starts the DYMO Connect service if it is stopped.
    3. Checks that DYMO answers on https://127.0.0.1:41951-41960.

  Run it as administrator (it asks). Then CLOSE EVERY Chrome window and open
  Chrome again, and check chrome://policy shows the three policies.

  Undo: delete the values this script added under
  HKLM\SOFTWARE\Policies\Google\Chrome\<policy name> (it prints them).
#>

param([switch]$NoElevate, [switch]$Pause)

$ErrorActionPreference = 'Stop'

$Origins = @(
  'https://app.soljewelrysuite.com',
  'https://pawn-three.vercel.app'
)
$Policies = @(
  'LocalNetworkAccessAllowedForUrls',
  'LocalNetworkAllowedForUrls',
  'LoopbackNetworkAllowedForUrls'
)
$ChromeKey = 'HKLM:\SOFTWARE\Policies\Google\Chrome'

# --- administrator ---------------------------------------------------------
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  if ($NoElevate) { throw 'Run this script as administrator.' }
  Write-Host 'Asking Windows for administrator rights...'
  Start-Process powershell.exe -Verb RunAs -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$PSCommandPath`"", '-NoElevate')
  exit 0
}

# --- 1. Chrome policy ------------------------------------------------------
Write-Host ''
Write-Host '1. Chrome policy' -ForegroundColor Cyan
foreach ($policy in $Policies) {
  $key = Join-Path $ChromeKey $policy
  if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
  $props = Get-ItemProperty -Path $key
  $existing = @{}
  $maxIndex = 0
  foreach ($p in $props.PSObject.Properties) {
    if ($p.Name -match '^\d+$') {
      $existing[[string]$p.Value] = $p.Name
      if ([int]$p.Name -gt $maxIndex) { $maxIndex = [int]$p.Name }
    }
  }
  foreach ($origin in $Origins) {
    if ($existing.ContainsKey($origin)) {
      Write-Host "   $policy : $origin already allowed (value $($existing[$origin]))"
    } else {
      $maxIndex++
      New-ItemProperty -Path $key -Name ([string]$maxIndex) -Value $origin -PropertyType String -Force | Out-Null
      Write-Host "   $policy : ADDED $origin (value $maxIndex)" -ForegroundColor Green
    }
  }
}

# --- 2. DYMO service -------------------------------------------------------
Write-Host ''
Write-Host '2. DYMO Connect service' -ForegroundColor Cyan
$services = @(Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*DYMO*' -or $_.DisplayName -like '*DYMO*' })
if ($services.Count -eq 0) {
  Write-Host '   No DYMO service found. DYMO Connect may run as a tray program instead:'
  Write-Host '   make sure "DYMO Connect" (or "DYMO Connect Web Service") is open in the tray.'
} else {
  foreach ($s in $services) {
    if ($s.Status -ne 'Running') {
      Write-Host "   Starting $($s.DisplayName)..."
      try { Start-Service -Name $s.Name; Write-Host "   $($s.DisplayName): started" -ForegroundColor Green }
      catch { Write-Host "   $($s.DisplayName): could not start ($($_.Exception.Message))" -ForegroundColor Yellow }
    } else {
      Write-Host "   $($s.DisplayName): running"
    }
  }
}

# --- 3. Does DYMO answer? ---------------------------------------------------
Write-Host ''
Write-Host '3. DYMO answers on this computer?' -ForegroundColor Cyan
# DYMO's local service uses its own certificate: accept it for this check only.
[System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
$found = $null
foreach ($port in 41951..41960) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri "https://127.0.0.1:$port/DYMO/DLS/Printing/StatusConnected"
    if ($r.StatusCode -eq 200) { $found = $port; break }
  } catch { }
}
if ($found) {
  Write-Host "   DYMO answers on port $found." -ForegroundColor Green
  try {
    $printers = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "https://127.0.0.1:$found/DYMO/DLS/Printing/GetPrinters"
    if ($printers.Content -match '<Name>([^<]+)</Name>') {
      Write-Host "   Printer(s) DYMO sees: $(([regex]::Matches($printers.Content, '<Name>([^<]+)</Name>') | ForEach-Object { $_.Groups[1].Value }) -join ', ')"
    } else {
      Write-Host '   DYMO sees no printer: check the USB cable and that the printer is on.' -ForegroundColor Yellow
    }
  } catch { }
} else {
  Write-Host '   DYMO does not answer on ports 41951-41960.' -ForegroundColor Yellow
  Write-Host '   Open DYMO Connect (or reinstall it from dymo.com) and run this script again.'
}

# --- done ------------------------------------------------------------------
Write-Host ''
Write-Host 'NEXT:' -ForegroundColor Cyan
Write-Host '  - Close EVERY Chrome window (check the tray too), then open Chrome again.'
Write-Host '  - Open chrome://policy and press "Reload policies": the policies above show with status OK'
Write-Host '    (one may say "Unknown policy" on this Chrome version - that is fine).'
Write-Host '  - In Sol: Settings > Tags & labels > pick the DYMO printer again and print a test label.'

if ($Pause) { [void](Read-Host 'Press Enter to close / Pulse Enter para cerrar') }
