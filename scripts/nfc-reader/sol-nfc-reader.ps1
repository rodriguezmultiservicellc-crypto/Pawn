# Sol NFC reader helper (Windows) — for the ACS ACR122U and any PC/SC NFC reader.
#
# What it does: every time a tag is placed on the reader, it reads the tag's ID
# (UID) and TYPES it, followed by Enter, into whatever window has the cursor —
# so a Sol scan box (New sale, Link RFID tag, Tag pieces, a count) receives it
# exactly like a barcode scan. A tag left on the reader is typed once; lift it
# and place it again to type it again.
#
# It reads ONLY the tag's ID. It never writes to a tag and never sends anything
# over the network.
#
# Start it with "Start Sol NFC reader.cmd" (same folder), or once with
# "Start with Windows.cmd" so it opens by itself (minimized) every time Windows
# starts. Only one copy runs at a time. Stop it with Ctrl+C or by closing its
# window.

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class SolPcsc {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SCARD_READERSTATE {
    public string szReader;
    public IntPtr pvUserData;
    public uint dwCurrentState;
    public uint dwEventState;
    public uint cbAtr;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 36)] public byte[] rgbAtr;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct SCARD_IO_REQUEST { public uint dwProtocol; public uint cbPciLength; }

  [DllImport("winscard.dll")] public static extern int SCardEstablishContext(uint scope, IntPtr r1, IntPtr r2, out IntPtr ctx);
  [DllImport("winscard.dll")] public static extern int SCardReleaseContext(IntPtr ctx);
  [DllImport("winscard.dll", CharSet = CharSet.Unicode)] public static extern int SCardListReaders(IntPtr ctx, string groups, char[] readers, ref uint len);
  [DllImport("winscard.dll", CharSet = CharSet.Unicode)] public static extern int SCardGetStatusChange(IntPtr ctx, uint timeout, [In, Out] SCARD_READERSTATE[] states, uint count);
  [DllImport("winscard.dll", CharSet = CharSet.Unicode)] public static extern int SCardConnect(IntPtr ctx, string reader, uint share, uint protocols, out IntPtr card, out uint active);
  [DllImport("winscard.dll")] public static extern int SCardDisconnect(IntPtr card, uint disposition);
  [DllImport("winscard.dll")] public static extern int SCardTransmit(IntPtr card, ref SCARD_IO_REQUEST sendPci, byte[] send, int sendLen, IntPtr recvPci, byte[] recv, ref int recvLen);

  public const uint SCOPE_USER = 0;
  public const uint STATE_UNAWARE = 0x0;
  public const uint STATE_CHANGED = 0x2;
  public const uint STATE_PRESENT = 0x20;
  public const uint SHARE_SHARED = 2;
  public const uint PROTOCOL_T0 = 1, PROTOCOL_T1 = 2;
  public const uint LEAVE_CARD = 0;
  public const int TIMEOUT = unchecked((int)0x8010000A);

  public static string[] Readers(IntPtr ctx) {
    uint len = 0;
    if (SCardListReaders(ctx, null, null, ref len) != 0 || len == 0) return new string[0];
    char[] buf = new char[len];
    if (SCardListReaders(ctx, null, buf, ref len) != 0) return new string[0];
    return new string(buf).Split(new[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
  }

  // The tag's ID: PC/SC "Get Data" (FF CA 00 00 00). Returns null on failure.
  public static string ReadUid(IntPtr ctx, string reader) {
    IntPtr card; uint proto;
    if (SCardConnect(ctx, reader, SHARE_SHARED, PROTOCOL_T0 | PROTOCOL_T1, out card, out proto) != 0) return null;
    try {
      var pci = new SCARD_IO_REQUEST { dwProtocol = proto, cbPciLength = 8 };
      byte[] cmd = { 0xFF, 0xCA, 0x00, 0x00, 0x00 };
      byte[] recv = new byte[64]; int recvLen = recv.Length;
      if (SCardTransmit(card, ref pci, cmd, cmd.Length, IntPtr.Zero, recv, ref recvLen) != 0) return null;
      if (recvLen < 3 || recv[recvLen - 2] != 0x90 || recv[recvLen - 1] != 0x00) return null;
      var sb = new StringBuilder();
      for (int i = 0; i < recvLen - 2; i++) sb.Append(recv[i].ToString("X2"));
      return sb.ToString();
    } finally { SCardDisconnect(card, LEAVE_CARD); }
  }
}
'@

function Write-Status($text) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $text) }

# Only ONE copy may run: started with Windows AND by hand, every tag would be
# typed twice.
$created = $false
$script:SolMutex = New-Object System.Threading.Mutex($true, 'Local\SolNfcReaderHelper', [ref]$created)
if (-not $created) {
  Write-Host 'The Sol NFC reader is already running (look for its window in the taskbar).' -ForegroundColor Yellow
  Write-Host 'El lector NFC de Sol ya esta abierto (busque su ventana en la barra de tareas).' -ForegroundColor Yellow
  Start-Sleep -Seconds 5
  exit 0
}

Write-Host ''
Write-Host 'Sol NFC reader - leave this window open while you work in Sol.' -ForegroundColor Yellow
Write-Host 'Lector NFC de Sol - deje esta ventana abierta mientras trabaja en Sol.' -ForegroundColor Yellow
Write-Host 'Click into a Sol scan box, then place a tag on the reader.'
Write-Host ''

# The Windows Smart Card service must run for any card reader.
try {
  $svc = Get-Service SCardSvr
  if ($svc.Status -ne 'Running') { Start-Service SCardSvr -ErrorAction SilentlyContinue }
} catch { }

# Started with Windows, the smart card service may not be up yet (it starts
# when a reader is plugged in): wait for it instead of giving up.
function Open-Context {
  $c = [IntPtr]::Zero
  $told = $false
  while ([SolPcsc]::SCardEstablishContext([SolPcsc]::SCOPE_USER, [IntPtr]::Zero, [IntPtr]::Zero, [ref]$c) -ne 0) {
    if (-not $told) {
      Write-Status 'Waiting for the reader... Plug in the ACR122U. / Esperando el lector... Conecte el ACR122U.'
      $told = $true
    }
    try { Start-Service SCardSvr -ErrorAction SilentlyContinue } catch { }
    Start-Sleep -Seconds 5
  }
  return $c
}
$ctx = Open-Context

try {
  $lastReaders = ''
  $states = @()
  $RepeatGapSeconds = 2
  $lastUid = @{}
  $lastSeen = @{}
  while ($true) {
    $readers = [SolPcsc]::Readers($ctx)
    $key = ($readers -join '|')
    if ($key -ne $lastReaders) {
      $lastReaders = $key
      if ($readers.Count -eq 0) { Write-Status 'No reader found. Plug in the ACR122U. / No se encuentra el lector.' }
      else { Write-Status ('Ready / Listo: ' + ($readers -join ', ')) }
      $states = @(foreach ($r in $readers) {
        $s = New-Object SolPcsc+SCARD_READERSTATE
        $s.szReader = $r; $s.dwCurrentState = [SolPcsc]::STATE_UNAWARE; $s.rgbAtr = New-Object byte[] 36
        $s
      })
    }
    if ($states.Count -eq 0) { Start-Sleep -Seconds 2; continue }

    $arr = [SolPcsc+SCARD_READERSTATE[]]$states
    # Poll every 250 ms so a tag resting on the reader keeps its "last seen"
    # fresh: the reader briefly loses and finds a resting tag, and that must
    # never type it again.
    $rc = [SolPcsc]::SCardGetStatusChange($ctx, 250, $arr, [uint32]$arr.Length)
    if ($rc -eq [SolPcsc]::TIMEOUT) {
      for ($i = 0; $i -lt $arr.Length; $i++) {
        if (($arr[$i].dwCurrentState -band [SolPcsc]::STATE_PRESENT) -ne 0) { $lastSeen[$arr[$i].szReader] = Get-Date }
      }
      $states = $arr; continue
    }
    if ($rc -ne 0) {
      # The reader was unplugged or the smart card service stopped: start over
      # with a fresh connection to the service (it waits until it is back).
      [void][SolPcsc]::SCardReleaseContext($ctx)
      Start-Sleep -Seconds 1
      $ctx = Open-Context
      $lastReaders = '__reset__'
      continue
    }

    for ($i = 0; $i -lt $arr.Length; $i++) {
      $reader = $arr[$i].szReader
      $was = ($arr[$i].dwCurrentState -band [SolPcsc]::STATE_PRESENT) -ne 0
      $now = ($arr[$i].dwEventState -band [SolPcsc]::STATE_PRESENT) -ne 0
      if ($now -and -not $was) {
        $uid = [SolPcsc]::ReadUid($ctx, $reader)
        # The same tag is typed again only after it was OFF the reader for
        # $RepeatGapSeconds (lift it and place it again).
        $recent = $lastSeen.ContainsKey($reader) -and ((Get-Date) - $lastSeen[$reader]).TotalSeconds -lt $RepeatGapSeconds
        $same = $lastUid.ContainsKey($reader) -and $lastUid[$reader] -eq $uid
        if ($uid) { $lastSeen[$reader] = Get-Date }
        if ($uid -and $same -and $recent) {
          # still the same tag resting on the reader: nothing to type
        } elseif ($uid) {
          $lastUid[$reader] = $uid
          [System.Windows.Forms.SendKeys]::SendWait($uid + '{ENTER}')
          Write-Status ('Tag / Etiqueta: ' + $uid)
        } else {
          Write-Status 'Could not read that tag. Lift it and try again. / No se pudo leer.'
        }
      }
      if ($now -and $was) { $lastSeen[$reader] = Get-Date }
      $arr[$i].dwCurrentState = $arr[$i].dwEventState -band (-bnot [SolPcsc]::STATE_CHANGED)
    }
    $states = $arr
  }
} finally {
  [void][SolPcsc]::SCardReleaseContext($ctx)
}
