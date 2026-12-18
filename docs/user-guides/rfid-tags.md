<!-- summary: RFID / NFC tags: turning RFID on, the NFC reader helper, linking a tag to a piece or a pledged item, Tag pieces, Needs RFID tag, and selling, counting and finding pieces by their tag. -->
<!-- keywords: RFID, NFC, tag, chip, reader, ACR122U, tag ID, UID, EPC, link tag, replace tag, remove tag, tag pieces, needs RFID tag, test read, sweep, UHF, etiqueta RFID, chip, lector, lector NFC, vincular etiqueta, reemplazar etiqueta, quitar etiqueta, etiquetar piezas, sin etiqueta RFID, prueba de lectura -->
<!-- pages: /inventory/tag-pieces -->
<!-- permission: inventory.rfid_tags, pos.sell, inventory.count -->
# RFID tags

## What it is
An RFID tag (or NFC tag) is a small chip on a piece. Each chip has its own ID. Once a tag is linked to a piece, reading the tag does everything scanning the piece's barcode does: it adds the piece to New sale, finds it in a count, and opens it from the inventory search box. A pledged item on a pawn ticket can be tagged too, for the vault audit. The chip holds only its ID — never a price, a customer or a ticket.

## Turn RFID on
1. The owner opens **Settings** → **Tags & labels**.
2. In the **RFID** card, tick **Use RFID tags in this store**.
3. While RFID is off, the RFID buttons are hidden. Tags already linked stay linked, and a piece's page still shows its tag.

## Using an NFC reader (ACR122U)
The ACR122U reads one tag at a time when the tag touches it. It does not type into the browser by itself, so the store runs a small helper on the computer:
1. On that computer, in the **RFID** card press **Download the computer setup (Windows)**.
2. Unzip it (right-click → Extract All) and double-click "Set up this computer". If Windows says it protected your PC, press More info → Run anyway. It installs the helper so it starts by itself every time the computer starts (and right away), checks DYMO Connect is installed (it opens dymo.com when it is not), and lets Chrome reach the DYMO / Zebra label printer — Windows asks for administrator once for that part. Then close every Chrome window and open Chrome again. Running it again is safe.
3. Click any Sol scan box (New sale, a count, the inventory search, a link box) and place the tag on the reader. The helper types the tag's ID and presses Enter, like a barcode scanner.

The helper has no window: it is a small icon next to the clock (in the hidden icons arrow if Windows tucks it away). Point at it to see its status; it pops up a note only when it needs you (no reader plugged in, a tag it could not read). Right-click it → Exit to stop it. It waits for the reader if it is not plugged in yet. Only one helper runs at a time: starting it again while it runs only says so, so a tag is never typed twice. To stop it starting with Windows, double-click "Stop starting with Windows".

Counting a whole case in one sweep needs a UHF RFID reader; the NFC reader is for one piece at a time.

## Check a tag (Test read)
In the **RFID** card, under **Test read**, click the box and place a tag on the reader. It shows what the reader typed and whether that tag is linked here, with a link to open the piece.

## Link a tag to a piece
1. Open the piece (Inventory, then the piece).
2. In the RFID tag box press **Link RFID tag**.
3. Place the tag on the reader. The box says **Read the tag now** and saves as soon as the tag is read.
4. To put a different tag on the piece press **Replace** and read the new tag. The old tag stops opening the piece.
5. To take the tag off press **Remove**.

A pledged item: open the pawn ticket. Each item has the same RFID tag controls while the ticket is open.

If two tags are read at the same moment, nothing is saved and the screen says "Two tags were read. Move the others away."

## Tag many pieces (Tag pieces)
1. On the inventory list press **Tag pieces** (`/inventory/tag-pieces`).
2. Scan the piece's barcode.
3. Place the piece's RFID tag on the reader. The screen confirms and goes back to step 2 for the next piece.
4. **Skip this piece** goes back without linking.

## Find pieces without a tag
On the inventory list press **Needs RFID tag**. It lists every Available or Held piece that has no RFID tag. A piece with a tag shows a small **RFID** mark next to its SKU.

## Sell, count and look up by tag
- New sale: read the tag in the scan box. The piece is added like a barcode scan. Reading the same piece again does nothing. A piece that is sold, on hold or pledged is not added, and the screen says why.
- Counts and vault audits: read tags into the count's scan box. A piece read by barcode and by tag counts once. A tag that is no longer on a piece (sold, redeemed or removed) is listed as not expected.
- Inventory search box and transfers: reading a tag opens or ticks its piece.
- Floor plan: **Fill this tray** puts every piece you read into that tray, and **Find a piece** lights up the tray a read piece belongs in (see the Floor plan guide).

## What happens to a tag on its own
- The piece is sold, scrapped or deleted: its tag stops naming it. If the piece comes back into stock (a return, a restore), the same tag works again.
- A pawn ticket is redeemed or voided: its items' tags stop. A ticket that opens again (a payment void) gets them back.
- A pawn forfeits: the item's tag moves to the new inventory piece. Nothing is retagged.

## Rules to know
- Linking, replacing and removing need the permission 'RFID tags (link, replace, remove)' — managers and pawn clerks by default. Only the owner turns RFID on or off.
- A tag ID that is already one of the store's codes (an item number, a SKU or a ticket number) cannot be linked. Use another tag.
- A tag is on one piece at a time. To move it, press **Remove** on the old piece first.

## Common questions
**Why does nothing happen when I put the tag on the reader?** The NFC helper window must be open, and the cursor must be in a Sol scan box.
**Can I count a whole case by waving the reader?** Not with the NFC reader — it reads one tag at a time. A UHF RFID reader is needed for that.
**I read a tag and it says it is not linked. Why?** That tag was never linked in this store. Link it to the piece first.
