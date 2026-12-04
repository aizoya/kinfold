// Score saved model readings: node bench/run-score.mjs bench/results/device-2026-12-03.json
import { readFileSync } from 'node:fs';
import { scoreAll } from './score.mjs';

const logicArg = process.argv.find((a) => a.startsWith('--logic='));
const L = await import(logicArg ? new URL(logicArg.slice(8), `file://${process.cwd()}/`).href : '../src/logic.js');
const setArg = process.argv.find((a) => a.startsWith('--letters='));
const letters = JSON.parse(readFileSync(new URL(setArg ? `./${setArg.slice(10)}.json` : './letters.json', import.meta.url)));
const file = process.argv.slice(2).find((a) => !a.startsWith('--')) || new URL('./results/device-2026-12-03.json', import.meta.url);
const run = JSON.parse(readFileSync(file));
const r = scoreAll(letters, run.outputs, L);
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
console.log(`${run.model}, ${run.date}: ${r.read} of ${r.letters} letters read`);
for (const [name, s] of [['Model alone', r.model], ['After Kinfold code checks', r.checked]]) {
  console.log(`\n${name}`);
  console.log(`  dates proposed (scored): ${s.proposed}`);
  console.log(`  correct: ${s.correct} (${pct(s.correct, s.proposed)} of proposed)`);
  console.log(`  wrong: ${s.wrong}  [wrong year only: ${s.wrongYear}; on a task with no deadline: ${s.onNoDeadlineTask}; on a task not in the key: ${s.unkeyed}]`);
  console.log(`  invented (not in the letter at all): ${s.invented}`);
  console.log(`  true deadlines found: ${s.dueTasks - s.missed} of ${s.dueTasks}`);
}
console.log(`\nCorrect model dates the checks removed: ${r.validDatesRemoved}`);
console.log(`Missing dates the checks filled from the letter correctly: ${r.datesRecoveredFromLetter}`);
if (process.argv.includes('--rows')) for (const row of r.rows) if (row.modelWrong || row.checkedWrong || row.removedGood || row.recovered) console.log(JSON.stringify(row));
