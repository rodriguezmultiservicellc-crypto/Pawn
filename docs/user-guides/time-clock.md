<!-- summary: The time clock: clocking in and out with the counter PIN, breaks, who is on the clock, weekly hours with overtime, fixing a missed or wrong punch, and the hours + commissions export. -->
<!-- keywords: time clock, clock in, clock out, punch, hours, overtime, break, timesheet, missed punch, forgot to clock out, payroll hours, reloj, marcar entrada, marcar salida, horas, horas extra, descanso, hoja de horas -->
<!-- pages: /timeclock, /timeclock/hours -->
<!-- permission: team.timeclock, team.timeclock_manage -->
# Time clock

## What it is
Each person clocks in when they start and out when they leave. Sol adds up the hours per week, splits overtime (past 40 hours) and keeps every manager fix with its reason. Sol does not run payroll: the hours are for the store to pay from.

## Clock in or out
Open **Time clock** from the side menu, or the clock button at the top of every page (`/timeclock`).
1. Type your **Counter PIN** and press **Clock in / out**. Sol clocks you in if you were out, out if you were in, and says which, with the time.
2. On your own computer you can press **Clock me in / out** instead (no PIN).
- A break: clock out, then clock back in.
- A second press within a few seconds is ignored, so a double tap never clocks you back out.
- **On the clock now** lists who is clocked in. Someone still clocked in from before today shows in red: they forgot to clock out, and a manager fixes it.

Counter PINs are set on Team (each person's page). If the store has PINs off, only **Clock me in / out** works.

## Hours
**Hours** (`/timeclock/hours`) shows one week: each person's regular hours (the first 40), overtime and total, and every shift with how it was made (PIN, signed in, or a manager) and its fixes. The arrows and **This week** move between weeks. Each person sees their own hours; a manager sees everyone's and can pick one person (**Whose hours**). A manager also picks the day the week starts (**The week starts on**).

## Fix a punch (managers)
- A forgotten clock-out or a wrong time: **Fix** on the shift, change the times, type the reason, **Save**.
- A missed shift: **Add a missed shift**, pick the person and the times, type the reason.
- A shift that should not be there: **Void**, with the reason. It stays on the list, struck through, and no longer counts.

Every fix keeps who made it and why; nothing is ever deleted. A shift can't be longer than 24 hours or overlap another shift of the same person. Someone whose shift has been open more than 24 hours can't clock in or out until a manager closes it.

## Export
**Export CSV (hours + commissions)** downloads the week: each person's regular, overtime and total hours, and the same week's commission (earned, taken back, net) where you may see commissions.

## Common questions
**Who can use the time clock?** Everyone with "Use the time clock and see their own hours" (every staff role by default). "Fix punches and see everyone's hours" is managers' by default. Owners always have both.

**Does Sol close a shift by itself at night?** No. A forgotten clock-out is flagged in red until a manager fixes it with the real time.
