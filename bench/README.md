# Kinfold date benchmark

Does Kinfold suggest the right deadline from a health letter? This folder measures it on **fictional** letters with a known answer key, read by **Gemini Nano on the device** (Chrome's built-in model), before and after Kinfold's code checks. Every name, clinic, drug, amount and phone number in these letters is made up.

## What's here

| File | What it is |
|---|---|
| `make-letters.mjs` → `letters.json` | 60 letters (40 English, 20 Spanish) from 15 kinds of letter: pharmacy pickups, appointments with intake forms, bills, insurance notices, appeal windows, portal messages, a negated deadline ("you do not need to pay by…"), numeric dates, letters with no deadline, and letters that never write a year. Traps: letter dates, past visit dates, claim dates, start dates that are not tasks. |
| `make-heldout.mjs` → `heldout.json` | 24 letters (16 English, 8 Spanish) in new wording ("no later than", "on or before", "a más tardar"), written after the first run. |
| `score.mjs` | The scorer. An action counts for a task when its title uses that task's words; a date is right only if it equals the task's due date. |
| `run-score.mjs` | `node bench/run-score.mjs bench/results/<file>.json [--letters=heldout] [--logic=path] [--rows]` |
| `results/` | The model's raw readings (task titles, dates, types) from the Dec 3, 2026 runs. Re-scoring needs no model. |

## How it was run (Dec 3, 2026)

Gemini Nano through Chrome's Prompt API on a 2019 Intel MacBook, using Kinfold's own prompt (`readPrompt()`) and JSON schema (`READ_SCHEMA`), one fresh session per letter. Median read 5.3 s (slowest 7.8 s); the first read after Chrome started took 72 to 74 s.

## Results

"Wrong" means a date the caregiver would be shown that is not the letter's deadline for that task. Kinfold shows every date as a suggestion the caregiver must tap, so a wrong date is not set by itself, but it is still the error we want to drive to zero.

**Set 1: 60 letters**

| | Dates suggested | Right | Wrong | Wrong year only | Not in the letter at all | True deadlines found (of 68) |
|---|---|---|---|---|---|---|
| Gemini Nano alone | 52 | 33 | 19 | 16 | 0 | 33 |
| + code checks on `main` | 27 | 17 | 10 | 10 | 0 | 15 |
| + code checks on this branch | 35 | 35 | **0** | 0 | 0 | 33 |

**Set 2: 24 held-out letters**

| | Dates suggested | Right | Wrong | Wrong year only | Not in the letter at all | True deadlines found (of 28) |
|---|---|---|---|---|---|---|
| Gemini Nano alone | 24 | 11 | 13 | 11 | 2 | 11 |
| + code checks on `main` | 14 | 8 | 6 | 6 | 0 | 8 |
| + code checks on this branch | 13 | 13 | **0** | 0 | 0 | 13 |

## What we learned

1. **The model's main error is the year, not made-up dates.** 27 of its 32 wrong dates were the right day and month in a past year (2022 to 2025), always on letters that never write a year. It wrote a date that is not in the letter only twice in 84 letters.
2. **The checks on `main` did not catch wrong years.** When a letter has no year, the date check accepts any year. They also threw out right dates when the model gave a task the wrong type ("Pick up prescription" typed as a payment).
3. **A phone number became a year.** On a bill whose phone number ends in 2004, the checks on `main` set the deadline to Dec 19, **2004**.

## What changed on this branch (`src/logic.js`)

- `inferYears`: when a letter writes no year at all, code sets the year that puts the date within 4 months before or about 10 months after today. A line that says the date has passed ("was due June 1") gets the latest such date within a year back. A Feb 29 that fits no year is dropped.
- A year counts only where it is written as part of a date ("December 9, 2026", "12/09/26", "2026-12-09", "9 de diciembre de 2026"). Phone and account numbers, amounts, street numbers, codes and dates of birth are not a year, and when a letter writes several years, the one closest to today counts. A two-digit year counts only within 2 years of today.
- The verb that starts the task's title counts as well as the model's task type, and accented Spanish verbs ("recójala", "envíe", "llámenos") count.
- Photos and PDFs have no letter text for code to check, so these checks apply to pasted text only.
- A date the letter writes without its year borrows the letter's year only when that lands within about 6 months back or 10 months ahead; otherwise no date is copied.
- 15 new unit tests (43 in all), after four rounds of independent review found the gaps above. The last round ran 44 probe letters with 5 model guesses each (220 runs) and found no input where this branch shows a wrong date that `main` did not; it drops a few dates `main` showed (for example a year taken only from a phone number).

## Limits (read before quoting these numbers)

- The rules were changed after looking at set 1, and the phone-number fix came from looking at set 2. So both sets are now "seen". The next step is a fresh set, ideally written by someone else, and then real letters with personal details removed.
- The checks still miss most deadlines: on this branch they suggest 46 of the 96 true deadlines, slightly more than the model alone (44), and none wrong. Most misses are tasks the model never listed (for example "attend the appointment") or dates the checks could not tie to a task, especially when the model writes English task titles for a Spanish letter.
- 84 letters from 21 templates is small. Wording in real paperwork is far more varied.
- One model, one laptop, one run. Gemini Nano's output can change between runs and Chrome versions.

## Jan 1, 2027 recall development set

`recall-dev-2027-01.json` has 42 fictional letters (21 English, 21 Spanish) in a different style from the Dec 3 sets: Medicare/Medicaid, pharmacy, utilities, appeals, court/guardianship, benefit recertification, and relative deadlines such as "within 30 days of this notice". Deadlines were labeled before extractor changes. Model-shaped outputs in `results/recall-dev-outputs-2027-01.json` are synthetic, not a Gemini run. Score with as-of `2027-01-01T12:00:00Z`. This set is development data after that round; it is not an independent holdout.

## Dec 29 recall candidate (unmerged)

See [recall evidence and research](RECALL-2026-12-29.md) for the new candidate's
exact-head offline rescore, separately authored frozen novel holdout,
limitations and Stage 1 factual summary. The historical Dec 3 results above
are unchanged. The new heldout recall remains low; no release or clinical
accuracy claim is supported.
