// Kinfold core rules. Pure functions: no network, no AI. Every rule here is unit-tested.

export const ACTION_TYPES = ['appointment', 'refill', 'payment', 'call', 'form', 'other'];
export const DOC_KINDS = ['portal_message', 'appointment', 'prescription', 'bill', 'insurance', 'test_result', 'other'];

/** JSON schema the on-device model must follow (Prompt API responseConstraint). */
export const READ_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: DOC_KINDS },
    summary: { type: 'string' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          due: { type: ['string', 'null'] },
          type: { type: 'string', enum: ACTION_TYPES },
        },
        required: ['title', 'due', 'type'],
        additionalProperties: false,
      },
    },
    questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['kind', 'summary', 'actions', 'questions'],
  additionalProperties: false,
};

// Reading always happens in English (the on-device model is most accurate there);
// Spanish is a second on-device step (translatePrompt) that keeps dates and numbers untouched.
export function readPrompt() {
  return (
    'You read health paperwork for a family caregiver. Use only facts written in the document. ' +
    'summary: 2 or 3 short plain sentences: what this is, and the one thing that matters most. ' +
    'Do not interpret test results beyond the words in the document. ' +
    'actions: every task the family must do: appointments to attend or book, things to pick up, pay, call about, bring or send. ' +
    'Start each with a verb and keep it under 10 words. ' +
    'due: the date the document gives for that task as YYYY-MM-DD, else null. ' +
    'questions: 2 or 3 short questions to ask the care team. ' +
    'Never diagnose, never reassure, never suggest changing a medicine, never invent dates, names or amounts.'
  );
}

export function translatePrompt(json) {
  return (
    'Traduce al español sencillo los textos de este JSON (summary, actions[].title, questions). ' +
    'No cambies kind, due, type, fechas, números ni nombres. Devuelve el mismo JSON.\n' + JSON.stringify(json)
  );
}

const MONTHS = {
  en: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
};

/**
 * Deterministic check: does this ISO date actually appear in the document?
 * Accepts "December 12", "Dec 12", "12 de diciembre", "12/12/2026", "12/12", "2026-12-12".
 * The model proposes dates; code decides whether to trust them.
 */
export function dateAppearsIn(text, iso) {
  const d = cleanDate(iso);
  if (!d || typeof text !== 'string') return false;
  const [y, m, day] = d.split('-').map(Number);
  const t = text.toLowerCase();
  const en = MONTHS.en[m - 1];
  const es = MONTHS.es[m - 1];
  const pats = [
    `${en}\\s+${day}(?!\\d)`,
    `${en.slice(0, 3)}\\.?\\s+${day}(?!\\d)`,
    `(?<!\\d)${day}\\s+de\\s+${es}`,
    `(?<!\\d)0?${m}/0?${day}(?:/(?:${y}|${String(y).slice(2)}))?(?!\\d)`,
    `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  ];
  return pats.some((p) => new RegExp(p).test(t));
}

/** Apply the date check to a reading: unverified dates are removed and flagged, never shown as fact. */
export function verifyDates(reading, text) {
  if (!reading || typeof text !== 'string') return reading;
  let removed = 0;
  const actions = reading.actions.map((a) => {
    if (a.due && !dateAppearsIn(text, a.due)) {
      removed += 1;
      return { ...a, due: null, dateCheck: 'removed' };
    }
    return a.due ? { ...a, dateCheck: 'verified' } : a;
  });
  return { ...reading, actions, datesRemoved: removed };
}

/** Every date written in the document, found by code (not AI), for the "Dates in this letter" strip. */
export function findDates(text) {
  if (typeof text !== 'string') return [];
  const t = text.toLowerCase();
  const out = new Set();
  const yearHint = (t.match(/\b(20\d\d)\b/) || [])[1];
  const add = (y, m, d) => {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (cleanDate(iso)) out.add(iso);
  };
  for (const [i, name] of MONTHS.en.entries()) {
    const re = new RegExp(`\\b(?:${name}|${name.slice(0, 3)}\\.?)\\s+(\\d{1,2})(?:,?\\s+(20\\d\\d))?`, 'g');
    for (const mm of t.matchAll(re)) if (mm[2] || yearHint) add(mm[2] || yearHint, i + 1, Number(mm[1]));
  }
  for (const [i, name] of MONTHS.es.entries()) {
    const re = new RegExp(`(\\d{1,2})\\s+de\\s+${name}(?:\\s+de\\s+(20\\d\\d))?`, 'g');
    for (const mm of t.matchAll(re)) if (mm[2] || yearHint) add(mm[2] || yearHint, i + 1, Number(mm[1]));
  }
  for (const mm of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g)) add(mm[3], Number(mm[1]), Number(mm[2]));
  return [...out].sort();
}

export function familyUpdatePrompt(lines, lang, parentName) {
  const out = lang === 'es' ? 'Spanish' : 'English';
  return (
    `Write a short, warm family group-chat update in ${out} (under 90 words) about caring for ${parentName || 'our parent'}. ` +
    'Use ONLY these task lines, do not add medical details or guesses. ' +
    'Group what is done and what still needs a volunteer, and end by asking who can take one open task. Tasks: ' +
    JSON.stringify(lines)
  );
}

/** Pull the first JSON object out of model output (models sometimes wrap it in ``` fences). */
export function parseModelJson(text) {
  if (typeof text !== 'string') return null;
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a === -1 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}

/** Keep a date only if the model gave a real ISO date. Never guess one. */
export function cleanDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Turn raw model output into a safe reading. Bad pieces are dropped, not repaired with guesses. */
export function normalizeReading(raw, source = 'unknown') {
  const r = raw && typeof raw === 'object' ? raw : {};
  const actions = (Array.isArray(r.actions) ? r.actions : [])
    .map((a) => ({
      title: str(a?.title, 140),
      due: cleanDate(a?.due),
      type: ACTION_TYPES.includes(a?.type) ? a.type : 'other',
    }))
    .filter((a) => a.title.length >= 3)
    .slice(0, 8);
  return {
    kind: DOC_KINDS.includes(r.kind) ? r.kind : 'other',
    summary: str(r.summary, 700),
    actions,
    questions: (Array.isArray(r.questions) ? r.questions : []).map((q) => str(q, 200)).filter(Boolean).slice(0, 3),
    source,
    ok: str(r.summary, 700).length > 0,
  };
}

/**
 * Privacy guard for anything that leaves the device for the family plan.
 * Blocks member / account / record numbers and email addresses. Names of places and
 * the caregiver's own wording are allowed: the caregiver reviews every line first.
 */
export function shareBlockReason(text) {
  const t = String(text || '');
  if (/\d[\d\s-]{6,}\d/.test(t)) return 'number'; // 8+ digit runs: member IDs, account numbers, MRNs
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return 'email';
  if (/\b(ssn|social security|member id|account (no|number)|mrn|dob|date of birth)\b/i.test(t)) return 'identifier';
  if (t.trim().length < 3) return 'empty';
  return null;
}

/** The ONLY shape a family task may have when it is stored or sent to the cloud. */
export function toFamilyTask(action, who = '') {
  return {
    title: str(action.title, 140),
    due: cleanDate(action.due),
    type: ACTION_TYPES.includes(action.type) ? action.type : 'other',
    owner: str(who, 40),
    done: false,
  };
}

export function daysUntil(iso, today = new Date()) {
  const d = cleanDate(iso);
  if (!d) return null;
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.parse(`${d}T00:00:00Z`) - t) / 86400000);
}

/** Sort: overdue and soonest first, undated last, done at the bottom. */
export function sortTasks(tasks, today = new Date()) {
  const key = (t) => (t.done ? 2e9 : daysUntil(t.due, today) ?? 1e9);
  return [...tasks].sort((a, b) => key(a) - key(b));
}
