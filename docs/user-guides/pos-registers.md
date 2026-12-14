<!-- summary: Registers and the cash drawer: what a register takes, opening it with starting cash, why money is refused while it is closed, closing and counting, the printed close, and setup. -->
<!-- keywords: register, cash drawer, drawer, open register, close register, count drawer, end of day, starting cash, opening cash, float, cash to bank, over, short, balanced, daily register, sessions, caja, caja registradora, gaveta, abrir caja, cerrar caja, cuadre de caja, cierre del día, fondo de caja, sobrante, faltante, efectivo al banco -->
<!-- pages: /sessions, /settings/registers, /reports/daily-register -->
<!-- module: retail -->
<!-- permission: pos.registers, pos.sell -->
# Registers and the cash drawer

## What it is
A register is one cash drawer. Each register takes certain kinds of money, chosen in the store's settings: **Sales & layaways**, **Repairs**, **Consignor payouts**, **Pawn loans & payments**, **Buys** and **Vendor payments**. Every kind of money belongs to exactly one register. A store with one drawer keeps everything on one register; a store that keeps pawn cash apart has a second register for pawns and buys.

A register is opened in the morning with the cash counted in it, and closed at the end of the day by counting what is there. The program keeps a running total of what should be in the drawer, so the close shows whether the drawer is balanced, over or short.

## How to get there
- Side menu: **Sessions** (`/sessions`). It shows each register, whether it is **Open** or **Closed**, the recent closes, and today's sales, layaway payments and pawns.
- Setup: **Settings** → **Registers** (`/settings/registers`).
- The report: **Reports** → **Daily Register** (`/reports/daily-register`).

## Open a register
1. Go to **Sessions**. A closed register shows "Closed. Open it to take money in this drawer."
2. Press **Open register** on that register.
3. **Opening cash** is filled with the cash the last close left in this drawer (the closing float). Count the drawer and fix the number if it is different.
4. Add **Notes** if needed, and press **Open register**.

Each register can have only one open session at a time. If it is already open you see "This register is already open."

## Why a sale, pawn or buy is refused
Money waits for its drawer. While the register that takes that kind of money is closed:
- New sale cannot be used, for a sale or a new layaway (New sale sends you to Sessions), and a live-sale hold cannot be turned into a layaway (payments on a layaway that is already open are still taken);
- pawn tickets and pawn payments are refused;
- buys are refused.

The message names the register to open, for example "Open the Pawn register first." Open it on **Sessions** and try again. Nothing was saved by the refused attempt.

## The open-drawer card
While a register is open, its card on **Sessions** shows:
- **Opened** (when) and **Opening cash**;
- **Card**: card payments taken at the counter on this register (online payments are not counted here);
- **Expected cash**: what should be in the drawer now;
- **Cash in and out of the drawer**: each kind of cash that moved since it opened, for example **Sales and layaway payments**, **Refunds, voided sales, layaway cancellations**, **Pawn payments**, **Pawn loans paid out**, **Buys paid out**, **Repair deposits and pickups**, **Vendors paid from the drawer**, and **Net cash**.

Only the kinds of money this register takes are counted on it.

## Close a register
1. On **Sessions**, press **Close register** on the open register. The close screen opens.
2. **Count cash**. Choose how:
   - **Enter cash total only**: type the total in **Cash total**; or
   - **Count cash by denomination**: type the **Quantity** of each bill and coin. The program adds up each **Amount** and the **Cash total**.
3. **Payment types**: for each type with money expected (card, check, transfer / Zelle, other), type what you counted. For **Card**, type the batch total from the card reader or card machine.
4. Check the table: **Expected**, **Counted** and **Difference** for each type and in **Totals**. Each difference says **Balanced**, **Over** or **Short**.
5. **Cash movements** shows the **Opening float**, every cash movement, and the **Expected cash**.
6. **Closing float**: the cash you leave in the drawer for the next opening. It starts at this session's opening cash. It cannot be more than the cash counted.
7. **Cash to bank** is worked out for you: the cash counted less the closing float.
8. Type a **Note** if something needs explaining (for example why the drawer is short).
9. Press **Close register**.

The register is closed and gets a closure number (**Closure #**). The print popup opens: choose **Thermal** or **Letter**. The printed close has a line for the signature of whoever counted.

## Look at or reprint an old close
On **Sessions**, **Recent register closes** lists the last closes with their number, register, time and difference. Click one to see what was counted, and press **Print** to print it again.

## Set up the registers (Settings → Registers)
1. Go to **Settings** → **Registers**.
2. Each register has a **Name** (up to 40 characters) and an **In use** box. **Add register** adds another.
3. In the **Takes** table, pick for each kind of money the one register that takes it.
4. Press **Save registers**.

The program refuses to save when: a register has no name; two registers have the same name; a kind of money is on two registers or on none; or no register is in use. It also refuses any change while a register is open: "Close every register before changing the registers." Close them all first, then change the setup.

## The Daily Register report
**Reports** → **Daily Register** shows one row per register session for the dates you pick: **Opened**, **Closed**, **Status**, **Opening cash**, each kind of cash in and out (**Cash sales**, **Cash refunds**, **Pawn payments**, **Pawn loans out**, **Buys out** and so on), **Net cash**, **Card sales**, **Expected cash**, **Counted cash**, **Variance** and **Card batch**. The totals at the top add up every drawer; **Online store (not in drawer)** is shown apart because it never enters a drawer. It uses the same numbers as the close screen.

## Rules to know
- Opening and closing a register needs the permission 'Open and close registers' (managers by default; owners always). On the close screen anyone else sees "Only an owner or a manager can close a register." instead of the button. The **Open register** button shows to everyone, but only a person with the permission can open the register.
- Setting up registers needs the permission 'Registers' (managers by default; owners always).
- The program works out the expected cash itself; the counted numbers are what you type. A difference is recorded as it is, never changed by the program.
- Online payments (website, payment links) and Zelle transfers are not drawer cash. Zelle counts as a transfer.
- Each payment shows on the register of the kind of money it is: a sale on the sales register, a pawn payment on the pawn register.

## Common questions
**The New sale page sends me to Sessions. Why?** The register that takes sales is closed. Open it (a manager or the owner).

**The drawer is short. What do I do?** Count again. If it is still short, close with the real count and write why in the **Note**. The close records the difference as **Short**.

**Can I change which drawer takes pawns while a register is open?** No. Close every register first, then change it in **Settings** → **Registers**.

**Why is the opening cash already filled in?** It is the closing float the last close left in this drawer. Count the drawer and correct it if it is different.

**Does a card payment count as cash?** No. Card is counted separately; type the card batch total from the reader or machine when closing.
