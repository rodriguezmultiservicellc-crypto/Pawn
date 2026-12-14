<!-- summary: For bench jewelers and managers: My jobs (weigh items in, Start / Stop timers, bench materials, Finish to QA) and Bench stock (issue, take back, count, shortfalls). -->
<!-- keywords: my jobs, bench, technician, jeweler, timer, start, stop, weigh in, confirm received, finish, QA, ending weight, bench stock, solder, wire, gold sheet, issue material, take back, count, unaccounted, write off, mis trabajos, banco, técnico, joyero, cronómetro, pesar, peso, terminar, soldadura, alambre, material, devolver, conteo, faltante, pérdida -->
<!-- pages: /repair/my-jobs, /repair/bench-stock -->
<!-- module: repair -->
<!-- permission: repair.bench, repair.manage -->
# My jobs and Bench stock

## What it is
**My jobs** is the bench jeweler's page: the repair jobs on your bench, each with its items, the work to do, photos, parts, and a timer. Every piece is weighed in before any time goes on it, and weighed again when the work is done.

**Bench stock** is the manager's page for materials handed to the technicians by weight (solder, wire, gold sheet and so on). Each job a technician uses a material on is charged what they used, at the average cost per gram of what they hold. That cost is the shop's cost; it is never added to the customer's bill.

## How to get there
- Side menu: **Repair** → **My jobs** (`/repair/my-jobs`).
- Side menu: **Repair** → **Bench stock** (`/repair/bench-stock`), for managers.

## What My jobs shows
The jobs assigned to you that are **Assigned**, **In progress**, **Needs parts** or **In QA**, plus any job where your timer is running. The job with a running timer comes first, then by promised date: the most overdue first, then the ones due soonest. Each job shows its ticket number, status, "Due today" or how many days overdue, the customer's first name, the promised date, and each item with its intake weight and karat.

Owners and managers see a **Technician** picker to look at another technician's jobs. They can look, but only the technician can start or stop their own timer.

## 1. Weigh the items in (required)
Before you can start a job, every item must be weighed in.
1. Press **Confirm received** on the job.
2. In **Confirm items received**, weigh each piece and type the **Weight now** in grams (required for every item). Read the stamp and type the **Karat**.
3. Press **Confirm received**.

If the weight or karat is different from what the clerk wrote at intake, the window says so ("differs from intake"). It is NOT refused: the difference is written on the ticket's activity so everyone can see it.

## 2. Start and stop the timer
- Press **Start**. A job that was **Assigned** becomes **In progress** and your timer starts. The clock shows **Running** and counts up.
- ONE timer at a time: starting a job stops your timer on any other job, so no minute counts on two jobs.
- Press **Stop** when you put the job down. Your **Time on job** keeps every session.
- No time can go on a closed ticket (picked up, abandoned or voided).

## 3. Bench materials on a job
If a manager issued you materials, they show at the top under **My bench stock** with the grams you hold.
1. On the job, pick the material from **Material you are using…** and press **Mark used**. It now shows "Weigh when you stop".
2. When you press **Stop** (or **Start** on another job, or **Finish**), a window asks you to weigh what is left of each material you marked. Type the **Ending weight** in grams. The window shows the grams used and the cost.
3. Press **Weigh and stop** (or **Weigh and start** when switching jobs).

Rules:
- A material can be open on only ONE of your jobs at a time. If it is open on another job, weigh it there first.
- The ending weight cannot be more than you had ("More than you had. Check the scale.").
- Marked it by mistake and used none? Press the X ("Remove (nothing used)").
- **Weigh** next to a material in **My bench stock** weighs it without stopping the timer.

## 4. Parts and photos
On each job you can add photos of the work in progress and the finished piece, and add parts with **Add part** (from inventory or typed in). A part from inventory leaves stock right away.

## 5. Finish the job
When the work is done (job **In progress**, every item weighed in):
1. Press **Finish**.
2. In **Finish the job**, weigh each piece and type its **Ending weight** (required). If materials are open on the job, weigh them too.
3. Press **Finish and send to QA**.

The job goes to **In QA** and your timer stops. The counter then approves it (ready for pickup) or sends it back for more work, which starts your timer again. **Open ticket** opens the full ticket.

## Bench stock (managers)
### Materials list
Press **Add material**, type the **Name** (for example 14K yellow solder) and the **Cost per gram** the shop paid, then save. The pencil button edits a material; untick "In use (shown when issuing and marking)" to switch one off. A material a technician still holds cannot be switched off: take it back first.

### Issue material to a technician
1. Press **Issue material** (or **Issue** on a technician's row).
2. Pick the **Technician** and the **Material**, weigh what you hand over and type the **Grams**, check the **Cost per gram** (filled from the last one; each issue can have its own), add **Notes** if you like.
3. Press **Issue material**.

It adds to what the technician holds, and their cost per gram becomes the average.

### On the benches
For each technician: every material, the **Grams** they hold, **Avg. cost / g**, and the job it is **Open on job**. Buttons per row: **Weigh** (when open on a job), **Issue**, **Take back**, **Count**.

### Take back
1. Press **Take back**. The window shows what the technician **Should have**.
2. Weigh what you take back and type **Grams taken back**. You cannot take back more than they hold.
3. If it is short, choose what happened to the rest. The program never assumes:
   - the technician keeps the rest on their bench,
   - not sure where it is: flag it as unaccounted and look into it (not a loss yet),
   - it is gone: write it off now as a loss.
4. Press **Take back**.

### Count
Press **Count**, weigh what the technician has and type the **Grams on the scale**. If it matches, nothing changes. More than expected is recorded as a gain. Short: choose unaccounted or loss (the "keep" choice is only for take back). The difference goes on no job. A count is not possible while the material is open on a job: weigh it on its job first.

### Unaccounted material
Flagged shortfalls show under **Unaccounted**: off the technician's bench but not a loss yet. When you know what happened, press **Resolve** and choose: found, the technician has it (back on their bench); found, it is back in the shop; or gone, written off as a loss. Each shortfall is settled once.

**Written off** shows the losses this month and all time. **History** lists every issue, use, take back, count and write-off with the job it was used on.

## Rules to know
- My jobs needs "My jobs: timers, weigh in, finish" (technicians and managers by default). Bench stock needs "Repair board, assign work, bench stock" (managers).
- Only the technician on the job, or a manager, can weigh in, finish or weigh materials on it.
- Material grams and averages are figured by the program from every issue, use, take back and count; nobody types a balance.
- Material cost lowers the job's profit on the ticket; the customer's bill never changes.

## Common questions
**Why can't I press Start?** The items are not weighed in yet. Press **Confirm received** first.

**I forgot to stop my timer on the last job. What happens when I start this one?** Starting this job stops the other one automatically. If materials were open there, you weigh them first.

**The weight I read is different from intake. Will it block me?** No. The difference is noted on the ticket; you can keep working.

**Why can't I mark a material?** It is open on another of your jobs (weigh it there first), or you hold none of it (ask a manager to issue it).

**Can a manager start my timer for me?** No. A manager can look at your jobs, but only you can start or stop your timer.
