import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attachDeadlineSources, checkPastedDeadlines, completionPatch, deadlineWarnings, locateDeadlineSource,
  normalizeReading, toFamilyTask, toSuggestions,
} from '../src/logic.js';
import { SAMPLES } from '../src/samples.js';

const T = new Date(2026, 11, 3, 12);
const portal = SAMPLES.find((s) => s.id === 'portal').text;
const bill = SAMPLES.find((s) => s.id === 'bill').text;
const eob = SAMPLES.find((s) => s.id === 'eob').text;

test('each extracted deadline keeps the source sentence and its place in the letter', () => {
  const reading = attachDeadlineSources(toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'Follow-up needed.',
    actions: [
      { title: 'Schedule follow-up visit', due: null, type: 'appointment' },
      { title: 'Get fasting blood test', due: null, type: 'other' },
    ],
  }), portal, T)), portal);
  const visit = reading.actions.find((a) => /follow-up/i.test(a.title));
  assert.equal(visit.suggested, '2026-12-12');
  assert.match(visit.sourceSentence, /December 12/);
  assert.equal(portal.slice(visit.sourceStart, visit.sourceEnd), visit.sourceSentence);
  const located = locateDeadlineSource(portal, '2026-12-12', visit);
  assert.equal(located.sentence, visit.sourceSentence);
});

test('a bill deadline is linked to the pay-by sentence, not the statement date', () => {
  const reading = attachDeadlineSources(toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'Pay the bill.',
    actions: [{ title: 'Pay the X-ray bill', due: null, type: 'payment' }],
  }), bill, T)), bill);
  const pay = reading.actions[0];
  assert.equal(pay.suggested, '2026-12-15');
  assert.match(pay.sourceSentence, /12\/15\/2026/);
  assert.equal(bill.slice(pay.sourceStart, pay.sourceEnd), pay.sourceSentence);
});

test('no extracted deadline raises a warning so a caregiver does not assume none exists', () => {
  const reading = toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'This is not a bill.',
    actions: [{ title: 'Call member services', due: null, type: 'call' }],
  }), eob, T));
  const warnings = deadlineWarnings(reading, eob);
  assert.equal(warnings.noneFound, true);
  assert.equal(reading.actions[0].suggested ?? null, null);
});

test('low confidence is flagged for photos, inferred years, and untied letter dates', () => {
  const photo = deadlineWarnings({ actions: [{ title: 'Pay bill', suggested: '2026-12-15', dateCheck: 'photo' }] }, '', { photo: true });
  assert.equal(photo.low, true);
  assert.equal(photo.photo, true);
  const yearless = 'Please pick it up by December 4.';
  const inferred = toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'Pickup.',
    actions: [{ title: 'Pick up refill', due: '2024-12-04', type: 'refill' }],
  }), yearless, T));
  const yearWarn = deadlineWarnings(inferred, yearless);
  assert.equal(inferred.actions[0].dateFix, 'year');
  assert.equal(yearWarn.low, true);
  const mixed = toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'Two tasks.',
    actions: [
      { title: 'Schedule follow-up visit', due: null, type: 'appointment' },
      { title: 'Get fasting blood test', due: null, type: 'other' },
    ],
  }), portal, T));
  const mixedWarn = deadlineWarnings(mixed, portal);
  assert.equal(mixed.actions.some((a) => a.suggested), true);
  assert.equal(mixed.actions.some((a) => !a.suggested), true);
  assert.equal(mixedWarn.untied, true);
  assert.equal(mixedWarn.low, true);
});

test('family completion records who confirmed the task and when, and still needs a name', () => {
  const when = new Date('2027-01-01T20:30:00Z');
  assert.equal(completionPatch(true, ''), null);
  assert.deepEqual(completionPatch(true, 'Ana 2', when), { done: true, doneBy: 'Ana', doneAt: '2027-01-01T20:30:00.000Z' });
  assert.deepEqual(completionPatch(false, 'Luis', when), { done: false, doneBy: '', doneAt: null });
});

test('source sentences and letter text never enter the shared family task shape', () => {
  const task = toFamilyTask({
    title: 'Schedule follow-up visit',
    due: '2026-12-12',
    type: 'appointment',
    sourceSentence: 'Please call by December 12 so we can hold a February spot.',
    letterText: portal,
  }, 'Ana');
  assert.deepEqual(Object.keys(task).sort(), ['done', 'due', 'owner', 'title', 'type']);
  assert.equal(JSON.stringify(task).includes('December 12'), false);
});

test('caregiver date confirmation is unchanged: suggestions start with no deadline', () => {
  const reading = toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'Call.',
    actions: [{ title: 'Schedule follow-up visit', due: '2026-12-12', type: 'appointment' }],
  }), portal, T));
  assert.equal(reading.actions[0].due, null);
  assert.equal(reading.actions[0].suggested, '2026-12-12');
});

test('a relative deadline is counted from the notice date and stays a suggestion', () => {
  const text = 'Fictional Medicaid office\nNotice date: January 6, 2027\nReturn the signed Extra Help worksheet within 30 days of this notice.';
  const reading = toSuggestions(checkPastedDeadlines(normalizeReading({
    summary: 'Return the worksheet.',
    actions: [{ title: 'Return the signed Extra Help worksheet', due: null, type: 'form' }],
  }), text, new Date('2027-01-01T12:00:00Z')));
  assert.equal(reading.actions[0].due, null);
  assert.equal(reading.actions[0].suggested, '2027-02-05');
});

test('a negated relative deadline is not suggested', () => {
  const text = 'Notice date: January 15, 2027\nYou do not need to return the Extra Help worksheet within 30 days of this notice.';
  const reading = checkPastedDeadlines(normalizeReading({
    summary: 'No action.',
    actions: [{ title: 'Return the Extra Help worksheet', due: '2027-02-14', type: 'form' }],
  }), text, new Date('2027-01-01T12:00:00Z'));
  assert.equal(reading.actions[0].due, null);
});

test('pasted-letter date checks stay local: no cloud model call is added for parsing', async () => {
  const fs = await import('node:fs');
  const recall = fs.readFileSync(new URL('../src/deadline-recall.js', import.meta.url), 'utf8');
  const logic = fs.readFileSync(new URL('../src/logic.js', import.meta.url), 'utf8');
  assert.equal(/generateContent|fetch\(|ONLY_IN_CLOUD/.test(recall), false);
  assert.equal(/generateContent|fetch\(/.test(logic), false);
});
