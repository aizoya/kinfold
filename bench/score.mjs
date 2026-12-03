// Scores model readings of bench/letters.json against the answer key, before and after Kinfold's code checks.
// No imports on purpose: the same file runs in Node and in the browser. Pass in src/logic.js as `L`.

const lc = (s) => String(s || '').toLowerCase();

/** Match the reading's actions to the answer key: each key task takes the action whose title holds most of its words. */
function match(actions, tasks) {
  const pairs = [];
  tasks.forEach((t, ti) => actions.forEach((a, ai) => {
    const hits = t.keys.filter((k) => lc(a.title).includes(k)).length;
    if (hits) pairs.push({ ti, ai, hits });
  }));
  pairs.sort((x, y) => y.hits - x.hits);
  const byTask = new Map(); const used = new Set();
  for (const p of pairs) if (!byTask.has(p.ti) && !used.has(p.ai)) { byTask.set(p.ti, p.ai); used.add(p.ai); }
  return byTask;
}

function judge(letter, actions, L) {
  const byTask = match(actions, letter.tasks);
  const taskOf = new Map([...byTask].map(([ti, ai]) => [ai, ti]));
  const out = { proposed: 0, correct: 0, wrong: 0, invented: 0, wrongYear: 0, onNoDeadlineTask: 0, unkeyed: 0, missed: 0, dueTasks: 0, perTask: [] };
  actions.forEach((a, ai) => {
    if (!a.due) return;
    const ti = taskOf.get(ai);
    const t = ti === undefined ? null : letter.tasks[ti];
    if (t && t.due === 'any') return; // no right answer for this task's date: not scored
    out.proposed += 1;
    if (!L.dateAppearsIn(letter.text, a.due)) out.invented += 1;
    if (!t) { out.unkeyed += 1; out.wrong += 1; return; }
    if (t.due === null) { out.onNoDeadlineTask += 1; out.wrong += 1; return; }
    if (a.due === t.due) out.correct += 1;
    else { out.wrong += 1; if (a.due.slice(5) === t.due.slice(5)) out.wrongYear += 1; }
  });
  letter.tasks.forEach((t, ti) => {
    if (!t.due || t.due === 'any') return;
    out.dueTasks += 1;
    const ai = byTask.get(ti);
    const got = ai === undefined ? null : actions[ai].due;
    out.perTask.push({ key: t.keys[0], truth: t.due, got, required: t.required, found: ai !== undefined });
    if (got !== t.due) out.missed += 1;
  });
  return out;
}

/** outputs: { [letterId]: rawModelJson | null } */
export function scoreAll(letters, outputs, L) {
  const stages = { model: [], checked: [] };
  const rows = [];
  let unreadable = 0;
  for (const letter of letters) {
    const raw = outputs[letter.id];
    if (!raw) { unreadable += 1; continue; }
    const model = L.normalizeReading(raw, 'bench');
    const checked = L.deadlinesFromLetter(L.tieDatesToTasks(L.verifyDates(model, letter.text), letter.text), letter.text);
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
