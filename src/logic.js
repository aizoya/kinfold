import { recallDeadlines, literalDates } from './deadline-recall.js';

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
    'summary: 2 or 3 short plain sentences: what this is, and the main thing it asks the family to do. ' +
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
  short: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sept?', 'oct', 'nov', 'dec'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
};

// The letter's year counts only where it is written as part of a date: "December 9, 2026", "December 2026",
// "9 de diciembre de 2026", "12/09/2026", "12/09/26", "2026-12-09" or "12-09-2026". A 20xx anywhere else is
// not a year: phone and account numbers ("(555) 016-2004", "555.016.2004"), amounts ("$2015.40"), street
// numbers ("2020 Telegraph Ave") or codes ("FY2025") (held-out benchmark, Dec 3: a phone number set a 2004 deadline).
const MONTH_WORDS = [...MONTHS.en, ...MONTHS.short, ...MONTHS.es].join('|');
const YEAR_RES = [
  new RegExp(`\\b(?:${MONTH_WORDS})\\.?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?(20\\d\\d)(?![\\d-])`, 'gi'),
  new RegExp(`\\b(?:${MONTHS.es.join('|')})\\s+(?:del?\\s+)?(20\\d\\d)(?![\\d-])`, 'gi'),
  /(?<![\d/.-])\d{1,2}\/\d{1,2}\/(20\d\d|\d\d)(?![\d/])/g,
  /(?<![\d.-])(20\d\d)-\d{1,2}-\d{1,2}(?![\d-])/g,
  /(?<![\d./-])(20\d\d)\/\d{1,2}\/\d{1,2}(?![\d/])/g,
  /(?<![\d.-])\d{1,2}-\d{1,2}-(20\d\d)(?![\d-])/g,
];
// A date of birth is not the letter's year ("DOB: 03/14/47" must not make 2047 the year). Only the date
// right after the birth word is skipped; the rest of the line (a letter date beside it) still counts.
const BIRTH_DATE = /\b(?:dob|d\.o\.b\.?|date of birth|birth ?date|born|fecha de nacimiento|nacimiento)\s*:?\s*[^\s,;]+(?:\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})?(?:\s+de\s+\S+\s+de\s+\d{4})?/gi;
const blankBirth = (line) => line.replace(BIRTH_DATE, (m) => ' '.repeat(m.length));
// A two-digit year counts only when it is within 2 years of today ("12/15/26"), never "/47" or "/99".
const twoDigit = (yy, today) => { const y = 2000 + Number(yy); return Math.abs(y - today.getFullYear()) <= 2 ? String(y) : null; };
/** The years the letter writes as part of a date, in the order they appear. With `any`, a two-digit
 *  year far from today still counts (to know that the letter writes a year at all). */
function yearsIn(t, today = new Date(), any = false) {
  const found = [];
  let offset = 0;
  for (const raw of String(t).split('\n')) {
    const line = blankBirth(raw);
    for (const re of YEAR_RES) for (const x of line.matchAll(re)) {
      const y = x[1].length === 2 ? (any ? String(2000 + Number(x[1])) : twoDigit(x[1], today)) : x[1];
      if (y) found.push({ at: offset + x.index, y });
    }
    offset += raw.length + 1;
  }
  return found.sort((p, q) => p.at - q.at).map((f) => f.y);
}
/** The letter's own year: of the years it writes, the one closest to today (an older claim date or a
 *  child's birth year must not date this month's bill). The later year wins a tie. */
function letterYear(t, today = new Date()) {
  const now = today.getFullYear();
  return yearsIn(t, today).reduce((best, y) => (!best || Math.abs(y - now) < Math.abs(best - now)
    || (Math.abs(y - now) === Math.abs(best - now) && y > best) ? y : best), '');
}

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
  const years = yearsIn(t).map(Number);
  // A date written without a year counts only for a year the document mentions (or any year if none).
  const yearOk = (written) => (written ? Number(written) === y : years.length === 0 || years.includes(y));
  const yr = '(?:,?\\s+(20\\d\\d))?';
  const pats = [
    `\\b${MONTHS.en[m - 1]}\\s+${day}(?!\\d)${yr}`,
    `\\b${MONTHS.short[m - 1]}\\.?\\s+${day}(?!\\d)${yr}`,
    `(?<!\\d)${day}\\s+de\\s+${MONTHS.es[m - 1]}(?:\\s+de\\s+(20\\d\\d))?`,
    `(?<!\\d)0?${m}/0?${day}(?:/(\\d{4}|\\d{2}))?(?!\\d)`,
  ];
  if (t.includes(d)) return true;
  // Explicit unambiguous literal dates (e.g. Spanish 23/12/2026 or
  // YYYY/MM/DD) are supported without guessing numeric order or year.
  if (literalDates(text).some(x => !x.ambiguous && x.y === y && x.m === m && x.d === day)) return true;
  if (relativeDeadlineAppears(text, d)) return true;
  return pats.some((p) => [...t.matchAll(new RegExp(p, 'g'))].some((mm) => {
    const w = mm[1] && mm[1].length === 2 ? `20${mm[1]}` : mm[1];
    return yearOk(w);
  }));
}

/** A computed "within N days of this notice" date counts only when the notice date and day count are both written. */
function relativeDeadlineAppears(text, isoDate) {
  const notice = noticeDateIso(text);
  if (!notice) return false;
  const t = String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const m of t.matchAll(/\b(?:within|no later than|dentro de|a mas tardar)\s+(\d{1,2})\s+(?:days|dias)\b/g)) {
    const n = Number(m[1]);
    if (n < 1 || n > 90) continue;
    const dt = new Date(`${notice}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + n);
    if (dt.toISOString().slice(0, 10) === isoDate) return true;
  }
  return false;
}

function noticeDateIso(text) {
  for (const line of String(text || '').split('\n')) {
    if (!/^(?:notice date|date of (?:this )?notice|letter date|statement date|fecha del aviso|fecha de la carta|fecha de la notificacion)\s*:/i.test(line.trim())) continue;
    const found = findDates(line);
    if (found.length === 1) return found[0];
  }
  return null;
}

/**
 * A letter that never writes a year ("pick it up by Dec 9") leaves the year to the reader. Gemini Nano
 * often guesses a past year (2022 to 2024 in our Dec 3 benchmark), and dateAppearsIn accepts any year when
 * the letter has none. So when the letter has no year at all, code sets the year itself: the one that puts
 * the date within 4 months before or about 10 months after today, unless the model's own year already puts it
 * within about 6 months before (an overdue notice stays this year) or 10 months after. The caregiver still confirms every date.
 */
// Only words that say the date itself has passed: "to keep this out of collections, pay by Dec 19" is not overdue.
const OVERDUE = /\b(?:was due|were due|was overdue|venci[oó]|venc[ií]a|deb[ií]a pagarse)\b/i;
export function inferYears(reading, text, today = new Date()) {
  if (!reading || typeof text !== 'string' || yearsIn(text, today, true).length) return reading;
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const daysFrom = (iso) => (Date.parse(`${iso}T00:00:00Z`) - t0) / 86400000;
  const actions = (reading.actions || []).map((a) => {
    const d = cleanDate(a.due);
    if (!d) return a;
    // The model's own year stands when it puts the date within about 6 months back or 10 months ahead,
    // so an overdue notice ("was due August 1") keeps this year's date.
    const own = daysFrom(d);
    // An overdue notice ("was due June 1") on the date's own line means the date has passed.
    const overdue = text.split('\n').some((l) => OVERDUE.test(l) && dateAppearsIn(l, d));
    if (own >= -183 && own <= 305 && !(overdue && own > 0)) return a;
    const md = d.slice(5);
    const years = [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1]
      .map((y) => `${y}-${md}`).filter((c) => cleanDate(c));
    // overdue: the latest such date within a year back
    const fits = overdue
      ? years.filter((c) => daysFrom(c) <= 0 && daysFrom(c) > -366).pop()
      : years.find((c) => { const days = daysFrom(c); return days >= -120 && days <= 305; });
    // No year fits (Feb 29 outside a leap year): no date is safer than the model's guess.
    return fits ? { ...a, due: fits, dateFix: 'year' } : { ...a, due: null, dateFix: 'year' };
  });
  return { ...reading, actions };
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

const STOP = new Set(['please', 'your', 'with', 'that', 'this', 'from', 'about', 'before', 'after', 'have', 'will', 'para', 'por', 'favor', 'antes', 'el', 'los', 'las', 'del', 'una', 'the', 'and', 'for']);
const VERBS = { appointment: /\b(schedul|book|visit|appointment|cita|programar)/, call: /\b(call|phone|ll[aá]m)/, payment: /\b(pay|pague|pagar)/, refill: /\b(pick|recog|rec[oó]j|refill)/, form: /\b(send|return|submit|appeal|env[ií])/ };
const stems = (t) => String(t || '').toLowerCase().split(/[^a-zà-ü0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 5));
// Action words say what KIND of task it is, not WHICH task: "call" fits every call. They count only
// through the type verb (+1), never as identifying words.
const GENERIC = new Set(['call', 'calli', 'phone', 'sched', 'book', 'make', 'need', 'pay', 'payin', 'send', 'retur', 'submi', 'pick', 'refil', 'compl', 'fill', 'check', 'updat', 'llama', 'llame', 'progr', 'pagar', 'pague', 'envia', 'envie', 'recog', 'hacer']);
const STOP3 = new Set(['the', 'and', 'for', 'you', 'our', 'are', 'has', 'can', 'may', 'not', 'due', 'day', 'per', 'any', 'its', 'own', 'new', 'all', 'one', 'two', 'una', 'los', 'las', 'del', 'por', 'con', 'que', 'sus', 'get', 'set', 'see']);
// Identifying words of a task title: 4+ letter stems plus short names like "lab" (never action verbs).
const idStems = (t) => {
  const short = String(t || '').toLowerCase().split(/[^a-zà-ü0-9]+/).filter((w) => w.length === 3 && !STOP3.has(w) && !GENERIC.has(w));
  return [...stems(t).filter((w) => !GENERIC.has(w)), ...short];
};
const has = (text, w) => (w.length <= 3 ? new RegExp(`(^|[^a-zà-ü0-9])${w}([^a-zà-ü0-9]|$)`).test(text) : text.includes(w));
/** Identifying words of the task (not its action verb) found in a line. */
export function taskWordHits(a, line) {
  const l = String(line || '').toLowerCase();
  return idStems(a.title).filter((w) => has(l, w)).length;
}
const DEADLINE_WORD = /\b(by|before|due(?: on| by)?|deadline|antes del?|a m[aá]s tardar(?: el)?|para el|vence(?: el)?|fecha l[ií]mite)\b/i;
/** Split a line into clauses: sentences, semicolons, and ", but" / ", and" / "; pero" joins. */
export function clausesOf(line) {
  return String(line || '').split(/;|(?<=[a-z0-9)])\.\s+|,\s*(?:but|and|while|y|pero|mientras)\s+|\s+but\s+|\s+pero\s+|\s+(?:and|then|also|y|luego|tambi[eé]n)\s+(?=(?:please\s+|por favor\s+)?(?:call|phone|pay|send|return|submit|schedule|book|pick|bring|get|llame|llamar|pague|pagar|env[ií]e|enviar|programe|programar|recoja|traiga)\b)/i).map((c) => c.trim()).filter(Boolean);
}
/**
 * The text a date belongs to: its own clause. Only when the words before the date name nothing
 * ("Please call by December 12 …") does the whole line count, so the task named earlier in it can match.
 */
function dateContext(line, clause) {
  const c = clause.toLowerCase();
  const cut = c.search(DEADLINE_WORD);
  const head = (cut >= 0 ? c.slice(0, cut) : c.split(/\d/)[0]);
  const named = stems(head).some((w) => !GENERIC.has(w) && !MONTH_STEMS.test(w));
  if (named) return c;
  // Look BACK only: the words before this clause on the same line, never the tasks named after it.
  const end = line.toLowerCase().indexOf(c);
  return end >= 0 ? line.toLowerCase().slice(0, end + c.length) : c;
}
const NEGATED = /\b(not|no need|don['’]t|doesn['’]t|never|no tiene que|no necesita|no hace falta|no debe|no es necesario)\b/i;
/**
 * Score a task against the text a date belongs to. If that text names the task only partly while a word
 * that names it ("lab") sits elsewhere in the letter, the date is about something else: score 0.
 */
function contextScore(a, ctx, text) {
  if (NEGATED.test(ctx)) return 0; // "You do not need to pay the lab bill by Dec 15" is not a deadline
  const s = taskLineScore(a, ctx);
  if (!s) return 0;
  const c = String(ctx || '').toLowerCase();
  const t = String(text || '').toLowerCase();
  // only when the context names the task partly ("the clinic BILL" for "Pay the LAB bill"); a bare "pay by" stays fine
  if (taskWordHits(a, c) && idStems(a.title).some((w) => !has(c, w) && has(t, w))) return 0;
  return s;
}
const MONTH_STEMS = /^(janu|febr|marc|apri|june|july|augu|sept|octo|nove|dece|ener|abri|mayo|juni|juli|agos|octu|novi|dici)/;
/** Words that follow the action verb up to the deadline word: "call THE CLINIC by", "pay by" (none). */
function verbObject(type, line) {
  const re = VERBS[type];
  if (!re) return [];
  const m = re.exec(line);
  if (!m) return [];
  const rest = line.slice(m.index).replace(/^\S+\s*/, '');
  const obj = rest.split(/\b(?:by|before|due|deadline|antes|para el|a m[aá]s tardar|vence|so|to schedule|within)\b/)[0];
  return stems(obj).filter((w) => !GENERIC.has(w) && !MONTH_STEMS.test(w));
}
/** The task kind named by the title's own first word, when the letter line uses that same kind of verb. */
function titleVerbType(title, line) {
  const first = String(title || '').toLowerCase().trim().split(/\s+/)[0] || '';
  return Object.keys(VERBS).find((k) => VERBS[k].test(first) && VERBS[k].test(line)) || null;
}
/**
 * How clearly a line of the letter is about this task: identifying words count double, a matching action
 * verb adds one. A verb-only match ("Pay by December 20") counts only when the verb's object does not name
 * something else: "Call the clinic by Dec 12" is not about "Call your insurer".
 */
export function taskLineScore(a, line) {
  const l = String(line || '').toLowerCase();
  const hits = taskWordHits(a, l);
  // The model's task type can be wrong ("Pick up prescription" typed as a payment), so the verb the title
  // itself starts with counts too.
  const type = VERBS[a.type] && VERBS[a.type].test(l) ? a.type : titleVerbType(a.title, l);
  const verb = type ? 1 : 0;
  if (!hits && verb) {
    const own = idStems(a.title);
    if (verbObject(type, l).some((w) => !own.includes(w))) return 0;
  }
  return hits * 2 + verb;
}

/**
 * A date the model proposes must not only be in the letter: it must sit on a line about THAT task.
 * If no line carrying the date is about the task, or another task matches those lines better, the date is
 * removed and flagged so the caregiver picks it ("Call your insurance (no deadline)" must not inherit the
 * visit's December 12). A missing date is safe; a wrong one is not.
 */
export function tieDatesToTasks(reading, text) {
  if (!reading || typeof text !== 'string') return reading;
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // Judge each date by the clause it sits in, not the whole line.
  const contexts = (iso) => lines.flatMap((l) => clausesOf(l).filter((c) => dateAppearsIn(c, iso)).map((c) => dateContext(l, c)));
  const best = (a) => Math.max(0, ...contexts(a.due).map((ctx) => contextScore(a, ctx, text)));
  const scores = reading.actions.map((a) => (a.due && a.dateCheck === 'verified' ? best(a) : null));
  let removed = reading.datesRemoved || 0;
  const actions = reading.actions.map((a, i) => {
    if (scores[i] == null) return a;
    const rivals = reading.actions.map((b, j) => (j !== i && b.due === a.due ? scores[j] ?? 0 : -1));
    const beaten = rivals.some((r) => r > scores[i]);
    if (scores[i] >= 1 && !beaten) return a;
    removed += 1;
    return { ...a, due: null, dateCheck: 'removed' };
  });
  return { ...reading, actions, datesRemoved: removed };
}

/**
 * The model sometimes leaves a task without its deadline (or proposes a wrong date that verifyDates removes).
 * Code then looks for a deadline line in the letter ("call by December 12", "pay by 12/15/2026",
 * "antes del 8 de diciembre") about the same task and uses that exact date. Never a guess: the date is
 * copied from the letter, and only when the line and the task clearly match.
 */
export function deadlinesFromLetter(reading, text, today = new Date()) {
  if (!reading || typeof text !== 'string') return reading;
  const year = letterYear(text, today);
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  // A date the letter writes without its own year borrows the letter's year only when that puts it within
  // about 6 months back or 10 months ahead ("Enroll by December 15 ... coverage starting January 2027" must
  // not become Dec 15, 2027). Otherwise nothing is copied: a missing date is safe, a wrong one is not.
  const plausible = (iso, line) => findDates(line, '', today).includes(iso)
    || ((d) => d >= -183 && d <= 305)((Date.parse(`${iso}T00:00:00Z`) - t0) / 86400000);
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const deadlines = lines.map((line, i) => {
    // a deadline word directly followed by a date ("by December 12", "by 12/15/2026", "deadline: Dec 4", "antes del 8")
    if (!/\b(by|before|due(?: on| by)?|deadline|antes del?|a m[aá]s tardar(?: el)?|para el|vence(?: el)?|fecha l[ií]mite)\s*:?\s+(?:[a-zá-ú]+\.?,?\s+)?\d/i.test(line)) return null;
    const dates = findDates(line, year, today);
    if (dates.length !== 1 || !plausible(dates[0], line)) return null;
    const clause = clausesOf(line).find((c) => DEADLINE_WORD.test(c) && findDates(c, year, today).length) || line;
    return { iso: dates[0], line: dateContext(line, clause), prev: (/^\d+\./.test(line) ? '' : (lines[i - 1] || '')).toLowerCase() };
  }).filter(Boolean);
  // Each deadline goes to at most ONE task: the one whose words best match the deadline's own line
  // (the line above counts half). A tie, or no match at all, assigns nothing: a missing date is safe,
  // a wrong one is not.
  const score = (a, d) => { const s = contextScore(a, d.line, text); return s ? s + idStems(a.title).filter((w) => has(d.prev, w)).length : 0; };
  // Rank blank tasks together with tasks that already have this deadline's date: a blank is filled only
  // when it is the clear best match. If the task that already owns the date matches as well or better, nothing is copied
  // (Grace round 3: "call to schedule your follow-up by Dec 12" must not date the insurance call).
  const assigned = new Map();
  for (const d of deadlines) {
    // competitors: blank tasks, plus tasks that already hold THIS date (they own the deadline)
    const ranked = reading.actions.map((a, i) => ({ i, s: score(a, d), open: !a.due && !assigned.has(i), owns: (a.due || assigned.get(i)) === d.iso }))
      .filter((x) => x.open || x.owns).sort((x, y) => y.s - x.s);
    const top = ranked[0];
    if (top && top.open && top.s >= 1 && (ranked.length === 1 || top.s > ranked[1].s)) assigned.set(top.i, d.iso);
  }
  let filled = 0;
  const actions = reading.actions.map((a, i) => {
    if (!assigned.has(i)) return a;
    filled += 1;
    return { ...a, due: assigned.get(i), dateCheck: 'verified', dateFrom: 'letter' };
  });
  return { ...reading, actions, datesFilled: filled };
}

/** Shared pasted-text path: run the prior checks, then conservative recall recovery. */
export function checkPastedDeadlines(reading, text, today = new Date()) {
  const model = inferYears(reading, text, today);
  const checked = deadlinesFromLetter(tieDatesToTasks(verifyDates(model, text), text), text, today);
  return recallDeadlines(checked, text, model.actions || [], today, contextScore);
}

/** Every date written in the document, found by code (not AI), for the "Dates in this letter" strip. */
export function findDates(text, year, today = new Date()) {
  if (typeof text !== 'string') return [];
  const t = text.toLowerCase();
  const out = new Set();
  // A date written without a year takes the whole letter's year when the caller gives it (even '' for none),
  // never a year that only appears elsewhere on the same line ("Enroll by December 15 ... January 2027").
  const yearHint = year !== undefined ? year : letterYear(t, today);
  const add = (y, m, d) => {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (cleanDate(iso)) out.add(iso);
  };
  for (const [i, name] of MONTHS.en.entries()) {
    const re = new RegExp(`\\b(?:${name}|${name.slice(0, 3)}\\.?)\\s+(\\d{1,2})(?!\\d)(?:,?\\s+(20\\d\\d))?`, 'g');
    for (const mm of t.matchAll(re)) if (mm[2] || yearHint) add(mm[2] || yearHint, i + 1, Number(mm[1]));
  }
  for (const [i, name] of MONTHS.es.entries()) {
    const re = new RegExp(`(?<!\\d)(\\d{1,2})\\s+de\\s+${name}(?:\\s+de\\s+(20\\d\\d))?`, 'g');
    for (const mm of t.matchAll(re)) if (mm[2] || yearHint) add(mm[2] || yearHint, i + 1, Number(mm[1]));
  }
  for (const mm of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g)) add(mm[3], Number(mm[1]), Number(mm[2]));
  for (const mm of t.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d\d)(?![\d/])/g)) { const y = twoDigit(mm[3], today); if (y) add(y, Number(mm[1]), Number(mm[2])); }
  return [...out].sort();
}

// Names never go to the cloud: the parent is "PARENT" and helpers are "HELPER_1", "HELPER_2"...
// The app swaps the real names back in on the device (see restoreNames).
export function familyUpdatePrompt(lines, lang) {
  const es = lang === 'es';
  const out = es ? 'Spanish' : 'English';
  const fmt = (l) => ({
    task: l.task,
    due: l.due
      ? new Date(l.due + 'T12:00:00').toLocaleDateString(es ? 'es-US' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      : null,
    who: l.who,
  });
  const done = lines.filter((l) => l.done).map(fmt);
  const open = lines.filter((l) => !l.done).map(fmt);
  return (
    `Write a group-chat text in ${out} from one family member to siblings about caring for PARENT, under 60 words, 2 to 4 short sentences. ` +
    'Write the placeholders PARENT, HELPER_1, HELPER_2 (and so on) exactly as they appear in the lists; never write HELPER_n or any placeholder that is not in the lists. ' +
    'Sound like a real person texting family: plain sentences, no headings, no bullet lists, no greeting filler, no thanks. ' +
    'STRICT: mention only the tasks in the two lists below, with their exact dates. Never invent chores, errands, events or progress. ' +
    (done.length ? 'Say briefly what is done; if who is null, do not say who did it (never "I"). ' : 'Nothing is done yet, so do not say anything was done or finished. ') +
    'Then say what is still open, with its date and who has it. ' +
    'Never add medical details, feelings or guesses. ' +
    'Do not ask any question and do not ask for volunteers; the app adds that line itself. ' +
    `DONE: ${JSON.stringify(done)} OPEN: ${JSON.stringify(open)}`
  );
}

/**
 * The closing question is written by code, not the model: it asks only about an OPEN task nobody has
 * claimed, so the update can never ask for help with something already done.
 */
export function volunteerAsk(tasks, lang) {
  const t = tasks.find((x) => !x.done && !x.owner);
  if (!t) return '';
  return lang === 'es' ? `¿Quién puede encargarse de: ${t.title}?` : `Who can take "${t.title}"?`;
}

/** Strip any question the model added anyway, then append the code-written one. */
export function finishUpdate(text, tasks, lang) {
  const kept = String(text || '').trim().split(/(?<=[.!?])\s+/).filter((s) => !s.trim().endsWith('?') && !s.trim().startsWith('¿')).join(' ');
  const ask = volunteerAsk(tasks, lang);
  return ask ? `${kept} ${ask}`.trim() : kept;
}

/**
 * Code checks the family update the same way it checks dates. Small on-device models sometimes add a
 * chatty preamble, break the PARENT / HELPER_n placeholders or invent "[YOUR NAME]". Clean what can be
 * cleaned; if the text still fails, return null so the app writes a plain update from the task lines.
 */
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/**
 * Every date mention in an update must be a due date of a task. "Dec 12" must match a task's month and day;
 * when the draft also gives a year ("Dec 12, 2027", "2027-12-12", "12/12/2027"), the full date must match.
 */
export function updateDatesOk(text, tasks) {
  const isos = (tasks || []).map((t) => cleanDate(t.due)).filter(Boolean);
  const md = (iso) => `${Number(iso.slice(5, 7))}-${Number(iso.slice(8, 10))}`;
  const ok = (m, d, y) => isos.some((iso) => md(iso) === `${m}-${d}` && (!y || Number(iso.slice(0, 4)) === y));
  const yr = (y) => (y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : null);
  const t = String(text || '').toLowerCase();
  const seen = [];
  const EN_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?!\d)(?:(?:st|nd|rd|th)?,?\s+(20\d\d))?/g;
  for (const m of t.matchAll(EN_RE)) seen.push([MON.indexOf(m[1].slice(0, 3)) + 1, Number(m[2]), yr(m[3])]);
  const ES_RE = /(?<!\d)(\d{1,2})\s+(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t(?:iembre)?)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\b(?:,?\s+(?:de\s+)?(20\d\d))?/g;
  for (const m of t.matchAll(ES_RE)) seen.push([MON_ES.indexOf(m[2].slice(0, 3)) + 1, Number(m[1]), yr(m[3])]);
  for (const m of t.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) seen.push([Number(m[2]), Number(m[3]), Number(m[1])]);
  for (const m of t.matchAll(/(?<![\d/-])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/g)) seen.push([Number(m[1]), Number(m[2]), yr(m[3])]);
  return seen.every(([m, d, y]) => ok(m, d, y));
}

export function cleanUpdate(text, tasks) {
  let t = String(text || '').replace(/[*`#>]/g, '').trim();
  const lines = t.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  while (lines.length > 1 && (/:\s*$/.test(lines[0]) || /^(ok(ay)?|sure|here('s| is| are))\b/i.test(lines[0]))) lines.shift();
  t = lines.join(' ').replace(/^"|"$/g, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(ok(ay)?|sure)[,!.]?\s+here('s| is)[^:]*:\s*/i, '');
  // Exact placeholders (PARENT, HELPER_1) are fine here; names are restored after this check.
  const broken = /\[[^\]]*\]|\{|\}|HELPER_(?!\d)|\b(?!PARENT\b)[A-Z]*ARENT\b|\bRENT\b|\bparent\b/.test(t);
  if (broken || /\bhelper\s*\d/i.test(t) || t.length < 15 || t.length > 600) return null;
  if (tasks && !updateDatesOk(t, tasks)) return null;
  return t;
}

/** The plain update code writes when the model's text fails cleanUpdate. Uses only the task lines. */
export function codeUpdate(tasks, parentName, lang) {
  const es = lang === 'es';
  const who = parentName || (es ? 'mamá' : 'Mom');
  const day = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(es ? 'es-US' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '');
  const done = tasks.filter((t) => t.done).map((t) => t.title);
  const open = tasks.filter((t) => !t.done).map((t) => [t.title, day(t.due) && (es ? `para el ${day(t.due)}` : `by ${day(t.due)}`), t.owner && (es ? `lo tiene ${t.owner}` : `${t.owner} has it`)].filter(Boolean).join(', '));
  const parts = [es ? `Novedades sobre ${who}.` : `Update on ${who}.`];
  if (done.length) parts.push((es ? 'Hecho: ' : 'Done: ') + done.join('; ') + '.');
  if (open.length) parts.push((es ? 'Pendiente: ' : 'Still open: ') + open.join('; ') + '.');
  return parts.join(' ');
}

/** Replace helper names with placeholders before the cloud call. */
export function pseudonymize(tasks) {
  const names = [];
  const lines = tasks.map((t) => {
    let who = null;
    if (t.owner) {
      let i = names.indexOf(t.owner);
      if (i === -1) { names.push(t.owner); i = names.length - 1; }
      who = `HELPER_${i + 1}`;
    }
    return { task: t.title, due: t.due, done: !!t.done, who };
  });
  return { lines, names };
}

/** Put the real names back, on the device, after the cloud answers. */
export function restoreNames(text, names, parentName, lang) {
  let out = String(text || '');
  names.forEach((n, i) => { out = out.split(`HELPER_${i + 1}`).join(n); });
  return out.split('PARENT').join(parentName || (lang === 'es' ? 'mamá' : 'Mom'));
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
  const noPhones = t.replace(/\b\d{4}-\d{2}-\d{2}\b/g, '').replace(/\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b|\(\d{3}\)\s?\d{4}\b/g, '');
  if (/\d[\d\s-]{6,}\d/.test(noPhones)) return 'number'; // member IDs, account numbers, MRNs
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) return 'email';
  if (/\b(ssn|social security|member id|account (no|number)|mrn|dob|date of birth)\b/i.test(t)) return 'identifier';
  if (t.trim().length < 3) return 'empty';
  return null;
}

/** A helper's name as the Firestore rules accept it: no digits or @, at most 40 characters. */
export function cleanName(name) {
  return String(name || '').replace(/[0-9@]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** The ONLY shape a family task may have when it is stored or sent to the cloud. */
export function toFamilyTask(action, who = '') {
  return {
    title: str(action.title, 140),
    due: cleanDate(action.due),
    type: ACTION_TYPES.includes(action.type) ? action.type : 'other',
    owner: str(who, 40),
    done: action.done === true,
  };
}

/** Spanish step: keep translated words, but dates and types always come from the original reading. */
export function mergeTranslation(original, translated) {
  if (!translated || !original) return original;
  const same = Array.isArray(translated.actions) && translated.actions.length === (original.actions || []).length;
  return {
    ...original,
    summary: typeof translated.summary === 'string' && translated.summary ? translated.summary : original.summary,
    questions: Array.isArray(translated.questions) && translated.questions.length ? translated.questions : original.questions,
    actions: same
      ? original.actions.map((a, i) => ({ ...a, title: translated.actions[i]?.title || a.title }))
      : original.actions,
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

/**
 * Kinfold never sets a deadline by itself. After the checks above, a date that survived becomes a
 * SUGGESTION: the task starts with no deadline, and the caregiver taps the suggested date (or another
 * date from the letter) to confirm it. Word rules can be fooled; a person confirming cannot be skipped.
 */
export function toSuggestions(reading) {
  if (!reading) return reading;
  const actions = reading.actions.map((a) => (a.due ? { ...a, suggested: a.due, due: null, dateCheck: a.dateCheck === 'photo' ? 'photo' : 'suggested' } : a));
  return { ...reading, actions };
}

/** Split pasted letter text into sentences, keeping original offsets for highlighting. */
export function sentencesOf(text) {
  const s = String(text || '');
  const out = [];
  let lineStart = 0;
  for (const line of s.split('\n')) {
    const cuts = [0];
    for (const m of line.matchAll(/[.!?]+(?=\s|$)/g)) cuts.push(m.index + m[0].length);
    if (cuts[cuts.length - 1] !== line.length) cuts.push(line.length);
    for (let i = 0; i < cuts.length - 1; i += 1) {
      const raw = line.slice(cuts[i], cuts[i + 1]);
      const sentence = raw.trim();
      if (!sentence) continue;
      const lead = raw.indexOf(sentence[0]);
      const start = lineStart + cuts[i] + Math.max(0, lead);
      out.push({ sentence, start, end: start + sentence.length });
    }
    lineStart += line.length + 1;
  }
  return out;
}

/**
 * Find the letter sentence that carries this deadline, preferring the sentence
 * that also names the task. Used only on the device; never stored with the family plan.
 */
export function locateDeadlineSource(text, iso, action) {
  if (typeof text !== 'string' || !cleanDate(iso)) return null;
  const hits = sentencesOf(text).filter((x) => dateAppearsIn(x.sentence, iso) || (/\b(?:within|dentro de|days|d[ií]as)\b/i.test(x.sentence) && relativeDeadlineAppears(`${x.sentence}\n${text}`, iso)));
  if (!hits.length) {
    let lineStart = 0;
    for (const line of String(text).split('\n')) {
      if (dateAppearsIn(line, iso)) {
        const sentence = line.trim();
        const start = lineStart + line.indexOf(sentence);
        return { sentence, start, end: start + sentence.length };
      }
      lineStart += line.length + 1;
    }
    return null;
  }
  if (action) {
    const ranked = hits.map((h) => ({ h, s: taskLineScore(action, h.sentence) })).sort((a, b) => b.s - a.s);
    if (ranked[0].s > 0) return ranked[0].h;
  }
  return hits.find((h) => DEADLINE_WORD.test(h.sentence)) || hits[0];
}

/** Attach the source sentence and its offsets to each suggested or confirmed deadline. */
export function attachDeadlineSources(reading, text) {
  if (!reading) return reading;
  if (typeof text !== 'string' || !text.trim()) return { ...reading, letterText: text || '' };
  const actions = (reading.actions || []).map((a) => {
    const iso = a.suggested || a.due;
    if (!iso) return a;
    const src = locateDeadlineSource(text, iso, a);
    return src ? { ...a, sourceSentence: src.sentence, sourceStart: src.start, sourceEnd: src.end } : a;
  });
  return { ...reading, actions, letterText: text };
}

/**
 * Warnings so a missing extraction is never read as "the letter has no deadline".
 * Low confidence covers photos, inferred years, removed dates, ambiguous numbers,
 * and letter dates that were not tied to a task.
 */
export function deadlineWarnings(reading, text, opts = {}) {
  const actions = reading?.actions || [];
  const dated = actions.filter((a) => a.suggested || a.due);
  const letterDates = typeof text === 'string' && text.trim() ? findDates(text) : [];
  const photo = !!opts.photo;
  const inferredYear = actions.some((a) => a.dateFix === 'year');
  const removed = (reading?.datesRemoved || 0) > 0 || actions.some((a) => a.dateCheck === 'removed');
  const ambiguous = typeof text === 'string' && literalDates(text).some((d) => d.ambiguous);
  const noneFound = dated.length === 0;
  const untied = letterDates.length > 0 && actions.some((a) => !a.suggested && !a.due);
  const low = photo || inferredYear || removed || ambiguous || untied;
  return { noneFound, low, photo, inferredYear, removed, ambiguous, untied, letterDates };
}

/** Record who confirmed a task done, and when. Returns null if a name is required and missing. */
export function completionPatch(done, name, now = new Date()) {
  if (!done) return { done: false, doneBy: '', doneAt: null };
  const who = cleanName(name);
  if (!who) return null;
  return { done: true, doneBy: who, doneAt: now.toISOString() };
}
