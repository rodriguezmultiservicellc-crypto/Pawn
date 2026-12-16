<!-- summary: Police reporting: how every pawn and buy is recorded and sent to LeadsOnline, the nightly send and Send button, no-transaction days, the Do Not Buy check, late tickets and police holds. -->
<!-- keywords: police report, LeadsOnline, compliance, report tickets, send tickets, Do Not Buy, no transactions, police hold, sandbox, production, XML file, reporte policial, policía, reportar boletas, lista de no comprar, retención policial, sin transacciones, cumplimiento -->
<!-- pages: /reports/police-report, /settings/integrations/leadsonline -->
<!-- module: pawn -->
<!-- permission: reports.police, settings.compliance, pawn.police_hold -->
# Police reporting and LeadsOnline

## What it is
Every pawn ticket and every buy is recorded for the police the moment it is saved, with the customer and the items exactly as they were at that moment. Editing a customer later does not change what was recorded. Sol Jewelry Suite sends these records to LeadsOnline, the service police agencies use, through LeadsOnline's web service: automatically every night, or sooner with the Send button.

Metal sold to a refiner (Sell metal), retail sales and repairs are NOT reported. Only pawns and buys are.

## How to get there
- The police report: side menu **Pawns** → **Compliance** (`/reports/police-report`). The page is called **Police Report Export**. It is also listed on **Reports**.
- LeadsOnline settings (owner only): **Settings** → **Integrations** → **LeadsOnline** (`/settings/integrations/leadsonline`). The card on Integrations says **Set up** or **Not set up**; press **Manage** (or **Set up**) to open it.

## Set up the LeadsOnline login (owner)
1. Open **Settings** → **Integrations** → **LeadsOnline**.
2. Type the **API store ID**, **API user name** and **API password** that LeadsOnline gave for the web service. These are NOT your LeadsOnline website login.
3. Under **Send to**, choose **Sandbox** or **Production**.
   - **Sandbox** is the LeadsOnline test system: nothing reaches the police.
   - **Production** is real police reporting. Switch to it only when this store writes its tickets in Sol Jewelry Suite and no other program also reports them. Otherwise every ticket is reported twice.
4. Press **Save**. The password is kept encrypted and never shown again. To keep it, leave the box blank next time; to remove it, tick **Remove the saved password**.
5. Press **Test the login**. LeadsOnline answers whether it accepts the login. Nothing is sent.

## Send tickets to LeadsOnline
Sending is automatic. Every night Sol Jewelry Suite sends every ticket of the last 14 days that LeadsOnline does not have yet, and a pawn that was voided after LeadsOnline took it is sent again marked void. The report page shows the time of the nightly send in the store's time and the result of the last automatic send.

To send sooner:
1. Open **Pawns** → **Compliance**.
2. Pick the dates at the top.
3. The **Send to LeadsOnline** box lists each ticket (Pawn or Buy, its number, date and customer) and what LeadsOnline answered: **Accepted** with the time, **Not sent**, or the reason it was refused.
4. Press **Send** on one ticket, or the button that sends all the tickets not accepted yet (it reads like "Send 3 not accepted yet"). At most 25 tickets go at a time.
5. A ticket already accepted shows **Send again**. Sending it again sends it as an update, not a second ticket.

The box says whether tickets go to the test system (Sandbox) or for real (Production). If the login is not set up, it says so with a **Set up LeadsOnline** link.

## What was sent
On the LeadsOnline settings page, **Last tickets sent** lists each send with when, the ticket, Sandbox or Production, how many photos went with it, and LeadsOnline's answer (**Accepted**, an error, or **No answer from LeadsOnline**).

## Days with no transactions
LeadsOnline asks the store to report every day it had no pawns and no buys. Sol Jewelry Suite sends these every night, for each finished day since it reported its first accepted ticket. It never sends a day from before that (a day the old program may have reported).

To send an earlier day by hand (owner):
1. Open the LeadsOnline settings page, card **Days with no transactions**.
2. Pick the **Day** and press **Send as no transactions**.
3. Only a day that is already over can be sent, and not a day that has a pawn or a buy in Sol Jewelry Suite. The list below shows each day sent, **Nightly** or **By hand**, and the answer.

## Report tickets the old system missed (owner)
For pawn tickets brought over from the old program that the old program never uploaded.
1. FIRST look the ticket numbers up on the LeadsOnline website. A ticket LeadsOnline already has must not be sent again: it would be reported twice.
2. On the LeadsOnline settings page, card **Report tickets the old system missed**, type the **Ticket numbers** (up to 25, separated by commas, spaces or lines).
3. Press **Check**. Each ticket shows **Ready**, or why it cannot be reported: **No such ticket**, **Written in Sol Jewelry Suite (already sent with the ticket)**, **Already has a police record**, or **Voided — not reported**.
4. Press the button that reports the ready ones (it reads like "Report 2 to LeadsOnline") and confirm.
5. Each goes to LeadsOnline dated the day it was originally written, with the customer as on file now and the items as imported. The answer for each ticket is listed under **LeadsOnline answered**.

## The Do Not Buy check
Police agencies keep a list of people stores must not buy from.
- When a customer is picked on a new pawn ticket, a purchase or a buy, Sol Jewelry Suite checks the list. If the person is **On the LeadsOnline Do Not Buy list**, do not take the item and call the agency: the ticket will be refused.
- If LeadsOnline cannot be reached, the ticket can still be written, and this is noted in the audit log.
- The check needs the customer's ID number, or their name and birth date. With neither, it cannot run, and the screen says so.
- The owner can also check a person by hand on the LeadsOnline settings page, card **Do Not Buy check**: enter the ID number alone, or two of **Full name**, **ID number** and **Birth date**, and press **Check**.

## Police holds on a pawned item
When an officer asks the store to hold a pawned item:
1. Open the pawn ticket.
2. In the **Police hold** box, press **Place police hold**.
3. Fill in **Agency / jurisdiction** and **Badge #** (both required), and if given the **Officer name**, **Case #**, which **Item** (or **Whole ticket**) and **Notes**.
4. Press **Place hold**.

While the hold is on, the ticket shows "ON POLICE HOLD" and cannot be redeemed or pulled. A hold can only be placed on an open ticket. To end it, press **Release hold**, type why it is released, and press **Release hold** again. The report page lists every **Police holds** entry placed in the chosen dates plus every hold still **Active**, with a **Police holds (CSV)** download. Holds are not part of the LeadsOnline send.

## The export file
**Download file (XML)** on the report page builds a file of the chosen dates in the format LeadsOnline takes. The page shows counts of pawn intakes and buys, and a preview of the rows. Sol Jewelry Suite uploads nothing by itself with this file, and the page warns to confirm with LeadsOnline before the first file goes from Sol Jewelry Suite. Ask the owner before uploading it anywhere. Tickets voided after they went out in a file are listed in a red box, **Voided after they were reported**.

## Rules to know
- Seeing the police report and pressing Send: the permission "Police report and LeadsOnline". By default that is the owner and managers.
- The LeadsOnline settings page (login, test, Do Not Buy check by hand, no-transaction days, late tickets): the owner or a chain admin only.
- Placing a police hold: the permission "Place a police hold" (owner, managers and pawn clerks by default). Releasing one: "Release a police hold" (owner and managers by default).
- The store's state and its rules are on Settings → Compliance (`/settings/compliance`), permission "Compliance". It shows whether police reporting is required in the state.
- The police record of a ticket is written once and never changes. A voided pawn is reported as a void; the original record stays.

## Common questions
**Do I have to send each ticket myself?** No. The nightly send takes care of it. Use Send only to report sooner or to retry one that was refused.

**A ticket says refused. What do I do?** Read the reason in the LeadsOnline column. Fix what it names, then press **Send** again. If unsure, tell a manager.

**Why don't I see the Send button?** The tickets and the Send buttons show only once the owner sets up the LeadsOnline login. Without the permission "Police report and LeadsOnline" the police report page does not open at all.

**Is a metal sale to a refiner reported?** No. Only pawns and buys.

**Can I take an item from someone on the Do Not Buy list if they insist?** No. The ticket is refused. Call the agency named on the screen.
