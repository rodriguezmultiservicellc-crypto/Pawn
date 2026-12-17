<!-- summary: The store's floor plan: drawing cases and trays, pieces per tray, putting a piece in a tray, counting a tray, each tray's last count, and pieces not on the plan. -->
<!-- keywords: floor plan, store map, layout, showcase, case, wall case, vault, safe, counter, door, tray, shelf, where is the piece, where does it go, draw, plano, plano del local, mapa de la tienda, vitrina, vitrina de pared, bóveda, caja fuerte, mostrador, bandeja, estante, dónde está la pieza, dónde va, dibujar, count a tray, last count, not on the floor plan, contar bandeja, último conteo, no están en el plano -->
<!-- pages: /inventory/floor-plan -->
# Floor plan

## What it is
The floor plan is a drawing of the store: the showcases, the wall cases, the vault or safe, the counters and the door. Each case holds trays. A tray is a place a piece lives, and each tray on the drawing shows how many pieces are in it. Open it from the side menu: **Inventory** → **Floor plan** (`/inventory/floor-plan`). Each store has its own drawing; a branch of a chain draws its own.

## How a piece is in a tray
A tray has a code, for example A1-T3. A piece is in that tray when its **Location** is the Location of the tray's case (Case, Display, Safe, Vault…) and its **Shelf / tray** is the tray's code. The number on a tray is its available pieces — the pieces a count of that tray expects. A held piece (on layaway) still shows in the tray's list, marked Held; sold pieces have left the tray.

## See what is in a case or a tray
1. Open **Floor plan**.
2. Click a case on the drawing. The panel on the right lists its trays and how many pieces each one holds.
3. Click a tray (on the drawing or in the list) to see its pieces. Click a piece to open it.

On a piece's page, the gold chip under its name (for example "A1 · Front case · tray A1-T3") opens the floor plan on that tray, so you can see where the piece is supposed to be.

## Draw the floor plan
Drawing it needs the permission "Floor plan (draw cases and trays)" (managers by default; owners always).
1. Open **Floor plan** and press **Draw the floor plan** (or **Edit** once there is one).
2. Under **Room**, give the room a name and its **Width (ft)** and **Depth (ft)**.
3. Press **Add** → **Showcase**, **Wall case**, **Vault**, **Safe**, **Counter**, **Door** or **Other**. It appears in the middle of the room with its own code (A1, W1, V1…). A new showcase or wall case comes with four trays.
4. Drag a case to move it. Drag the gold square at its corner to change its size. Sizes go by half a foot. With a case selected, the arrow keys move it half a foot (with Shift, one foot).
5. In the panel, change its **Type**, **Code**, **Name**, its **Location of its pieces** and its **Trays per row**. **Turn** swaps its width and depth, **Duplicate** makes a copy with new tray codes, **Remove** takes it off.
6. Under **Trays**: change a tray's code and **What it holds**, reorder with the arrows, press **Add a tray** or **Add a row**, or remove one.
7. Press **Save**. Nothing changes until you save; **Cancel** throws the changes away.

A counter or a door holds no pieces, so it has no trays.

## Put a piece in a tray
1. Open the piece (or **New item**).
2. Under **Location & status**, pick the **Location**. The **Shelf / tray** list shows the trays of that Location: pick one.
3. For a place that is not on the drawing (a drawer under the register), pick **Other…** and type it.
4. Save the piece. It now counts in that tray on the drawing.

## Count a tray
1. Open **Floor plan** and click the tray.
2. Under the tray, the panel shows its last count (number, date, how many were expected, missing and not expected — click it to open that count), or **Never counted**.
3. Press **Count this tray**. The count opens with the tray's available pieces expected; scan or read them like any case count, then close it. If a count of that tray is already open, the button is **Continue the count**.

Counting needs the permission to run counts (managers and clerks by default).

## Which trays were counted (Last count)
Above the drawing, switch **Show** from **Pieces** to **Last count**. Each tray is colored by its last count, with a mark too:
- ✓ green — **Counted, nothing off**: nothing missing and nothing extra.
- ! red — **Counted, had differences**.
- … amber — not counted in the last N days (whatever the count found).
- – grey — **Never counted**.

N is set on the plan: **Edit** → under **Room**, **A count stays recent for (days)** (30 unless changed).

## Not on the floor plan
Below the drawing, **Not on the floor plan** lists the pieces whose **Shelf / tray** is not the code of a tray in their Location, grouped by the shelf name. Someone who can draw the plan picks a tray in **Move to tray…** and presses **Move**: every piece of that group goes into the tray.

## Common questions
**I renamed a tray. Did its pieces get lost?** No. When you save a tray with a new code, every piece in it moves to the new code. The same when a case gets another Location: its pieces follow.

**Why can I not remove a tray?** A tray with pieces cannot be removed. Move its pieces to another tray first (open the tray, open each piece, pick the new tray), then remove it.

**Why does it say someone else saved the floor plan?** Two people edited at the same time. Press **Reload**, then make your changes again.

**Why doesn't my case show a count?** Only trays show counts. Add trays to the case, and give it a **Location of its pieces**.

**Can I count a whole case at once?** Count it tray by tray from the drawing, or start a count from **Counts** with only its Location (that counts every case of that Location).

**Why does the tray say 10 but its list shows 11?** The number is the available pieces; the list also shows held pieces (on layaway), marked Held.
