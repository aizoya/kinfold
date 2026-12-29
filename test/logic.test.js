import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseModelJson, cleanDate, normalizeReading, shareBlockReason, toFamilyTask, daysUntil, sortTasks, readPrompt,
  dateAppearsIn, verifyDates, findDates, inferYears, tieDatesToTasks, deadlinesFromLetter, taskLineScore,
} from '../src/logic.js';

test('parses fenced JSON and rejects junk', () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(parseModelJson('nope'), null);
  assert.equal(parseModelJson('{bad'), null);
});

test('dates are kept only when real', () => {
  assert.equal(cleanDate('2026-12-04'), '2026-12-04');
  assert.equal(cleanDate('2026-02-30'), null);
  assert.equal(cleanDate('Dec 4'), null);
  assert.equal(cleanDate(null), null);
});

test('reading drops bad actions and caps lists, never invents', () => {
  const r = normalizeReading({
    kind: 'prescription',
    summary: 'Refill is ready.',
    actions: [{ title: 'Pick up refill', due: '2026-12-04', type: 'refill' }, { title: 'x', due: null, type: 'call' }, { title: 'Call pharmacy', due: 'soon', type: 'weird' }],
    questions: ['a', 'b', 'c', 'd'],
  }, 'on_device');
  assert.equal(r.ok, true);
  assert.equal(r.actions.length, 2);
  assert.deepEqual(r.actions[1], { title: 'Call pharmacy', due: null, type: 'other' });
  assert.equal(r.questions.length, 3);
  assert.equal(r.source, 'on_device');
  assert.equal(normalizeReading(null).ok, false);
});

test('share guard blocks identifiers, allows plain tasks', () => {
  assert.equal(shareBlockReason('Pick up Mom\'s refill Friday'), null);
  assert.equal(shareBlockReason('Call about member 4471 2290 18'), 'number');
  assert.equal(shareBlockReason('Email billing@sunrise.example'), 'email');
  assert.equal(shareBlockReason('Send her DOB to the clinic'), 'identifier');
  assert.equal(shareBlockReason('Pay $182.40 by Dec 15'), null);
});

test('family task has a fixed, minimal shape', () => {
  const t = toFamilyTask({ title: '  Book  follow-up ', due: '2026-12-12', type: 'appointment', secret: 'x' }, 'Ana');
  assert.deepEqual(Object.keys(t).sort(), ['done', 'due', 'owner', 'title', 'type']);
  assert.equal(t.title, 'Book follow-up');
});

test('tasks sort by urgency, done last', () => {
  const today = new Date('2026-11-30T10:00:00');
  assert.equal(daysUntil('2026-12-02', today), 2);
  const s = sortTasks([
    { title: 'c', due: null, done: false },
    { title: 'a', due: '2026-12-10', done: false },
    { title: 'd', due: '2026-12-01', done: true },
    { title: 'b', due: '2026-12-01', done: false },
  ], today);
  assert.deepEqual(s.map((t) => t.title), ['b', 'a', 'c', 'd']);
});

test('prompt forbids diagnosis', () => {
  assert.match(readPrompt(), /Never diagnose/);
});

// Real failure seen on Franklyn's Mac (Nov 29): Gemini Nano turned "call by December 12" into 2027-02-12.
test('dates the document never mentions are removed and flagged', () => {
  const doc = 'Please call by December 12 so we can hold a February spot. Pick up by Dec 4, 2026.';
  assert.equal(dateAppearsIn(doc, '2026-12-12'), true);
  assert.equal(dateAppearsIn(doc, '2027-02-12'), false);
  assert.equal(dateAppearsIn(doc, '2026-12-04'), true);
  const r = verifyDates(normalizeReading({ kind: 'other', summary: 's', actions: [
    { title: 'Call to schedule follow-up', due: '2027-02-12', type: 'appointment' },
    { title: 'Pick up refill', due: '2026-12-04', type: 'refill' },
  ], questions: [] }), doc);
  assert.equal(r.actions[0].due, null);
  assert.equal(r.actions[0].dateCheck, 'removed');
  assert.equal(r.actions[1].dateCheck, 'verified');
  assert.equal(r.datesRemoved, 1);
});

test('dates match in numeric and Spanish forms', () => {
  assert.equal(dateAppearsIn('Please pay by: 12/15/2026', '2026-12-15'), true);
  assert.equal(dateAppearsIn('el martes 8 de diciembre de 2026', '2026-12-08'), true);
  assert.equal(dateAppearsIn('el martes 18 de diciembre de 2026', '2026-12-08'), false);
});

test('code finds every written date without AI', () => {
  const t = 'Sent: Nov 27, 2026. Call by December 12. Pay by: 12/15/2026. Cita el 8 de diciembre de 2026.';
  assert.deepEqual(findDates(t), ['2026-11-27', '2026-12-08', '2026-12-12', '2026-12-15']);
});

test('names never reach the cloud prompt and come back on the device', async () => {
  const { pseudonymize, restoreNames, familyUpdatePrompt } = await import('../src/logic.js');
  const { lines, names } = pseudonymize([{ title: 'Pick up refill', due: null, done: false, owner: 'Ana' }, { title: 'Book visit', due: null, done: true, owner: 'Luis' }]);
  const prompt = familyUpdatePrompt(lines, 'en');
  assert.ok(!prompt.includes('Ana') && !prompt.includes('Luis'));
  assert.equal(restoreNames('HELPER_1 picks up; HELPER_2 booked it for PARENT.', names, 'Abuela', 'en'), 'Ana picks up; Luis booked it for Abuela.');
});

test('a wrong year fails the date check; phones are allowed, IDs are not', () => {
  assert.equal(dateAppearsIn('Pick up by Dec 4, 2026.', '2027-12-04'), false);
  assert.equal(dateAppearsIn('Sept 12, 2026', '2026-09-12'), true);
  assert.equal(shareBlockReason('Call (555) 0142 to book'), null);
  assert.equal(shareBlockReason('Call 555-123-4567'), null);
  assert.equal(shareBlockReason('Member 4471 2290 18'), 'number');
});

test('translation keeps original dates; mismatched lists fall back to English tasks', async () => {
  const { mergeTranslation } = await import('../src/logic.js');
  const orig = { kind: 'bill', summary: 'Pay', actions: [{ title: 'Pay bill', due: '2026-12-15', type: 'payment' }], questions: ['Q'] };
  const ok = mergeTranslation(orig, { summary: 'Pagar', actions: [{ title: 'Pagar la factura', due: '2099-01-01', type: 'other' }], questions: ['P'] });
  assert.deepEqual(ok.actions[0], { title: 'Pagar la factura', due: '2026-12-15', type: 'payment' });
  const off = mergeTranslation(orig, { summary: 'Pagar', actions: [], questions: [] });
  assert.equal(off.actions[0].title, 'Pay bill');
});

test('family update prompt separates done from open and forbids invented progress', async () => {
  const { familyUpdatePrompt } = await import('../src/logic.js');
  const p = familyUpdatePrompt([{ task: 'Book visit', due: '2026-12-12', done: false, who: null }], 'en');
  assert.ok(p.includes('Nothing is done yet'));
  assert.ok(p.includes('DONE: [] OPEN: [{"task":"Book visit","due":"Sat, Dec 12","who":null}]'));
});

test('share guard allows ISO dates; helper names match the Firestore rules', async () => {
  const { shareBlockReason, cleanName } = await import('../src/logic.js');
  assert.equal(shareBlockReason('Call by 2026-12-12'), null);
  assert.equal(shareBlockReason('Member 1234-5678-90'), 'number');
  assert.equal(cleanName(' Ana 2 '), 'Ana');
  assert.equal(cleanName('luis@x.com'), 'luisx.com');
});

test('the volunteer question is written by code and never asks about done or claimed tasks', async () => {
  const { finishUpdate } = await import('../src/logic.js');
  const tasks = [{ title: 'Schedule follow-up visit', done: true, owner: '' }, { title: 'Get blood test', done: false, owner: 'Ana' }];
  assert.equal(finishUpdate('Visit is booked for Dec 12. Ana has the blood test. Who can take the follow-up visit?', tasks, 'en'), 'Visit is booked for Dec 12. Ana has the blood test.');
  const open = [{ title: 'Pick up refill', done: false, owner: '' }];
  assert.equal(finishUpdate('Refill is due Friday.', open, 'en'), 'Refill is due Friday. Who can take "Pick up refill"?');
});

test('family update: code rejects what Gemini Nano wrote offline on Nov 30 and keeps good text', async () => {
  const { cleanUpdate, codeUpdate } = await import('../src/logic.js');
  const nano = "Okay, here's a group chat message adhering to your strict rules:\n\nRENT needs help. I’m delegating tasks regarding the following: Schedule follow-up visit - Dec 12. [YOUR NAME] has Schedule follow-up visit.";
  assert.equal(cleanUpdate(nano), null);
  assert.equal(cleanUpdate("Here's the update:\nPARENT's follow-up visit is still open for Sat, Dec 12. HELPER_1 has the blood test."),
    "PARENT's follow-up visit is still open for Sat, Dec 12. HELPER_1 has the blood test.");
  assert.equal(cleanUpdate('Booked PARENT a visit. HELPER_ has it.'), null);
  const tasks = [{ title: 'Get blood test', done: true, owner: '' }, { title: 'Schedule follow-up visit', due: '2026-12-12', done: false, owner: 'Ana' }];
  assert.equal(codeUpdate(tasks, 'Mom', 'en'), 'Update on Mom. Done: Get blood test. Still open: Schedule follow-up visit, by Sat, Dec 12, Ana has it.');
  assert.ok(codeUpdate(tasks, '', 'es').startsWith('Novedades sobre mamá. Hecho: Get blood test. Pendiente: Schedule follow-up visit, para el '));
});

test('family update: real offline Gemini Nano drafts with invented chores and dates are rejected', async () => {
  const { cleanUpdate, updateDatesOk } = await import('../src/logic.js');
  const tasks = [{ title: 'Schedule follow-up visit', due: '2026-12-12', done: false, owner: '' }];
  assert.equal(cleanUpdate('Hey everyone, just a reminder about PARENT. Schedule follow-up visit (Sat, Dec 12). Someone needs to pick up groceries (Dec 10).', tasks), null);
  assert.equal(cleanUpdate('FYI PARENT needs help: Schedule follow-up visit Dec 12. Helper 1 has grocery shopping, due Dec 11.', tasks), null);
  assert.equal(cleanUpdate('PARENT still needs the follow-up visit booked for Sat, Dec 12.', tasks), 'PARENT still needs the follow-up visit booked for Sat, Dec 12.');
  assert.equal(updateDatesOk('Cita el 12 de diciembre.', tasks), true);
  assert.equal(updateDatesOk('Cita el 10 de diciembre.', tasks), false);
});

test('family update date check ignores ordinary words that start like months', async () => {
  const { updateDatesOk } = await import('../src/logic.js');
  const tasks = [{ due: '2026-12-12' }];
  for (const ok of ['We need to decide 2 things before Dec 12.', 'Read 2 novels.', 'Send 1 separate copy.', '3 marked boxes are done.', 'Visit on December 12 at 10 am.', 'Cita el 12 de diciembre.', 'vie, 12 dic'])
    assert.equal(updateDatesOk(ok, tasks), true, ok);
  assert.equal(updateDatesOk('Groceries by Dec 10.', tasks), false);
  assert.equal(updateDatesOk('Compras el 10 de dic.', tasks), false);
});

test('a deadline the model missed is copied from the matching line of the letter, never guessed', async () => {
  const { deadlinesFromLetter, verifyDates } = await import('../src/logic.js');
  const { SAMPLES } = await import('../src/samples.js');
  const portal = SAMPLES.find((x) => x.id === 'portal').text;
  const r = deadlinesFromLetter(verifyDates({ actions: [
    { title: 'Schedule follow-up visit', due: '2027-02-12', type: 'appointment' },
    { title: 'Get fasting blood test', due: null, type: 'other' }] }, portal), portal);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[0].dateFrom, 'letter');
  assert.equal(r.actions[1].due, null);
  const pharmacy = SAMPLES.find((x) => x.id === 'pharmacy').text;
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Pick up refill', due: null, type: 'refill' }] }, pharmacy).actions[0].due, '2026-12-04');
  const bill = SAMPLES.find((x) => x.id === 'bill').text;
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Pay the X-ray bill', due: null, type: 'payment' }] }, bill).actions[0].due, '2026-12-15');
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Walk 20 minutes', due: null, type: 'other' }] }, portal).actions[0].due, null);
});

test('the family writer is cloud-only with a code fallback (no on-device draft is ever used)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/ai.js', import.meta.url), 'utf8');
  const writer = src.slice(src.indexOf('familyWriter: getGenerativeModel'), src.indexOf('}),', src.indexOf('familyWriter: getGenerativeModel')));
  assert.ok(writer.includes('InferenceMode.ONLY_IN_CLOUD'));
  assert.ok(src.includes('Date.now() + 20000'));
  assert.ok(src.includes('attempt < 2'));
});

test('deadline copy: neighbouring deadlines do not cancel, and "reviewed by" is not a deadline', async () => {
  const { deadlinesFromLetter } = await import('../src/logic.js');
  const two = 'Notice, Nov 27, 2026\nCall the clinic by December 12.\nPay by December 20.';
  const r = deadlinesFromLetter({ actions: [{ title: 'Call the clinic', due: null, type: 'call' }, { title: 'Pay the balance', due: null, type: 'payment' }] }, two);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, '2026-12-20');
  const rev = 'Statement, Nov 27, 2026\nThis bill was reviewed by Dr. Lee on December 1.';
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Pay the bill', due: null, type: 'payment' }] }, rev).actions[0].due, null);
  const dl = 'Aviso, 27 de noviembre de 2026\nFecha límite: 8 de diciembre para enviar el formulario.';
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Enviar el formulario', due: null, type: 'form' }] }, dl).actions[0].due, '2026-12-08');
});

test('a deadline goes to the one task it is about, not to every task that shares a verb (Nov 30 live bug)', async () => {
  const { deadlinesFromLetter } = await import('../src/logic.js');
  const { SAMPLES } = await import('../src/samples.js');
  const portal = SAMPLES.find((x) => x.id === 'portal').text;
  const r = deadlinesFromLetter({ actions: [
    { title: 'Schedule follow-up visit', due: null, type: 'appointment' },
    { title: 'Schedule fasting blood test', due: null, type: 'appointment' }] }, portal);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, null);
});

test('an AI date tied to another task is removed (Grace round 2: insurance call inherited the visit date)', async () => {
  const { verifyDates, tieDatesToTasks, deadlinesFromLetter, updateDatesOk } = await import('../src/logic.js');
  const letter = 'Valley Heart Clinic, Nov 27, 2026\n1. Please schedule your follow-up visit by December 12.\n2. Call your insurance to update your coverage. There is no deadline for this.';
  const r = deadlinesFromLetter(tieDatesToTasks(verifyDates({ actions: [
    { title: 'Schedule follow-up visit', due: '2026-12-12', type: 'appointment' },
    { title: 'Call insurance to update coverage', due: '2026-12-12', type: 'call' }] }, letter), letter), letter);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, null);
  assert.equal(r.actions[1].dateCheck, 'removed');
  // the family update may not slip in dates in other formats either
  assert.equal(updateDatesOk('Bring the form by 2026-12-20.', [{ due: '2026-12-12' }]), false);
  assert.equal(updateDatesOk('Visit on 12/12.', [{ due: '2026-12-12' }]), true);
});

test('a deadline already owned by a dated task is not copied to an undated one (Grace round 3)', async () => {
  const { verifyDates, tieDatesToTasks, deadlinesFromLetter } = await import('../src/logic.js');
  const run = (letter, dues) => deadlinesFromLetter(tieDatesToTasks(verifyDates({ actions: [
    { title: 'Schedule follow-up visit', due: dues[0], type: 'appointment' },
    { title: 'Call insurance to update coverage', due: dues[1], type: 'call' }] }, letter), letter), letter);
  const letter = 'Valley Heart Clinic, Nov 27, 2026\nPlease call to schedule your follow-up visit by December 12.\nCall your insurance to update your coverage.';
  let r = run(letter, ['2026-12-12', null]);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, null);
  // both undated: the follow-up still gets the date, the call does not
  r = run(letter, [null, null]);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, null);
});

test('Grace round 3b: a call date needs words that name the task, and update years must match', async () => {
  const { verifyDates, tieDatesToTasks, deadlinesFromLetter, updateDatesOk } = await import('../src/logic.js');
  const letter = 'Valley Heart Clinic, Nov 27, 2026\nCall the clinic by December 12.\nAlso call your insurer to update your plan.';
  const chain = (acts) => deadlinesFromLetter(tieDatesToTasks(verifyDates({ actions: acts }, letter), letter), letter);
  // the model put the clinic deadline on the insurer task only
  let r = chain([{ title: 'Call your insurer', due: '2026-12-12', type: 'call' }]);
  assert.equal(r.actions[0].due, null);
  r = chain([{ title: 'Call the clinic', due: '2026-12-12', type: 'call' }, { title: 'Call your insurer', due: '2026-12-12', type: 'call' }]);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, null);
  r = chain([{ title: 'Call the clinic', due: null, type: 'call' }, { title: 'Call your insurer', due: null, type: 'call' }]);
  assert.equal(r.actions[0].due, '2026-12-12');
  assert.equal(r.actions[1].due, null);
  const tasks = [{ due: '2026-12-12' }];
  for (const bad of ['Visit on 2027-12-12.', 'Visit on 12/12/2027.', 'Visit on December 12, 2027.', 'Cita el 12 de diciembre de 2027.', 'Visit on 12/12/27.', 'Bring it by 12/20.'])
    assert.equal(updateDatesOk(bad, tasks), false, bad);
  for (const good of ['Visit on Dec 12.', 'Visit on 2026-12-12.', 'Visit on 12/12/2026.', 'Visit on December 12, 2026.', 'Cita el 12 de diciembre de 2026.', 'Visit 12/12.'])
    assert.equal(updateDatesOk(good, tasks), true, good);
});

test('Grace round 4: a date belongs to its own clause, not the whole line', async () => {
  const { verifyDates, tieDatesToTasks, deadlinesFromLetter } = await import('../src/logic.js');
  const chain = (L, acts) => deadlinesFromLetter(tieDatesToTasks(verifyDates({ actions: acts }, L), L), L).actions.map((a) => a.due);
  const en = 'Statement, Nov 27, 2026\nPlease pay the clinic bill by December 15, but the lab bill is on hold until insurance reviews it.';
  assert.deepEqual(chain(en, [{ title: 'Pay the lab bill', due: '2026-12-15', type: 'payment' }]), [null]);
  assert.deepEqual(chain(en, [{ title: 'Pay the clinic bill', due: null, type: 'payment' }, { title: 'Pay the lab bill', due: null, type: 'payment' }]), ['2026-12-15', null]);
  for (const join of ['; ', ' y ']) {
    const es = `Clínica, 27 de noviembre de 2026\nLlame a la clínica antes del 12 de diciembre${join}llame a su seguro cuando pueda.`;
    assert.deepEqual(chain(es, [{ title: 'Llamar al seguro', due: '2026-12-12', type: 'call' }]), [null], join);
    assert.deepEqual(chain(es, [{ title: 'Llamar a la clínica', due: '2026-12-12', type: 'call' }, { title: 'Llamar al seguro', due: '2026-12-12', type: 'call' }]), ['2026-12-12', null], join);
  }
  const sep = 'Notice, Nov 27, 2026\nReturn the form by December 8.\nCall the clinic before December 19.';
  assert.deepEqual(chain(sep, [{ title: 'Return the form', due: '2026-12-08', type: 'form' }, { title: 'Call the clinic', due: '2026-12-19', type: 'call' }]), ['2026-12-08', '2026-12-19']);
});

test('Grace round 5: no deadline is set by code; dates become suggestions the caregiver confirms', async () => {
  const { verifyDates, tieDatesToTasks, deadlinesFromLetter, toSuggestions } = await import('../src/logic.js');
  const fs = await import('node:fs');
  const chain = (L, acts) => toSuggestions(deadlinesFromLetter(tieDatesToTasks(verifyDates({ actions: acts }, L), L), L)).actions;
  const en = 'Clinic, Nov 27, 2026\nCall the clinic to book your visit; please call by Dec 12; call your insurer whenever convenient.';
  let r = chain(en, [{ title: 'Book clinic visit', due: '2026-12-12', type: 'appointment' }, { title: 'Call your insurer', due: '2026-12-12', type: 'call' }]);
  assert.deepEqual(r.map((a) => a.due), [null, null]);
  assert.deepEqual(r.map((a) => a.suggested ?? null), ['2026-12-12', null]);
  const es = 'Consultorio, 27 de noviembre de 2026\nLlame al consultorio para su cita; llame antes del 12 de diciembre; llame al seguro cuando pueda.';
  r = chain(es, [{ title: 'Llamar al seguro', due: '2026-12-12', type: 'call' }]);
  assert.equal(r[0].due, null); assert.equal(r[0].suggested ?? null, null);
  const neg = 'Statement, Nov 27, 2026\nYou do not need to pay the lab bill by Dec 15.';
  r = chain(neg, [{ title: 'Pay the lab bill', due: '2026-12-15', type: 'payment' }]);
  assert.equal(r[0].due, null); assert.equal(r[0].suggested ?? null, null);
  const ai = fs.readFileSync(new URL('../src/ai.js', import.meta.url), 'utf8');
  assert.ok(ai.includes('reading = toSuggestions(reading)') && ai.includes('toSuggestions(checkPastedDeadlines('));
});

// Benchmark findings, Dec 3 2026 (bench/README.md)
test('a letter with no year gets the upcoming year, not the model\'s guess', () => {
  const text = 'Please pick it up by Dec 9. Prescriptions not picked up are returned to stock.';
  const r = inferYears({ actions: [{ title: 'Pick up prescription', due: '2024-12-09', type: 'refill' }] }, text, new Date(2026, 11, 3));
  assert.equal(r.actions[0].due, '2026-12-09');
  const jan = inferYears({ actions: [{ title: 'Return form', due: '2024-01-07', type: 'form' }] }, 'Return the form by Jan. 7.', new Date(2026, 11, 3));
  assert.equal(jan.actions[0].due, '2027-01-07');
  // a letter that writes its year keeps the model's date for the date check to judge
  const kept = inferYears({ actions: [{ title: 'Pay', due: '2024-12-09', type: 'payment' }] }, 'Pay by December 9, 2026.', new Date(2026, 11, 3));
  assert.equal(kept.actions[0].due, '2024-12-09');
});

test('digits in a phone number are not a year', () => {
  const text = 'Pay the full balance on or before December 19.\nPayment plans are available; call (555) 016-2004.';
  const filled = deadlinesFromLetter({ actions: [{ title: 'Pay balance', due: null, type: 'payment' }] }, text);
  assert.equal(filled.actions[0].due, null);
  const fixed = inferYears({ actions: [{ title: 'Pay balance', due: '2024-12-19', type: 'payment' }] }, text, new Date(2026, 11, 3));
  assert.equal(fixed.actions[0].due, '2026-12-19'); // the phone number did not count as the letter's year
});

test('the title\'s own verb counts when the model picked the wrong task type', () => {
  const text = 'Your prescription for metformin 500 mg is ready.\nPlease pick it up by December 9, 2026. Call us with questions.';
  const r = tieDatesToTasks(verifyDates({ actions: [{ title: 'Pick up prescription', due: '2026-12-09', type: 'payment' }] }, text), text);
  assert.equal(r.actions[0].due, '2026-12-09');
});

test('a year written inside a dashed date still counts as the letter\'s year', () => {
  // The letter writes its year, so the model's past-due date is kept for the date check to judge.
  const iso = inferYears({ actions: [{ title: 'Pay balance', due: '2025-12-20', type: 'payment' }] }, 'Your balance was due 2025-12-20.', new Date(2026, 11, 3));
  assert.equal(iso.actions[0].due, '2025-12-20');
  const us = inferYears({ actions: [{ title: 'Pay balance', due: '2025-12-20', type: 'payment' }] }, 'Your balance was due 12-20-2025.', new Date(2026, 11, 3));
  assert.equal(us.actions[0].due, '2025-12-20');
  // a phone number with dashes still is not a year
  const phone = inferYears({ actions: [{ title: 'Pay balance', due: '2024-12-19', type: 'payment' }] }, 'Pay by December 19. Call 1-800-555-2004.', new Date(2026, 11, 3));
  assert.equal(phone.actions[0].due, '2026-12-19');
});

test('amounts, street numbers, dotted phone numbers and codes are not a year', () => {
  const T = new Date(2026, 11, 3);
  for (const extra of ['Call 555.016.2004.', 'Balance: $2015.40.', 'Clinic, 2020 Telegraph Ave.', 'Account FY2025.', 'Ref ABC2023.']) {
    const text = `Pay the full balance on or before December 19.\n${extra}`;
    const filled = deadlinesFromLetter({ actions: [{ title: 'Pay balance', due: null, type: 'payment' }] }, text);
    assert.equal(filled.actions[0].due, null, extra);
    const fixed = inferYears({ actions: [{ title: 'Pay balance', due: '2024-12-19', type: 'payment' }] }, text, T);
    assert.equal(fixed.actions[0].due, '2026-12-19', extra);
  }
  assert.ok(!findDates('Total due: $2019.00 by Dec 9.').includes('2019-12-09'));
});

test('a two-digit year in a slashed date counts as the letter\'s year', () => {
  const r = inferYears({ actions: [{ title: 'Return form', due: '2025-09-15', type: 'form' }] }, 'Return the form by 9/15/25.', new Date(2026, 11, 3));
  assert.equal(r.actions[0].due, '2025-09-15');
});

test('an overdue notice with no year keeps this year\'s date', () => {
  const r = inferYears({ actions: [{ title: 'Pay balance', due: '2026-10-01', type: 'payment' }] }, 'Your payment was due October 1.', new Date(2026, 11, 3));
  assert.equal(r.actions[0].due, '2026-10-01');
});

test('Feb 29 with no year that fits is dropped, and a reading with no actions does not throw', () => {
  const r = inferYears({ actions: [{ title: 'Renew', due: '2024-02-29', type: 'form' }] }, 'Renew by Feb 29.', new Date(2026, 11, 3));
  assert.equal(r.actions[0].due, null);
  assert.doesNotThrow(() => inferYears({}, 'Pay by Dec 9.'));
});

test('accented Spanish verbs count as the task\'s verb', () => {
  const pick = { title: 'Recoger medicina', due: null, type: 'refill' };
  assert.ok(taskLineScore(pick, 'Por favor recójala antes del 9 de diciembre.') > 0);
  const send = { title: 'Enviar formulario', due: null, type: 'form' };
  assert.ok(taskLineScore(send, 'Envíe el formulario antes del 15 de diciembre.') > 0);
});

test('a date of birth, an older claim date or an amount does not set the deadline year (review round 2)', () => {
  const dob = 'DOB: 03/14/47\nPlease pick up your prescription by December 9.';
  const r = deadlinesFromLetter(verifyDates({ actions: [{ title: 'Pick up prescription', due: '2026-12-09', type: 'refill' }] }, dob), dob);
  assert.equal(r.actions[0].due, '2026-12-09');
  const claim = 'Letter date: 12/01/2026\nYour claim from March 2025 was reprocessed.\nPlease pay the bill by December 20.';
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Pay the bill', due: null, type: 'payment' }] }, claim).actions[0].due, '2026-12-20');
  const es = 'Su deducible es de 2000 dólares.\nPague la factura antes del 15 de diciembre.';
  assert.notEqual(deadlinesFromLetter({ actions: [{ title: 'Pague la factura', due: null, type: 'payment' }] }, es).actions[0].due, '2000-12-15');
  assert.deepEqual(findDates('Please renew coverage by December 2026.'), []);
});

test('an overdue notice keeps this year even when the model guessed an old year', () => {
  const r = inferYears({ actions: [{ title: 'Pay balance', due: '2024-10-01', type: 'payment' }] }, 'Your payment was due October 1.', new Date(2026, 11, 4));
  assert.equal(r.actions[0].due, '2026-10-01');
});

test('a slashed date with a two-digit year near today is found', () => {
  const yy = String(new Date().getFullYear()).slice(2);
  assert.deepEqual(findDates(`Return the form by 12/15/${yy}.`), [`20${yy}-12-15`]);
  assert.deepEqual(findDates('Born 12/15/47.'), []);
});

test('review round 3: a DOB beside the letter date, a year elsewhere on the line, long-overdue bills, far two-digit years', () => {
  const hdr = 'Patient: Jane Doe  DOB: 03/14/1947  Date: 12/01/2026\nPlease pay the bill by December 20.';
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Pay the bill', due: null, type: 'payment' }] }, hdr).actions[0].due, '2026-12-20');
  const kid = 'Child DOB: 04-15-2019\nPlease call by December 12 to schedule the checkup. Letter date December 1, 2026.';
  assert.notEqual(deadlinesFromLetter({ actions: [{ title: 'Call to schedule checkup', due: null, type: 'call' }] }, kid).actions[0].due, '2019-12-12');
  const enroll = 'Statement date: December 1, 2026\nEnroll by December 15 for coverage starting January 2027.';
  assert.notEqual(deadlinesFromLetter({ actions: [{ title: 'Enroll in coverage', due: null, type: 'form' }] }, enroll).actions[0].due, '2027-12-15');
  const T = new Date(2026, 11, 4);
  assert.equal(inferYears({ actions: [{ title: 'Pay', due: '2026-08-01', type: 'payment' }] }, 'Your payment was due August 1.', T).actions[0].due, '2026-08-01');
  assert.equal(inferYears({ actions: [{ title: 'Return form', due: '2030-12-15', type: 'form' }] }, 'Return the form by 12/15/30.', T).actions[0].due, '2030-12-15');
});

test('final regression check: next year written on the deadline line, long-overdue notices, YYYY/MM/DD', () => {
  const T = new Date(2026, 11, 4);
  const enroll = 'Open enrollment\nEnroll by December 15 to keep coverage starting January 2027.';
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Enroll in coverage', due: null, type: 'form' }] }, enroll, T).actions[0].due, null);
  for (const [text, guess, want] of [
    ['PAST DUE\nPayment was due June 1. Call (510) 555-0100.', '2026-06-01', '2026-06-01'],
    ['COLLECTIONS NOTICE\nYour balance was due March 10. Pay $410 now.', '2024-03-10', '2026-03-10'],
    ['Reminder: your annual visit was due January 15.', '2026-01-15', '2026-01-15'],
    ['Payment was due August 1.', '2023-08-01', '2026-08-01'],
    // an overdue word on another line does not push an upcoming deadline into the past
    ['If your account is past due, call us.\nPay by Dec 19.', '2024-12-19', '2026-12-19'],
  ]) assert.equal(inferYears({ actions: [{ title: 'Pay', due: guess, type: 'payment' }] }, text, T).actions[0].due, want, text);
  assert.equal(deadlinesFromLetter({ actions: [{ title: 'Pay balance', due: null, type: 'payment' }] }, 'Date 2026/11/30\nPay the balance by Dec 19.', T).actions[0].due, '2026-12-19');
});

test('a past-due notice that asks for payment by a coming date keeps the coming date', () => {
  const text = 'PAST DUE NOTICE\nThis account is past due.\nTo keep this account out of collections, pay the full balance on or before December 19.';
  assert.equal(inferYears({ actions: [{ title: 'Pay balance', due: '2024-12-19', type: 'payment' }] }, text, new Date(2026, 11, 4)).actions[0].due, '2026-12-19');
});
