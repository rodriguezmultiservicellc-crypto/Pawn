# Fix the DYMO label printer for Sol Jewelry Suite — task for Claude Desktop

You are helping Eddy on the shop's main computer (Windows, Google Chrome).
Sol Jewelry Suite (https://app.soljewelrysuite.com) prints labels through
DYMO Connect on this computer, at https://127.0.0.1:41951. Since Sol moved to
app.soljewelrysuite.com, Chrome blocks the site from reaching programs on this
computer ("Local network access"), so Sol says the DYMO is not running when
it is.

## Do this

1. **Get the script.** It is in the Pawn project folder (OneDrive):
   `Documents\Pawn\scripts\dymo-fix\sol-dymo-fix.ps1`.
   If that folder is not on this computer, download it in Chrome from
   https://app.soljewelrysuite.com/downloads/sol-dymo-fix.ps1 (it lands in
   Downloads).
2. **Read it before running it.** It only: adds two Sol addresses to three
   Chrome policies under `HKLM\SOFTWARE\Policies\Google\Chrome`, starts the
   DYMO service if stopped, and checks that DYMO answers. It never deletes.
3. **Run it** in PowerShell:
   `powershell -NoProfile -ExecutionPolicy Bypass -File "<path>\sol-dymo-fix.ps1"`
   Windows asks for administrator rights: Eddy must press **Yes**. A new
   window shows the result — read all three sections.
4. **Restart Chrome.** Ask Eddy first: closing Chrome closes his open tabs
   (Chrome reopens them with Ctrl+Shift+T). Then close every Chrome window,
   including the one in the tray, and open Chrome again.
5. **Check the policy.** Open `chrome://policy`, press **Reload policies**.
   `LocalNetworkAccessAllowedForUrls` (and/or `LocalNetworkAllowedForUrls`,
   `LoopbackNetworkAllowedForUrls`) must list the two Sol addresses with
   status **OK**. "Unknown policy" on one of them is fine; all three unknown
   means this Chrome is too old — update Chrome (Help > About Google Chrome)
   and check again.
6. **Test in Sol.** Sign in at https://app.soljewelrysuite.com, go to
   **Settings > Tags & labels**, pick the DYMO printer again and print a test
   label. If Chrome still shows a "local network" prompt, choose **Allow**.

## If it still fails

- Section 3 said DYMO does not answer: open DYMO Connect (Start menu), wait a
  few seconds, run the script again. Still nothing: reinstall DYMO Connect
  from dymo.com.
- DYMO answers but sees no printer: check the USB cable and that the printer
  is on; it should appear in DYMO Connect itself first.
- Sol still says blocked: in Chrome, click the icon left of the address bar >
  **Site settings** > **Local network access** (or "Local network" and
  "Loopback network") > **Allow**, then reload Sol.

Tell Eddy what each step showed. Do not change anything else on the computer.
