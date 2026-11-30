# Kinfold: #BuildHybridAI submission kit

Deadline: **Mon Nov 30, 2026, 2:00 PM PT**. Target: Franklyn reviews by **12:30 PM PT**, submits by 1:00 PM.
Status: **draft, not submitted.**

## Links

| What | Link | Status |
|---|---|---|
| Live app | https://kinfold.aizoya.com | Works. Still behind Vercel login (needs Franklyn's OK to make public) |
| Repo | https://github.com/aizoya/kinfold | Apache-2.0. Check it is public before submitting |
| Devpost | https://firebasehybridaihackathon.devpost.com/ | Franklyn: click "Join hackathon", then "Start a submission" |
| Video | YouTube, Public, 3:00 max | Voiced and captioned (real screens from the live app) |
| One-pager | https://claude.ai/artifact/5tVjj1AyXxV8oUAegTLYmQ | Draft |
| Flyer | https://claude.ai/artifact/Bk1GqXconNPKKtifkBzfRH | Draft |
| Investor deck (Bay Angels order, 15 slides) | https://claude.ai/artifact/89Qy3U9H7CfezcNWLZi26f | Draft; $150K ask and 38M market are estimates; George Parrish approved as advisor |

## Devpost text (paste-ready)

**Project name:** Kinfold

**Tagline (short):** Health paperwork for family caregivers, read on your own computer. Only the tasks you approve are shared with family.

**Inspiration**
63 million Americans care for a family member (AARP and NAC, 2025), and much of that care is paperwork: Mom's patient-portal message, a pharmacy refill notice, an insurance statement, a bill. Those documents carry a family's most private data, and today the usual AI option is to upload all of it to a cloud. Caregivers also split the work with siblings over group texts that lose track of who is doing what and by when.

**What it does**
1. Paste a portal message or email, or add a photo of a paper letter.
2. Gemini Nano reads it on the caregiver's own computer through Firebase AI Logic and returns a plain summary, "What to do" cards with due dates, and questions to ask the care team. English and Spanish. Read aloud uses the browser's own speech.
3. Code checks every date the AI proposes against the letter itself. A date that isn't in the letter is removed and flagged, and the caregiver picks the real one from the dates the code found.
4. The caregiver adds tasks (not documents) to a family plan and invites siblings with a private link. Anyone can tap "I'll do it" and tick it off.
5. One tap and Gemini writes a short group-chat update from the task lines only (in the cloud, or on the device when offline). Helper names are swapped for placeholders before the cloud call and restored on the device.

**How we built it: Firebase AI Logic hybrid inference**
- Three models with three privacy rules (`src/ai.js`):
  - Reader: `InferenceMode.ONLY_ON_DEVICE`, with text and image input and a JSON `responseConstraint` schema.
  - Cloud reader: `ONLY_IN_CLOUD` (Gemini 3.1 Flash-Lite). It is used only on devices with no local model, and only after an explicit consent screen for that one document.
  - Family writer: `PREFER_IN_CLOUD`. Gemini in the cloud writes it; with no connection, Gemini Nano writes it on the device, and the result says which. It sees only approved task lines; helper names are swapped for placeholders.
- Every result shows where it ran (`inferenceSource`) and how many seconds it took.
- The model is woken in the background when the page opens, so the slow first load happens before the caregiver needs it.
- Firebase App Check (reCAPTCHA Enterprise) is enforced on AI Logic. Anonymous Auth and Cloud Firestore hold the shared plan. Firestore rules accept only a fixed task shape and reject 8+ digit IDs and email addresses, so a member ID can't be shared by accident.
- React + Vite on Vercel. 16 unit tests cover the date check, the share guard, translation merging and name handling.

**Challenges we ran into**
- **Invented dates.** On our 2019 Intel MacBook (CPU-only inference), Gemini Nano turned "call by December 12" into a date in February 2027. We stopped trusting model dates: code verifies each date in pasted text against the document (dates read from photos are flagged for the caregiver to check) (English and Spanish date formats, year-aware).
- **Spanish output.** Asking for Spanish in one pass gave English back. A second on-device step translates the reading, and code keeps the original dates and task types.
- **Cold start.** Before our warm-up fix, the first on-device read took 54–111 s on that Mac. Warm reads take 5–13 s. The app now wakes the model through Firebase AI Logic on page load; the first real read after that took 9.0 s.
- **The cloud writer invented progress** ("I finished the laundry") in an early test. Code now builds separate done and open lists and the prompt forbids anything outside them. Re-tested clean.

**Accomplishments we're proud of**
- The whole document never leaves the device on a capable computer, and the app tells you where each step ran.
- Code, not AI, has the final say on dates and on what can be shared.

**What we learned**
On-device models are good at structure (finding tasks) and weak at exact facts (dates). Hybrid works best when code checks the facts and the cloud only sees what the user approved.

**What's next**
iPhone and Android apps (Expo) on the same Firebase AI Logic SDK: Apple Foundation Models on iOS, Gemini Nano on Android. Also a Chrome side panel that reads the patient portal page already open, and calendar export. Planned pricing (not yet tested with customers): free for one family; Family Plus at $6/month (unlimited documents, more caregivers, reminders). Agencies and employers can offer it as a caregiver benefit.

**Built with:** firebase-ai-logic, gemini-nano, gemini, firebase-app-check, firebase-authentication, cloud-firestore, chrome-prompt-api, react, vite, vercel

**Platform:** Web (desktop Chrome for on-device; any browser for the cloud path)

**Testing instructions for judges**
Open https://kinfold.aizoya.com in desktop Chrome. If Chrome hasn't downloaded Gemini Nano yet, tap "Get private reading ready" (a one-time download of a few GB; see Chrome's built-in AI hardware requirements), or use the cloud option, which asks first. Once the model is on the computer, the app wakes it on page load; give it 1–3 minutes on an older laptop after Chrome starts, then pick a fictional sample and tap "Read it privately" (5–13 s per read on our 2019 Intel Mac once warm). Then add a task, create a family link, open it in a second window and tick the task off. On a device with no on-device model, the app offers cloud reading after a consent screen (built; not yet tested end to end on a phone). All samples are fictional.

**Built during the submission period:** all code was written Nov 29–30, 2026, after submissions opened on Nov 11. Earlier work was research only (competitor repos, rules, a Prompt API speed test on the same Mac). No pre-existing code was reused.

**AI-use disclosure:** Built during the submission period by AIZOYA (Franklyn Rosario), with Claude (Anthropic) as the coding assistant.

## Demo video script (3:00 max)

| Time | Shot | Voice-over |
|---|---|---|
| 0:00–0:15 | Two Chrome windows side by side, the same family plan. Tick "Schedule follow-up visit" on the left; it ticks on the right | "My sister and I take care of Mom. This is our plan. When I check something off, she sees it." |
| 0:15–0:30 | Title card: Kinfold logo + "Health paperwork, understood. Shared with family, privately." | "But every task starts as paperwork, full of Mom's most private information." |
| 0:30–1:10 | Read a letter → patient portal sample → "Read it privately". Header pill: "Private mode: letters are read on this computer". Result chip: "Read on this computer · 9.0s" | "Kinfold reads it with Gemini Nano, on my own computer, through Firebase AI Logic. The letter never leaves this laptop." |
| 1:10–1:35 | Zoom on the amber note "The AI suggested a date that isn't in the letter, so we removed it" → tap "Sat, Dec 12" | "On-device models make mistakes with dates. So code checks every date against the letter. If it isn't there, it's gone, and I pick the right one." |
| 1:35–1:50 | Switch to ES → read "Letter in Spanish" | "It works in Spanish too." |
| 1:50–2:10 | "Add to family plan" → Family plan → Create private family link | "I share tasks, not documents. Long ID numbers and emails can't be shared, and Firestore rules enforce it." |
| 2:10–2:35 | "Write the family update" → cloud result appears | "Then Gemini in the cloud writes our group text, from the task lines only. Helper names are swapped out before anything leaves." |
| 2:35–2:52 | Card: hybrid by design | "Devices without a private model get a consent screen before one letter goes to Gemini in the cloud. That path is built; we haven't tested it on a phone yet." |
| 2:52–3:00 | AIZOYA lockup + kinfold.aizoya.com | "Kinfold. Built by AIZOYA." |

Record before taping: open the app once so the model is warm (keeps the read near 9 s instead of a minute or more).

## Checklist before submitting

- [x] Code imports `firebase/ai` and calls it at runtime (`src/ai.js`)
- [x] Hybrid path verified on the hosted app: on-device read, Firestore sync, cloud family update through App Check (Nov 29)
- [x] No keys or real patient data in the repo (checked Nov 29: Firebase config lives only in Vercel env vars; samples are fictional)
- [x] Rules re-read Nov 29: deadline Nov 30 2:00 PM PT; App Check required (done); English supported; AI coding tools allowed with disclosure
- [ ] iPhone cloud-read path tested end to end
- [ ] Live app public (Vercel protection off), opened signed-out (rules: testing access must be free and unrestricted through Dec 16)
- [ ] Repo public, Apache-2.0 visible
- [ ] Video ≤ 3:00, public on YouTube, plays signed-out
- [ ] Devpost: Join hackathon, fill fields above, add video + links, Franklyn accepts terms and submits
- [ ] Save the confirmation email
