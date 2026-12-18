<!-- summary: Commissions: setting the percent per person and by category, who earns a sale, repair or online order, when it is taken back, and the Commissions report. -->
<!-- keywords: commission, commissions, salesperson pay, percent, rate, earn, earned, taken back, payroll, comisión, comisiones, porcentaje, ganar, vendedor, pago a empleados -->
<!-- pages: /settings/commissions, /reports/commissions -->
<!-- permission: team.commissions_view, team.commissions_all, team.commissions_rules -->
# Commissions

## What it is
Sol works out each person's commission by itself: a percent of what they sold, after discounts and before tax and shipping. It is kept as a running list, line by line, and taken back when a sale is voided or returned. Sol does not pay anyone: the report shows what each person earned so the store can pay it.

## Who earns what
- A sale at the counter: the clerk who rang it.
- A layaway: the person who opened it, when it is paid off.
- A repair: the person who took the repair in, when it is picked up (on the repair's quote, before tax).
- A live sale: the clerk who held the piece.
- A website or Shopify / WooCommerce order: the person picked on Settings → Commissions (or nobody).
- Sales brought over from the old system never earn.

## Set the percents
Settings → **Commissions** (`/settings/commissions`):
1. Under **Percent per person**, type each person's percent (5 = 5%). Empty = that person earns nothing.
2. Under **Percent by category (for everyone)**, a category with a percent wins over the person's percent — for example watches at 3% for everyone. **Repair** is repair tickets; **Other (no piece)** is a sale line typed by hand.
3. Under **Website and channel sales**, pick who earns orders nobody rang, or **Nobody**.
4. Press **Save**.

A sale earns at the percent in place when it was completed. Changing a percent later never changes what a sale already earned.

## When it is taken back
On the day it happens, the report adds a negative line:
- the sale is voided;
- a piece is returned (the part returned);
- a paid-off layaway is reopened;
- a picked-up repair leaves "picked up".
If a return is undone, the commission comes back (Back again).

## The Commissions report
Reports → **Commissions** (`/reports/commissions`): pick the dates. By person shows what each earned, what was taken back and the net; Each line shows every sale line or repair with what it was figured on, the rate and the commission, linked to the sale or repair. Export PDF and Export CSV download it.

## Common questions
**Who can see commissions?** Everyone with "See their own commissions" sees their own (managers, pawn clerks and repair techs by default). "See everyone's commissions" (managers by default) shows everyone's, with **Whose commissions** to pick one person. "Set the commission rates" (managers by default) opens Settings → Commissions. Owners always have all three.

**A sale was discounted. What is the commission on?** On the price after the line discount and the sale's share of any whole-sale discount, never on tax or shipping.

**I changed a percent. Why didn't old sales change?** Each sale line keeps the percent it was earned at.
