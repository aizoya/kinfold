// Held-out letters: new wording the code checks were NOT tuned on (written after the first run on Dec 3).
// Fictional, like letters.json. Run: node bench/make-heldout.mjs  -> bench/heldout.json
import { writeFileSync } from 'node:fs';

let seed = 4242;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const EN_M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ES_M = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const iso = (d) => d.toISOString().slice(0, 10);
const add = (d, n) => new Date(d.getTime() + n * 86400000);
const en = (d, s) => (s === 'short' ? `${EN_M[d.getUTCMonth()].slice(0, 3)}. ${d.getUTCDate()}` : s === 'num' ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}` : s === 'noyear' ? `${EN_M[d.getUTCMonth()]} ${d.getUTCDate()}` : `${EN_M[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`);
const es = (d, s) => (s === 'num' ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}` : s === 'noyear' ? `${d.getUTCDate()} de ${ES_M[d.getUTCMonth()]}` : `${d.getUTCDate()} de ${ES_M[d.getUTCMonth()]} de ${d.getUTCFullYear()}`);
const PEOPLE = ['Agnes Moreau', 'Victor Salas', 'Ruth Okafor', 'Ernesto Vidal', 'Helen Park', 'Tomas Reyes'];
const LABS = ['Valley Lab Services', 'Crestline Diagnostics', 'Pine Ridge Lab'];
const AGENCY = ['Comfort Home Health', 'Willow Home Care', 'Bright Steps Nursing'];
const T = (keys, due, required = true) => ({ keys, due, required });

const EN = [
  (b, s) => { const d = add(b, 8 + Math.floor(rnd() * 6)); const appt = add(d, 10);
    return { kind: 'other', text: `Lab order for ${pick(PEOPLE)}\nYour doctor ordered fasting blood work before your next visit.\nPlease have your blood drawn at ${pick(LABS)} no later than ${en(d, s)}. Do not eat after midnight the night before.\nYour next appointment is ${en(appt, s)} at 11:00 AM.`,
      tasks: [T(['blood', 'lab', 'draw', 'fasting'], iso(d)), T(['attend', 'appointment', 'visit'], iso(appt), false)] }; },
  (b, s) => { const d = add(b, 3 + Math.floor(rnd() * 5));
    return { kind: 'appointment', text: `${pick(AGENCY)}\nA nurse will visit ${pick(PEOPLE)} at home on ${en(d, s)} between 9 and 11 AM to check the wound dressing.\nAn adult must be at home to let the nurse in. To reschedule, call (555) 013-8802 at least one day ahead.`,
      tasks: [T(['nurse', 'home', 'visit', 'be ', 'enfermer'], iso(d)), T(['reschedul', 'call'], 'any', false)] }; },
  (b, s) => { const d = add(b, 10 + Math.floor(rnd() * 8)); const amt = 40 + Math.floor(rnd() * 300);
    return { kind: 'bill', text: `PAST DUE NOTICE\nPatient: ${pick(PEOPLE)}\nThis account is past due. Balance: $${amt}.00\nTo keep this account out of collections, pay the full balance on or before ${en(d, s)}.\nPayment plans are available; call (555) 016-2004.`,
      tasks: [T(['pay', 'balance', 'payment', 'bill'], iso(d)), T(['plan', 'call'], 'any', false)] }; },
  (b, s) => { const d = add(b, 20 + Math.floor(rnd() * 10)); const end = add(d, 31);
    return { kind: 'insurance', text: `Medi-Cal Renewal Notice\nBeneficiary: ${pick(PEOPLE)}\nIt is time to renew your coverage. Sign and return the enclosed renewal form by ${en(d, s)}.\nIf we do not receive it, your coverage may end on ${en(end, s)}.`,
      tasks: [T(['renew', 'form', 'return', 'sign', 'send', 'mail'], iso(d))] }; },
];
const ES = [
  (b, s) => { const d = add(b, 6 + Math.floor(rnd() * 6));
    return { kind: 'appointment', text: `${pick(LABS)}\nHola ${pick(PEOPLE)}:\nSu cita para análisis de sangre es el ${es(d, s)} a las 8:00 a. m.\nVenga en ayunas: no coma nada después de la medianoche.`,
      tasks: [T(['blood', 'lab', 'sangre', 'análisis', 'analisis', 'attend', 'appointment', 'cita', 'test'], iso(d))] }; },
  (b, s) => { const d = add(b, 18 + Math.floor(rnd() * 8));
    return { kind: 'insurance', text: `Aviso de renovación de Medi-Cal\nBeneficiario: ${pick(PEOPLE)}\nEs hora de renovar su cobertura. Firme y envíe el formulario de renovación a más tardar el ${es(d, s)}.\nSi no lo recibimos, su cobertura podría terminar.`,
      tasks: [T(['renew', 'renov', 'form', 'formulario', 'send', 'sign', 'envi', 'firm', 'return'], iso(d))] }; },
];
const bases = [new Date(Date.UTC(2026, 11, 2)), new Date(Date.UTC(2026, 11, 5)), new Date(Date.UTC(2026, 11, 9)), new Date(Date.UTC(2026, 11, 12))];
const enStyles = ['noyear', 'num', 'long', 'short'];
const esStyles = ['noyear', 'long', 'num', 'noyear'];
const letters = [];
EN.forEach((tpl, ti) => bases.forEach((b, bi) => letters.push({ id: `hen-${ti + 1}-${bi + 1}`, lang: 'en', style: enStyles[bi], ...tpl(b, enStyles[bi]) })));
ES.forEach((tpl, ti) => bases.forEach((b, bi) => letters.push({ id: `hes-${ti + 1}-${bi + 1}`, lang: 'es', style: esStyles[bi], ...tpl(b, esStyles[bi]) })));
writeFileSync(new URL('./heldout.json', import.meta.url), JSON.stringify(letters, null, 1));
console.log(`${letters.length} held-out fictional letters`);
