# Builds public/downloads/sol-computer-setup.zip from the real scripts (run from
# the project root: powershell -File scripts/computer-setup/build-zip.ps1).
# Rebuild it whenever any file listed here changes.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$files = @(
  'scripts\computer-setup\Set up this computer.cmd',
  'scripts\computer-setup\setup.ps1',
  'scripts\nfc-reader\sol-nfc-reader.ps1',
  'scripts\nfc-reader\sol-nfc-startup.ps1',
  'scripts\nfc-reader\Start Sol NFC reader.cmd',
  'scripts\nfc-reader\Stop starting with Windows.cmd',
  'scripts\dymo-fix\sol-dymo-fix.ps1'
)
$stage = Join-Path ([IO.Path]::GetTempPath()) ('sol-setup-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
try {
  foreach ($f in $files) { Copy-Item (Join-Path $root $f) $stage }
  $out = Join-Path $root 'public\downloads\sol-computer-setup.zip'
  Compress-Archive -Force -Path (Join-Path $stage '*') -DestinationPath $out
  # The same DYMO fix is also served on its own (scripts/dymo-fix/CLAUDE-DESKTOP-DYMO-FIX.md).
  Copy-Item (Join-Path $root 'scripts\dymo-fix\sol-dymo-fix.ps1') (Join-Path $root 'public\downloads\sol-dymo-fix.ps1') -Force
  Write-Host "Built $out"
} finally {
  Remove-Item -Recurse -Force $stage
}
