# Judge demo: verified administrative follow-through

Fictional samples only. Use desktop Chrome. Nothing here uses real patient data.

## Setup

```bash
npm install
npm run dev
```

Open the local URL. If private reading is unavailable, the app asks before any cloud read. Date checks still run on pasted text on this computer.

## Steps

1. Open **Read a letter**. Click the fictional sample **Patient portal message**.
2. Click **Read it privately** (or allow one cloud read if asked).
3. Find **Schedule follow-up visit**. Confirm:
   - a suggested date is shown, and no deadline is set until you tap it
   - the source sentence from the letter sits beside that date
   - **Show in letter** highlights that sentence in the pasted text
4. Find **Get fasting blood test**. Confirm the warning **No deadline found for this task — please check. Do not assume there is none.**
5. If the letter as a whole has no extracted deadline, confirm the banner **No deadline found — please check the letter.**
6. Tap the suggested follow-up date to confirm it. This is the existing caregiver confirmation.
7. Add the confirmed task to the family plan.
8. Open **Family plan**. Enter your name, for example `Ana`.
9. Tick the task done. Confirm the plan shows **Confirmed done by Ana** and the time.
10. Optional: click **Medical bill**, read it, and check that **Pay by: 12/15/2026** is the source sentence beside the payment date.

## What this demo does not claim

- Photos are not checked against letter text.
- A missing extracted date is not proof that the letter has no deadline.
- Recall on new letters is limited; see the pull request evidence.
