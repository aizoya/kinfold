# HANDOFF

NIA Start-Up Challenge & Accelerator (2027) · Kinfold · AIZOYA, Inc. · AIZOYA OS 2.11 · Tuesday, Dec 22, 2026. All times are Pacific Time (PT) unless marked.

One file. Phone-readable. This is the only status page. Update it on `main` in every merged PR. Franklyn makes every merge decision.

## Header

- **Project:** Kinfold — bilingual (English/Spanish) verified administrative follow-through for family caregivers of older adults.
- **Repo:** `aizoya/kinfold` (public, Apache-2.0).
- **Pinned `main`:** `16b720fa527a6bde686a21f31b7a27d1eec8d049` (short `16b720f`, Nov 30, 2026). `HANDOFF.md` was not on `main` before this PR — `Verified` (Dec 22, 2026).
- **Status labels used here:** `Verified`, `Reported`, `Unknown`, `NOT RUN` only.

## Positioning Decision (Dec 22, 2026)

- **Option A locked in by Franklyn ("G", Dec 22, 2026):** Narrow Kinfold to **"verified administrative follow-through"** — incoming health/benefits letters -> source-sentence-linked, code-verified deadlines -> on-device private reading (Gemini Nano, with consented cloud fallback) -> caregiver confirms -> sibling takes task & confirms done.
- Explicitly contrast against prior NIA Start-Up Challenge caregiver chat/navigation finalists (see `docs/NIA_DIFFERENTIATION.md`). No clinical screening or medical-advice claims.

## Registration & Deadlines

- **Registration:** `Verified` (NIA Challenge Registration Approved email, Dec 21, 2026).
- **Stage 1 submission deadline:** **Jan 15, 2027, 8:59 PM PT** (11:59 PM ET) — `Verified`.
- **Internal target:** **Jan 12, 2027**.
- **Open NIA clarifications:** Eligibility attestation and study partner status are `Unknown`; awaiting NIA reply on official page conflicts (finalist/accelerator dates and multi-entry rules).

## Current Code & Evidence State

- `main` (`16b720f`): React + Vite web app, judges page, 28/28 unit tests pass (`Verified`, Dec 22, 2026). Still carries `#BuildHybridAI` hackathon branding.
- **Open PR #1** (`claude/nia-date-benchmark`, head `904d9313f972cc34200dfd41ba130139dd10b0ae`): unmerged. 43/43 unit tests pass (`Verified`). On 84 fictional pasted-text letters: 48 dates suggested, **0 wrong**, 46/96 real deadlines found (~48% recall). Date checks currently apply to pasted text only, not photos/PDFs.
- `claude/ios` (`76436f2`): Expo iPhone app; README states it has not yet been built or run on an iPhone (`NOT RUN`).
- Live app (`kinfold.aizoya.com`): HTTP 200 reachable (`Verified`); end-to-end walkthrough `NOT RUN`.
- Caregiver usability study & buyer evidence: `NOT RUN` / `Unknown`.
- Dec 4 NIA application draft: not yet in this repo (`Unknown`).

## Team Lanes & Boundaries

- **Claudia (Claude):** first-line engineer.
- **Grace (Codex):** backup verification and PR review (GO / MODIFY / BLOCK, pinned to head SHA).
- **Perplexity & Gemí:** official-source research, judging-rubric and narrative review.
- **Maury (Grok Bot):** PM / coordinator.
- **Franklyn:** registrations, attestations, merges, and final portal submission. In Hawaii through Jan 5, 2027.
- Agents never merge PRs, register, attest, or submit.

## Smallest Next Step

1. Franklyn: decide on merging PR #1 (`claude/nia-date-benchmark`) and locate the Dec 4 application text.
2. Engineering: implement source-sentence highlighting beside each deadline, "No deadline found — please check" fallback, sibling "done" confirmation, NIA re-labeling of README/judges page, and fresh unseen-letter benchmark run.

## Pass Condition

Differentiated Stage 1 narrative aligned with verified code and benchmark limits, independent review completed, and Franklyn submits before Jan 15, 2027, 8:59 PM PT.
