import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPastedDeadlines, normalizeReading, toSuggestions, toFamilyTask, dateAppearsIn } from '../src/logic.js';
import { literalDates } from '../src/deadline-recall.js';
const T=new Date(2026,11,3,12);
const a=(title,due=null,type='other')=>({title,due,type});
const run=(text,actions=[],today=T)=>checkPastedDeadlines(normalizeReading({summary:'Fictional sample.',actions}),text,today);
const dates=(r)=>r.actions.filter(x=>x.due).map(x=>[x.title,x.due]);
test('explicit scheduled appointment omitted by model is a suggestion, not an assigned family deadline',()=>{
  const r=run('Fictional clinic. Your next appointment is December 22, 2026 at 10 AM.\nPlease return the form by December 19, 2026.',[a('Return form',null,'form')]);
  assert.deepEqual(dates(r),[['Return form','2026-12-19'],['Attend appointment','2026-12-22']]);
  const suggestion=toSuggestions(r).actions[1];
  assert.equal(suggestion.due,null);assert.equal(suggestion.suggested,'2026-12-22');
  assert.deepEqual(toFamilyTask(suggestion),{title:'Attend appointment',due:null,type:'appointment',owner:'',done:false});
});
test('cross-language action equivalence is specific: payment label, clinic follow-up, negative lab bill',()=>{
  const text='Aviso ficticio. Fecha límite de pago: 26 de diciembre de 2026.\nPor favor llame a la clínica antes del 10 de diciembre de 2026 para programar su cita de seguimiento.\nNo pague el copago antes del 19 de diciembre de 2026.';
  const r=run(text,[a('Make payment',null,'payment'),a('Schedule follow-up appointment',null,'appointment'),a('Pay copay','2026-12-19','payment')]);
  assert.deepEqual(dates(r),[['Make payment','2026-12-26'],['Schedule follow-up appointment','2026-12-10']]);
});
test('a confirmed appointment and its earlier confirmation are distinct; do not date booking action',()=>{
  const r=run('Appointment notice\nAppt: 12/22/2026 9 AM.\nPlease confirm by calling (555) 011-1111 by 12/18/2026.',[a('Book appointment','2026-12-22','appointment'),a('Confirm appointment',null,'call')]);
  assert.deepEqual(dates(r),[['Confirm appointment','2026-12-18'],['Attend appointment','2026-12-22']]);
});
test('numeric locale ambiguity stays unset; explicit calendar order and unambiguous D/M are supported',()=>{
  assert.equal(literalDates('3/4/2027')[0].ambiguous,true);
  assert.deepEqual(dates(run('Pague la factura antes del 3/4/2027.',[a('Pay bill','2027-03-04','payment')])),[]);
  assert.deepEqual(dates(run('Pague la factura antes del 23/12/2026.',[a('Pay bill',null,'payment')])),[['Pay bill','2026-12-23']]);
  assert.equal(dateAppearsIn('Pague la factura antes del 23/12/2026.','2026-12-23'),true);
  assert.deepEqual(dates(run('Formato DD/MM/YYYY\nFecha límite de pago: 03/04/2027.',[a('Pay bill',null,'payment')])),[['Pay bill','2027-04-03']]);
});
test('yearless deadlines cannot invent a year without explicit document anchor or same-action model date',()=>{
  assert.deepEqual(dates(run('Your next appointment is January 4 at 9 AM.')),[]);
  assert.deepEqual(dates(run('Letter date: December 15, 2026\nYour next appointment is January 4 at 9 AM.')), [['Attend appointment','2027-01-04']]);
  assert.deepEqual(dates(run('Pay the full balance on or before Dec 19.\nContact us at (555) 016-2004.',[a('Pay balance',null,'payment')])),[]);
});
test('negated, cancelled, hypothetical, historical and non-obligation mentions are not dated',()=>{
  for(const text of [
    'Your appointment is cancelled for December 23, 2026.',
    'If you decide to book an appointment, call by December 23, 2026.',
    'Your appointment is provisional on December 23, 2026.',
    'Your previous appointment was on December 23, 2026.',
    'The appointment record was reviewed by December 23, 2026.',
    'No se requiere una cita antes del 23 de diciembre de 2026.',
    'No pague la factura antes del 23 de diciembre de 2026.',
  ])assert.deepEqual(dates(run(text,[a('Attend appointment','2026-12-23','appointment'),a('Pay bill','2026-12-23','payment')])),[],text);
});
test('date belongs to same clause and action, not a nearby receipt or another bill',()=>{
  const r=run('Payment due: $50. Receipt issued December 23, 2026.\nPlease pay the clinic bill by December 19, 2026, but the lab bill is on hold.',[a('Pay lab bill','2026-12-19','payment')]);
  assert.deepEqual(dates(r),[]);
});
test('adjacent explicit pickup noun, not ambiguous pronoun antecedents',()=>{
  assert.deepEqual(dates(run('Your glasses are ready. Please pick them up by December 6, 2026.')), [['Pick up glasses','2026-12-06']]);
  assert.deepEqual(dates(run('Your glasses and prescription are ready. Please pick them up by December 6, 2026.')),[]);
});
test('ambiguous multiple dates stay unset for missing action; no two deadlines merged to generic task',()=>{
  assert.deepEqual(dates(run('Your appointment is on December 20, 2026 or December 21, 2026.')),[]);
  assert.deepEqual(dates(run('Your appointment is on December 20, 2026.\nYour next appointment is December 21, 2026.')),[]);
});
test('optional appeal wording is not an unconditional task and direct cutoff is respected',()=>{
  const r=run('If you disagree, you may file an appeal. Your appeal must reach us by January 30, 2027.',[a('File appeal',null,'form')]);
  assert.deepEqual(dates(r),[['File appeal (if desired)','2027-01-30']]);
});
test('blood draw completion is not presented as merely booking an appointment',()=>{
  const r=run('Please have your blood drawn at a fictional laboratory no later than December 22, 2026.',[a('Schedule blood draw',null,'appointment')]);
  assert.deepEqual(dates(r),[['Complete blood draw','2026-12-22']]);
});
test('Spanish date negation does not remove the distinct immediate affirmative action',()=>{
  const r=run('No pague la factura antes del 20 de diciembre de 2026. Por favor envíe el formulario de renovación a más tardar el 23 de diciembre de 2026.',[a('Pay bill','2026-12-20','payment'),a('Return renewal form',null,'form')]);
  assert.deepEqual(dates(r),[['Return renewal form','2026-12-23']]);
});
