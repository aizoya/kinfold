# Kinfold

**Health paperwork, understood. Shared with family, privately.**

Kinfold is for the family caregiver: the daughter, son or spouse who gets Mom's patient-portal messages, pharmacy emails, insurance statements and bills. It reads each document **on the caregiver's own computer** with Gemini Nano through **Firebase AI Logic hybrid inference**, and turns it into plain words, tasks with suggested dates from the letter (the caregiver taps a date to set it), and questions for the care team. It then shares **only the task lines the caregiver approves** with the rest of the family.

## For judges

- **Live app:** https://kinfold.aizoya.com (no account)
- **Judges page** (video, test steps, what we tested): https://kinfold.aizoya.com/judges/
- **Demo video (2:04):** https://youtu.be/AL-aFeVAdcU
- **Quick test:** for the private read use desktop Chrome (any browser works for the cloud read). Pick a fictional sample, click **Read it privately** (Gemini Nano on your computer; the page wakes it on load, and an older laptop may need 1–3 minutes after Chrome starts). With no on-device model, the app asks, then reads it in the cloud. Tap a **suggested** date to set the deadline, add the task to the family plan, create a family link, open it in a second window, tick it off, then **Write the family update**.
- Built during the submission period (all commits Nov 29–30, 2026).
- Built for #BuildHybridAI 2026 · Web (Chrome) · English and Spanish
- License: Apache-2.0

## Why

63 million Americans are family caregivers ([AARP/NAC, Caregiving in the US 2025](https://www.aarp.org/caregiving/basics/caregiving-in-us-survey-2025/)), and about 6 in 10 also have a job. A caregiver's day is paperwork: a refill that expires, an appointment to book by a deadline, a bill to hold until insurance is fixed. The documents are full of the most private data a family has: diagnoses, member IDs, account numbers. Today the choices are to read everything yourself, or upload it all to a cloud AI.

## How Firebase AI Logic is used

Three models, three privacy rules (`src/ai.js`):

| Job | Inference mode | What it sees |
|---|---|---|
| Read a document | `ONLY_ON_DEVICE` (Gemini Nano in Chrome) with a JSON `responseConstraint` | The whole document. On this private path it never leaves the device. |
| Translate the reading to Spanish | Same model, same side it was read on (a second step) | The reading only |
| Read a document on a device with no local model | `ONLY_IN_CLOUD`, **only after an explicit consent screen** | That one document, not stored by Kinfold |
| Write the family update | `ONLY_IN_CLOUD`: Gemini 3.1 Flash-Lite, 20 s limit; if the cloud can't be reached, the app writes it in code from the task lines (see below) | Only the task lines the caregiver approved; helper names swapped for placeholders |

Each result shows where it ran (`response.inferenceSource`) and how long it took. When the page opens, the app wakes the on-device model with a tiny request through Firebase AI Logic, so the caregiver's first read is a warm one.

**Code, not AI, has the final say** (`src/logic.js`, unit-tested):
- **No deadline without the caregiver:** Kinfold never sets a deadline by itself. Every task starts with no date. Code checks each date the model proposes: it must appear in the letter (English or Spanish formats) in the part of the sentence that names that task, and not in a negated sentence ("you do not need to pay…"). A date that passes is shown as **suggested**, and becomes the deadline only when the caregiver taps it. A date that fails is removed and flagged. The demo video was recorded before this change. These are word-matching rules, so a suggestion can still be wrong (an independent reviewer built letters that fool them); that is why the caregiver confirms every date. On the owner's 2019 Mac, Gemini Nano turned "call by December 12" into Feb 12, 2027, and the check removed it.
- **Missed deadlines:** if the model leaves a task without a date, code looks for a deadline in the letter ("call by December 12", "pay by 12/15/2026") and suggests it only when it clearly matches one task. The checks run before any translation.
- **Share guard:** a task line containing an 8+ digit number (member or account IDs), an email address or an identifier keyword can't be shared. The app blocks these before sharing; Firestore rules re-check on the server (`firestore.rules`): a fixed task shape, no unbroken 8+ digit runs, no email addresses.
- **Family update check:** every date the update mentions must be a task's date (including the year, when the draft gives one), with no leftover placeholders or chatty preambles; otherwise code writes a plain update from the task lines. We first used `PREFER_IN_CLOUD`. In our Nov 30 tests its on-device fallback (Gemini Nano) invented chores and dates in 5 of 5 drafts, and on a slow laptop a call made while Nano was warming up hung for minutes. So the writer is cloud-only, and code writes the update when the cloud can't be reached. The check catches dates and placeholders, not every loose wording, so the caregiver reads the update before sending.
- **Fixed task shape:** only `{title, due, type, owner, done, createdAt}` ever reaches Firestore. Documents and readings are never stored.

Other Firebase products: **App Check** (reCAPTCHA Enterprise; Firebase AI Logic enforces it), **Authentication** (anonymous) and **Cloud Firestore** for the shared family plan via a private circle link.

## What it does

1. **Read a letter:** paste a portal message or email, add a photo of a paper letter, or try a fictional sample.
2. **See what it means:** a plain summary, "What to do" cards with suggested dates from the letter (no deadline is set until the caregiver taps one), and questions to ask the care team. Read aloud uses the browser's own speech.
3. **Share tasks, not documents:** edit a task, add it to the family plan, then invite siblings with a private link. Anyone can tap "I'll do it" and tick it off.
4. **Family update:** one tap, and Gemini in the cloud writes a short group-chat message from the task lines only: what's done, what's open, who can take it.

## Run locally

```bash
npm install
cp .env.example .env.local   # Firebase web config (public identifiers, not secrets)
npm run dev                  # open in desktop Chrome
npm test                     # unit tests, no network
node bench/run-score.mjs     # date benchmark on saved Gemini Nano readings (see bench/README.md)
```

Judge walkthrough of source sentences, deadline warnings and family completion: [DEMO.md](DEMO.md).

Without Firebase config the app runs in a clearly labeled **developer mode** that calls Chrome's built-in model directly. The submitted app runs through Firebase AI Logic.

## Evidence (honest)

- On-device test on a 2019 Intel MacBook Pro (CPU inference, Chrome 157), 5 fictional documents:
  - Each read took 5–13 s once the model was warm. Cold first reads took 54–111 s, so the app now wakes the model through Firebase AI Logic when the page opens; the first real read after that took 9.0 s.
  - All key tasks were found.
  - The model invented a date on 2 of 5 documents. The code check removed both.
- Hosted app, full Firebase path (Nov 29, owner's Mac): the patient-portal sample was read through Firebase AI Logic on the device (a cold read right after Chrome started, before the page-load warm-up existed: 79.3 s); the model again proposed a date not in the letter and the check removed it; the task synced to Firestore through a family link; the family update came back from cloud Gemini through App Check.
- Cloud reading path (Nov 30): with the on-device model marked unavailable in desktop Chrome, the consent screen appeared and the cloud read through App Check took 1.8 s. Then on an iPhone 13 Pro Max (no on-device model): consent screen, 2.8 s cloud read, date found in the letter.
- All sample documents are **fictional** (555 phone numbers, invented people and clinics). No real patient data is in this repo.
- Kinfold explains paperwork. It does **not** give medical advice.

## Research and prep (done before and during the event)

- Surveyed 391 public competitor repos for this event. "Redact on device, reason in cloud" and letter explainers are crowded. We found no entry aimed at family caregivers. No code was copied from any of them.
- Market: Carly, Caring Village, CaringBridge, ianacare, Medisafe. We found none that says it reads documents on your own device.
- Built during the submission period by AIZOYA, with Claude (Anthropic) as the coding assistant (allowed by the rules).

## Roadmap

**Kinfold for iPhone and Android: in development with Expo, coming soon to the App Store and Google Play** (not yet released or tested on a device). It is designed to read the photo with Apple Vision on the phone, use Apple's on-device model where Apple Intelligence is on, and send only text to Gemini through Firebase AI Logic, after the caregiver says yes, on other iPhones. Work in progress: [the `claude/ios` branch](https://github.com/aizoya/kinfold/tree/claude/ios). An Android app is planned from the same Expo code. Also a Chrome side panel that reads the patient portal page you already have open, and calendar export.
