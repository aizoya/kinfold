// Scores model readings of bench/letters.json against the answer key, before and after Kinfold's code checks.
// No imports on purpose: the same file runs in Node and in the browser. Pass in src/logic.js as `L`.

const lc = (s) => String(s || '').toLowerCase();

/** Which answer-key tasks an action is about: every task whose words appear in the action's title. */
const tasksHit = (a, tasks) => tasks.map((t, ti) => (t.keys.some((k) => lc(a.title).includes(k)) ? ti : -1)).filter((ti) => ti >= 0);

/**
 * Lenient on purpose: an action counts for a task when its title uses that task's words, and a date is
 * correct when it equals the due date of any task the action is about. Two actions about the same task
 * ("Call the clinic", "Schedule follow-up") can both be right.
 */
function judge(letter, actions, L) {
  const out = { proposed: 0, correct: 0, wrong: 0, invented: 0, wrongYear: 0, onNoDeadlineTask: 0, unkeyed: 0, missed: 0, dueTasks: 0, perTask: [] };
  actions.forEach((a) => {
    if (!a.due) return;
    const hit = tasksHit(a, letter.tasks).map((ti) => letter.tasks[ti]);
    if (hit.some((t) => t.due === 'any') && !hit.some((t) => t.due === a.due)) return; // no right answer here: not scored
    out.proposed += 1;
    if (!L.dateAppearsIn(letter.text, a.due)) out.invented += 1;
    if (!hit.length) { out.unkeyed += 1; out.wrong += 1; return; }
    if (hit.some((t) => t.due === a.due)) { out.correct += 1; return; }
    out.wrong += 1;
    if (hit.every((t) => t.due === null)) out.onNoDeadlineTask += 1;
    else if (hit.some((t) => t.due && t.due.slice(5) === a.due.slice(5))) out.wrongYear += 1;
  });
  letter.tasks.forEach((t, ti) => {
    if (!t.due || t.due === 'any') return;
    out.dueTasks += 1;
    const mine = actions.filter((a) => tasksHit(a, letter.tasks).includes(ti));
    const got = mine.some((a) => a.due === t.due) ? t.due : (mine.find((a) => a.due) || {}).due || null;
    out.perTask.push({ key: t.keys[0], truth: t.due, got, required: t.required, found: mine.length > 0 });
    if (got !== t.due) out.missed += 1;
  });
  return out;
}

/** outputs: { [letterId]: rawModelJson | null } */
export function scoreAll(letters, outputs, L, today = new Date(Date.UTC(2026, 11, 3, 12))) {
  const stages = { model: [], checked: [] };
  const rows = [];
  let unreadable = 0;
  for (const letter of letters) {
    const raw = outputs[letter.id];
    if (!raw) { unreadable += 1; continue; }
    const model = L.normalizeReading(raw, 'bench');
    const years = L.inferYears ? L.inferYears(model, letter.text, today) : model; // added Dec 3; older logic has no year step
    const checked = L.checkPastedDeadlines ? L.checkPastedDeadlines(model, letter.text, today) : L.deadlinesFromLetter(L.tieDatesToTasks(L.verifyDates(years, letter.text), letter.text), letter.text, today);
    const m = judge(letter, model.actions, L);
    const c = judge(letter, checked.actions, L);
    // a correct date the model had that the checks took away
    const removedGood = m.perTask.filter((p, i) => p.got === p.truth && c.perTask[i].got !== p.truth).length;
    const recovered = m.perTask.filter((p, i) => p.got !== p.truth && c.perTask[i].got === p.truth).length;
    stages.model.push(m); stages.checked.push(c);
    rows.push({ id: letter.id, lang: letter.lang, model: model.actions.map((a) => [a.title, a.due]), checked: checked.actions.map((a) => [a.title, a.due]), removedGood, recovered,
      modelWrong: m.wrong, checkedWrong: c.wrong, modelMissed: m.missed, checkedMissed: c.missed });
  }
  const sum = (arr, k) => arr.reduce((s, x) => s + x[k], 0);
  const total = (arr) => ({ proposed: sum(arr, 'proposed'), correct: sum(arr, 'correct'), wrong: sum(arr, 'wrong'), invented: sum(arr, 'invented'),
    wrongYear: sum(arr, 'wrongYear'), onNoDeadlineTask: sum(arr, 'onNoDeadlineTask'), unkeyed: sum(arr, 'unkeyed'), missed: sum(arr, 'missed'), dueTasks: sum(arr, 'dueTasks') });
  return {
    letters: letters.length, read: letters.length - unreadable, unreadable,
    model: total(stages.model), checked: total(stages.checked),
    validDatesRemoved: rows.reduce((s, r) => s + r.removedGood, 0),
    datesRecoveredFromLetter: rows.reduce((s, r) => s + r.recovered, 0),
    rows,
  };
}
