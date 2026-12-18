<!-- summary: Every report in Sol Jewelry Suite: what each one shows, how to pick the dates, exporting to PDF or CSV, who can open it, and the All stores view for people with several stores. -->
<!-- keywords: reports, report, daily register, register report, sales tax report, pawn aging, pawn audit, interest income, redemptions, forfeitures, inventory turn, sales summary, tips, 1099, stripe deposits, audit log, counts, shrinkage, all stores, stores side by side, export, csv, pdf, reportes, informe, reporte diario, caja, impuesto sobre ventas, intereses, empeños vencidos, propinas, depósitos, registro de auditoría, todas las tiendas, exportar -->
<!-- pages: /reports, /all-stores, /audit -->
# Reports

## What it is
The **Reports** page lists the store's reports as cards. Each card opens one report with its own dates, totals and table. Most reports can be saved as a PDF or a CSV file (for Excel). Which cards you see depends on what the store uses: pawn reports only show in a store with pawns turned on, sales reports (including Daily Register and Tips) only with retail, repair reports only with repair. Inventory Turn and Counts and shrinkage always show.

## How to get there
- Side menu: **Reports** (`/reports`). Press a card's **Run report** to open it.
- A few reports also have their own link in the side menu, under **System tools**: **1099 report**, **Stripe deposits** and **Audit log**. They show only to people who have the permission for them.
- The police report is under **Pawns** → **Compliance**; it has its own guide.
- People who run two or more stores also see **All stores** at the top of the side menu (`/all-stores`).

## Picking the dates and exporting
Most reports have a date box at the top:
1. Type the first day in **From** and the last day in **To**, then press **Apply**.
2. Or press one of the quick buttons: **Today**, **Yesterday**, **Last 7 days**, **Last 30 days** or **Month to date**.
3. The totals at the top and the table below change to those dates.
4. Press **Export PDF** to open a printable copy, or **Export CSV** to download the rows for a spreadsheet. The export uses the same dates you picked.

Dates are the store's own days (its time zone), not the computer's. If the table is long, the screen may show only the first rows; the PDF and CSV have them all.

## Daily Register
(`/reports/daily-register`) One row per register session (one drawer opened and closed) in the dates picked. It shows when it was opened and closed, opening cash, cash sales and refunds, pawn payments, pawn loans paid out, voided loans paid back, repair payments, buys paid out, consignor and vendor payouts, net cash, card sales and refunds, expected cash, counted cash, the variance and the card batch. The totals add all drawers together and also show online store sales, which never go into a drawer, and, when there were some, Shopify and WooCommerce sales on their own lines (**Shopify (not in drawer)**, **WooCommerce (not in drawer)**). The numbers are the same ones the register close used. It opens on today. PDF and CSV.

## Pawn Aging
(`/reports/pawn-aging`) Open pawn tickets grouped by how close they are to their due date: **Overdue**, then due in 0–7 days, 8–14, 15–30, 31–60, 61–90 and over 90. The dates pick tickets by DUE DATE. It opens on today through 30 days from now, so overdue tickets are not shown until you set **From** to an earlier day. Shows the total principal. PDF and CSV.

## Pawn Audit
(`/reports/pawn-audit`) Every piece that should be in the safe right now: the items of every open pawn ticket, one row per piece with a "Here" box to check off. A ticket with no pieces recorded still gets a row, so it can be looked into. This report has no dates — it is always "now". Press **Export PDF** to print it and walk the safe.

## Redemptions / Forfeitures / Interest
(`/reports/loan-activity`) Pawn payments, redemptions and forfeitures in the dates picked, with the principal, interest and fees of each. The totals show the number of redemptions and forfeitures, the interest income and the principal collected. Opens on the last 30 days. PDF and CSV.

## Inventory Turn
(`/reports/inventory-turn`) Pieces sold in the dates picked: cost, sale price, margin and how many days each was held, with where it came from (bought, forfeited, new stock and so on). Totals: units sold, revenue, margin and average days held. PDF and CSV.

## Memo Stock
Vendors' pieces on memo now, what was put on memo, sold, bought or returned in the dates picked (with what each sold for and the margin), and what is owed on memo bills. Only for people with the memo stock permission; the Memo stock guide explains it.

## Sales Summary
(`/reports/sales-summary`) Every completed sale in the dates picked, by the day it was completed, with subtotal, tax, discount, total, what was returned and the net. PDF and CSV.

## Sales Tax
(`/reports/sales-tax`) What the store files its sales tax return from.
- **By tax line**: taxable sales and tax collected for each of the store's tax lines, with what was returned and the net.
- **Sales with no tax, by reason**: tax-exempt sales by their reason, and a list of each sale with no tax.
- **Returns and voids**: tax given back.
- The totals: sales before tax, sales with no tax, taxable sales, tax collected, tax refunded and net tax.

How a sale is counted: by the tax it was charged when it was rung up, on the day it was COMPLETED. A layaway counts on the day it is paid off, not the day it was opened. A return or a void counts on the day it was made, so a period already filed never changes. A sale completed and voided inside the same dates is left out altogether. A sale marked "No reason recorded" had its tax typed as 0 by hand; to keep the reason and certificate, use the tax exempt switch on New sale instead. PDF and CSV.

## Repair Tickets
(`/reports/repair-summary`) Repair tickets taken in during the dates picked, with service, status, quote, deposit, what was paid and the promised date. Totals: tickets, deposits and amount collected. PDF and CSV.

## Counts and shrinkage
(`/reports/counts`) Inventory counts closed in the dates picked, per store: how many counts, missing items and their value, and what was written off. A missing pledged item stays on the report until someone resolves it. PDF and CSV.

## Tips
(`/reports/tips`) Tips customers added on the card reader, in the dates picked. **By employee** shows each person's number of tips and total; **Each tip** lists them one by one with the sale. A tip belongs to the employee who ran that card payment. This report has no PDF or CSV button.

## Stripe deposits and transactions
(`/reports/stripe`) Read live from the store's Stripe account. At the top: money **Available**, **Pending**, and what is on the way to the bank.
- **Deposits** tab: each deposit to the bank in the dates picked, with its sales, refunds, fees, fee percent and the amount. Press **View** to see what made up one deposit; that page has **Download CSV**.
- **Transactions** tab: every charge, refund and Stripe fee, filtered with **All**, **Charges** or **Refunds**. Use **Older** and **Back to newest** to page through.
- **Not deposited yet** lists card payments Stripe is still holding, by the day they were taken.

It works only when the store charges cards on its own Stripe account or its own account connected through Sol Jewelry Suite. A store that charges on Sol Jewelry Suite's shared account does not see deposits here.

## 1099 report
(`/reports/1099`) For the year-end 1099-MISC: customers whose buy-outright payouts in one calendar year reached the reporting threshold shown on the page. Pick the year next to **Tax year**. It shows each customer's total paid, number of transactions, first and last payment, ID number and address. Press **Download CSV** and hand it to the store's accountant, who collects a W-9 from each customer and files the forms. Sol Jewelry Suite does not file the 1099 or keep tax ID numbers.

## Audit log
(`/audit`) A read-only history of every change in the store: when, who, what was done, on what kind of record, and the changes (press **View** on a row). Filter by person, record type, action and dates, or search; **Clear filters** starts over. Use **Previous** and **Next** to page. Nothing in it can be edited or deleted.

## All stores and Stores side by side
For people who run two or more stores (owner or manager at each, or chain admin of a chain).
- **All stores** (`/all-stores`) shows a card per store: sales today, this month and this year, pawn principal out and open pawns, interest this month, pawns written this month, open repairs, active layaways and pieces for sale. Each store's numbers use its own day. Press **Open this store** to switch to it.
- **Stores side by side** (`/reports/cross-shop`, a card on the **Reports** page) puts every store in one table for the dates picked — net sales, interest earned, pawns written and amount lent, redeemed, forfeited, buys, repairs taken in, pieces sold — with a small figure under each number showing the change against the same-length period before. PDF and CSV.

## Rules to know
- Who can open what (the names below are the permission names a store owner gives on the roles page):
  - Daily Register, Pawn Aging, Pawn Audit, Redemptions / Forfeitures / Interest, Inventory Turn, Sales Summary, Sales Tax, Repair Tickets and Counts and shrinkage have no permission of their own.
  - Tips: permission "Tips report" — managers by default.
  - 1099: permission "1099 report" — managers by default.
  - Audit log: permission "Audit log" — managers by default.
  - Police report: permission "Police report and LeadsOnline" — managers by default.
  - Stripe deposits: permission "Stripe deposits and transactions" — only the owner until someone is given it.
  - The owner (and a chain admin) can open everything.
- Reports only read; running one never changes a ticket, sale or drawer.
- Opening Tips, Stripe deposits or the police report without its permission sends you back to the Reports page. Opening the 1099 report or the Audit log without its permission shows an error page instead.

## Common questions
**Why don't I see a report the other clerk sees?** A card shows only if the store uses that part of Sol Jewelry Suite (pawns, retail or repair). The Stripe deposits card and the 1099 report, Stripe deposits and Audit log menu links show only with their permission. The Tips and police report cards show to everyone, but open only with their permission.

**Why is an overdue pawn missing from Pawn Aging?** The dates pick tickets by due date and start on today. Set **From** to an earlier day and press **Apply**.

**A layaway sale is not on the sales tax report. Why?** A layaway counts the day it is paid off. Until then it is not on the report.

**Can I print the Pawn Audit?** Yes. Press **Export PDF** and print it.

**Why is the daily register different from what I counted?** The report shows expected cash, counted cash and the variance for each session as they were at the close. Ask a manager to look at that register's close.
