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
       The same policies go to Edge (HKLM\SOFTWARE\Policies\Microsoft\Edge).
    2. Starts the DYMO Connect service if it is stopped.
    3. Checks that DYMO answers on https://127.0.0.1:41951-41960. If not,
       starts DYMO's web service (DYMO.WebApi.Win.Host.exe - a program
       started at sign-in by the HKLM Run value "DYMOWebApi", not a Windows
       service) and puts that Run value back if it is missing. Checks DYMO's
       certificate is trusted and that a LabelWriter is plugged in, and saves
       what it found as "Sol DYMO check.txt" on the Desktop.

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
# Chrome AND Edge (Eddy, 2026-12-18: still "not running" after the fix; a
# counter computer may use Edge, which reads its own policy key).
$BrowserKeys = @(
  'HKLM:\SOFTWARE\Policies\Google\Chrome',
  'HKLM:\SOFTWARE\Policies\Microsoft\Edge'
)
$Report = New-Object System.Collections.Generic.List[string]
function Note($text) { $Report.Add($text); Write-Host $text }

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

# --- 1. Browser policy -----------------------------------------------------
Write-Host ''
Write-Host '1. Chrome / Edge policy' -ForegroundColor Cyan
$Report.Add("Sol DYMO check - $env:COMPUTERNAME - $(Get-Date -Format 'yyyy-MM-dd HH:mm')")
foreach ($browserKey in $BrowserKeys) {
foreach ($policy in $Policies) {
  $key = Join-Path $browserKey $policy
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
}
Note '   Browser policy: set for Chrome and Edge.'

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
# A compiled callback: a PowerShell script block here fails on .NET's network
# threads ("There is no Runspace available"), so every check looked like
# "DYMO does not answer" even with DYMO running (found 2026-12-18).
Add-Type -TypeDefinition @'
using System.Net;
public static class SolDymoTrust {
  public static void On() { ServicePointManager.ServerCertificateValidationCallback = delegate { return true; }; }
}
'@
[SolDymoTrust]::On()
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
function Find-DymoPort {
  foreach ($port in 41951..41960) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 -Uri "https://127.0.0.1:$port/DYMO/DLS/Printing/StatusConnected"
      if ($r.StatusCode -eq 200) { return $port }
    } catch { }
  }
  return $null
}

# Where DYMO Connect is installed (its web service is a PROGRAM started at
# sign-in by the Run value "DYMOWebApi", not a Windows service).
$installDir = $null
$uninst = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
          'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
foreach ($app in @(Get-ItemProperty $uninst -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'DYMO Connect*' })) {
  $dir = ([string]$app.InstallLocation).Trim('"', ' ', '\')
  if ($dir -and (Test-Path (Join-Path $dir 'DYMO.WebApi.Win.Host.exe'))) { $installDir = $dir; break }
}
# 32-bit or 64-bit DYMO Connect: the browser reaches either the same way.
foreach ($dir in @("${env:ProgramFiles(x86)}\DYMO\DYMO Connect", "$env:ProgramFiles\DYMO\DYMO Connect")) {
  if (-not $installDir -and $dir -and (Test-Path (Join-Path $dir 'DYMO.WebApi.Win.Host.exe'))) { $installDir = $dir }
}
$webHost = if ($installDir) { Join-Path $installDir 'DYMO.WebApi.Win.Host.exe' } else { $null }
if ($webHost) { Note "   DYMO Connect installed: $installDir" } else { Note '   DYMO Connect is NOT installed on this computer (install "DYMO Connect for Desktop" from dymo.com).' }

$found = Find-DymoPort
$hostRunning = @(Get-Process -Name 'DYMO.WebApi.Win.Host' -ErrorAction SilentlyContinue).Count -gt 0
if (-not $found -and $webHost -and $hostRunning) {
  Note '   DYMO web service is running but does not answer: restart the computer.'
} elseif (-not $found -and $webHost) {
  Note '   DYMO web service was not running: starting it...'
  try {
    # Started as the signed-in user would (not elevated), through Explorer.
    Start-Process -FilePath 'explorer.exe' -ArgumentList "`"$webHost`""
  } catch { Start-Process -FilePath $webHost -ArgumentList '/auto' }
  for ($i = 0; $i -lt 10 -and -not $found; $i++) { Start-Sleep -Seconds 2; $found = Find-DymoPort }
}
if ($webHost) {
  # It must start with Windows, or tags fail again after the next restart.
  $runKey = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run'
  $runVal = (Get-ItemProperty $runKey -ErrorAction SilentlyContinue).DYMOWebApi
  if (-not $runVal) {
    New-ItemProperty -Path $runKey -Name 'DYMOWebApi' -Value "`"$webHost`" /auto" -PropertyType String -Force | Out-Null
    Note '   DYMO web service set to start with Windows (it was not).'
  } else { Note '   DYMO web service starts with Windows.' }
}

if ($found) {
  Note "   OK: DYMO answers on port $found."
} elseif ($webHost) {
  Note '   PROBLEM: DYMO still does not answer on ports 41951-41960. Restart the computer; if it still fails, reinstall DYMO Connect.'
}

# DYMO's address uses its own certificate; the browser refuses it (and the
# tag looks "not running") unless DYMO's root is trusted on this computer.
$root = @(Get-ChildItem Cert:\LocalMachine\Root, Cert:\CurrentUser\Root -ErrorAction SilentlyContinue |
  Where-Object { $_.Subject -like '*DYMO Root CA*' })
if ($root.Count -gt 0) { Note '   OK: DYMO certificate is trusted.' }
elseif ($webHost) { Note '   PROBLEM: DYMO certificate is NOT trusted on this computer - reinstall DYMO Connect (as administrator).' }

if ($found) {
  try {
    $printers = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "https://127.0.0.1:$found/DYMO/DLS/Printing/GetPrinters"
    $names = @([regex]::Matches($printers.Content, '<Name>([^<]+)</Name>') | ForEach-Object { $_.Groups[1].Value })
    if ($names.Count -gt 0) {
      Note "   OK: printer(s) DYMO sees: $($names -join ', ')"
    } else {
      $usb = @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like '*VID_0922*' })
      if ($usb.Count -gt 0) {
        Note '   PROBLEM: a DYMO is plugged in but DYMO Connect does not see it - open DYMO Connect once, or reinstall it.'
      } else {
        Note '   PROBLEM: no DYMO LabelWriter is plugged into THIS computer. Sol prints to the DYMO on the computer you print from.'
      }
    }
  } catch { Note '   Could not ask DYMO for its printers.' }
}

$desktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
$reportPath = Join-Path $desktop 'Sol DYMO check.txt'
try {
  $Report | Set-Content -Path $reportPath -Encoding UTF8
  Write-Host ''
  Write-Host "   This check was saved on the Desktop: $reportPath" -ForegroundColor Cyan
} catch { }

# --- done ------------------------------------------------------------------
Write-Host ''
Write-Host 'NEXT:' -ForegroundColor Cyan
Write-Host '  - Close EVERY Chrome / Edge window (check the tray too), then open it again.'
Write-Host '  - Open chrome://policy and press "Reload policies": the policies above show with status OK'
Write-Host '    (one may say "Unknown policy" on this Chrome version - that is fine).'
Write-Host '  - In Sol: Settings > Tags & labels > pick the DYMO printer again and print a test label.'

if ($Pause) { [void](Read-Host 'Press Enter to close / Pulse Enter para cerrar') }
