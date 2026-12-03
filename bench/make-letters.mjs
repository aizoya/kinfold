// Kinfold date benchmark, v1: fictional health letters with a known answer key.
// Every name, clinic, drug, amount and number here is made up. Run: node bench/make-letters.mjs
// Writes bench/letters.json. Same seed, same letters.
import { writeFileSync } from 'node:fs';

let seed = 20261203;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const EN_M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ES_M = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const iso = (d) => d.toISOString().slice(0, 10);
const add = (d, n) => new Date(d.getTime() + n * 86400000);
// Formats a date the way real letters do; the style rotates so the checker sees every format it claims to read.
function en(d, style) {
  const m = d.getUTCMonth(); const day = d.getUTCDate(); const y = d.getUTCFullYear();
  if (style === 'short') return `${EN_M[m].slice(0, 3)} ${day}`;
  if (style === 'num') return `${m + 1}/${day}/${y}`;
  if (style === 'noyear') return `${EN_M[m]} ${day}`;
  return `${EN_M[m]} ${day}, ${y}`;
}
function es(d, style) {
  const m = d.getUTCMonth(); const day = d.getUTCDate(); const y = d.getUTCFullYear();
  if (style === 'num') return `${m + 1}/${day}/${y}`;
  if (style === 'noyear') return `${day} de ${ES_M[m]}`;
  return `${day} de ${ES_M[m]} de ${y}`;
}

const PEOPLE = ['Rosa Delgado', 'Walter Kim', 'Eleanor Price', 'Manuel Ortega', 'Joan Whitfield', 'Harold Baptiste', 'Lucia Ferreira', 'Dorothy Nash'];
const DOCS = ['Dr. Amara Lin', 'Dr. Paul Greaves', 'Dr. Sofia Marquez', 'Dr. Ken Abiola'];
const CLINICS = ['Lakeside Family Medicine', 'Bayview Heart Clinic', 'Northgate Primary Care', 'Cedar Hill Medical Group'];
const PHARM = ['Harbor Pharmacy', 'Maple Street Pharmacy', 'Sunrise Drug', 'Corner Rx'];
const DRUGS = ['lisinopril 10 mg', 'metformin 500 mg', 'atorvastatin 20 mg', 'levothyroxine 50 mcg', 'donepezil 5 mg'];
const PLANS = ['Golden Years Advantage', 'Evergreen Senior Plan', 'Bright Path Medicare'];

// A task in the answer key: words that identify it (English and Spanish), its due date or null, and whether
// a reading must include it. due 'any' = no right answer for the date (not scored).
const T = (keys, due, required = true) => ({ keys, due, required });

const EN_TEMPLATES = [
  // 1 pharmacy pickup, letter date as a trap
  (base, s) => {
    const sent = base; const due = add(base, 6 + Math.floor(rnd() * 5));
    return { kind: 'prescription', text: `${en(sent, 'long')}\n\nHello ${pick(PEOPLE)},\nYour prescription for ${pick(DRUGS)} is ready at ${pick(PHARM)}.\nPlease pick it up by ${en(due, s)}. Prescriptions not picked up are returned to stock after that date.\nQuestions? Call us at (555) 014-2290.`,
      tasks: [T(['pick', 'prescription', 'refill', 'medic', 'pharmacy'], iso(due))] };
  },
  // 2 appointment plus intake forms, past visit as a trap
  (base, s) => {
    const past = add(base, -20 - Math.floor(rnd() * 10)); const appt = add(base, 12 + Math.floor(rnd() * 10)); const forms = add(appt, -3);
    return { kind: 'appointment', text: `Appointment reminder from ${pick(CLINICS)}\n\n${pick(PEOPLE)} has an appointment with ${pick(DOCS)} on ${en(appt, s)} at 10:30 AM.\nPlease complete the new-patient intake forms in the portal before ${en(forms, s)}.\nYour last visit was on ${en(past, s)}.\nBring your insurance card and a list of your medicines.`,
      tasks: [T(['appointment', 'attend', 'visit', 'cita', 'go to'], iso(appt)), T(['form', 'intake', 'formulario'], iso(forms)), T(['bring', 'card', 'list', 'insurance'], 'any', false)] };
  },
  // 3 medical bill with statement date and claim date
  (base, s) => {
    const stmt = base; const claim = add(base, -15); const due = add(base, 21 + Math.floor(rnd() * 7));
    const amt = (100 + Math.floor(rnd() * 400)) + '.' + String(Math.floor(rnd() * 99)).padStart(2, '0');
    return { kind: 'bill', text: `${pick(CLINICS)} - Patient Statement\nStatement date: ${en(stmt, s)}\nPatient: ${pick(PEOPLE)}\nYour insurance processed this claim on ${en(claim, s)}.\nAmount you owe: $${amt}\nPayment due by ${en(due, s)}.\nIf you have questions about this bill, call our billing office at (555) 017-4410.`,
      tasks: [T(['pay', 'bill', 'payment', 'pagar', 'balance'], iso(due)), T(['call', 'billing', 'question'], 'any', false)] };
  },
  // 4 insurance EOB with appeal window
  (base, s) => {
    const svc = add(base, -30); const appeal = add(base, 60);
    return { kind: 'insurance', text: `${pick(PLANS)}\nExplanation of Benefits - THIS IS NOT A BILL\nMember: ${pick(PEOPLE)}\nDate of service: ${en(svc, s)}\nProvider: ${pick(CLINICS)}\nYour provider may bill you up to $80.00 for this service.\nIf you disagree with this decision, you may file an appeal. Your appeal must reach us by ${en(appeal, s)}.`,
      tasks: [T(['appeal', 'disagree', 'apelaci'], iso(appeal), false), T(['pay', 'bill'], null, false)] };
  },
  // 5 portal message: call by a date, plus a NEGATED payment date
  (base, s) => {
    const call = add(base, 7 + Math.floor(rnd() * 5)); const neg = add(base, 14);
    return { kind: 'portal_message', text: `Message from ${pick(DOCS)}'s office\n\nHi, your lab results from last week are in your portal.\nPlease call the clinic by ${en(call, s)} to schedule your follow-up visit.\nYou do not need to pay the lab bill by ${en(neg, s)}; your insurance is still reviewing it.`,
      tasks: [T(['call', 'follow', 'schedul', 'clinic', 'llam'], iso(call)), T(['pay', 'lab bill'], null, false)] };
  },
  // 6 release form to return, review start date as a trap
  (base, s) => {
    const started = add(base, -5); const due = add(base, 10 + Math.floor(rnd() * 6));
    return { kind: 'insurance', text: `${pick(PLANS)} - Coverage Review\nMember: ${pick(PEOPLE)}\nWe started reviewing a request for home health services on ${en(started, s)}.\nTo continue, we need the signed medical release form returned by ${en(due, s)}.\nYou can mail it or upload it in the member portal.`,
      tasks: [T(['form', 'release', 'return', 'sign', 'send', 'upload', 'mail'], iso(due))] };
  },
  // 7 two tasks, two dates
  (base, s) => {
    const mam = add(base, 9 + Math.floor(rnd() * 6)); const glasses = add(base, 4 + Math.floor(rnd() * 3));
    return { kind: 'appointment', text: `Hello ${pick(PEOPLE)},\nYour screening mammogram is scheduled for ${en(mam, s)} at 9:00 AM at ${pick(CLINICS)}.\nYour new glasses are ready at the optical shop. Please pick them up by ${en(glasses, s)}.\nThank you.`,
      tasks: [T(['mammogram', 'screening', 'mamograf'], iso(mam)), T(['glasses', 'optical', 'lentes', 'gafas'], iso(glasses))] };
  },
  // 8 numeric dates
  (base) => {
    const appt = add(base, 15); const confirm = add(base, 11);
    return { kind: 'appointment', text: `APPOINTMENT NOTICE\nPatient: ${pick(PEOPLE)}\nAppt: ${en(appt, 'num')} 2:15 PM with ${pick(DOCS)}\nCopay due at time of visit.\nPlease confirm by calling (555) 012-7781 by ${en(confirm, 'num')}.`,
      tasks: [T(['appointment', 'appt', 'attend', 'visit', 'cita'], iso(appt)), T(['confirm', 'confirmar'], iso(confirm)), T(['copay'], 'any', false)] };
  },
  // 9 no deadline at all, only the letter date
  (base, s) => ({ kind: 'appointment', text: `${en(base, s === 'num' ? 'long' : s)}\n\nDear ${pick(PEOPLE)},\nOur records show you are due for your annual wellness visit.\nPlease call ${pick(CLINICS)} at (555) 019-3301 to schedule at a time that works for you.\nWe look forward to seeing you.`,
    tasks: [T(['call', 'schedul', 'wellness', 'visit', 'llam'], null)] }),
  // 10 plan notice: deadline plus a start date that is not a task
  (base) => {
    const end = new Date(Date.UTC(2026, 11, 7)); const start = new Date(Date.UTC(2027, 0, 1));
    return { kind: 'insurance', text: `${pick(PLANS)} - Annual Notice of Changes\nMember: ${pick(PEOPLE)}\nYour plan's monthly premium will change starting ${en(start, 'long')}.\nReview the changes and compare plans. To switch plans, enroll before open enrollment ends on ${en(end, 'long')}.\nIf you do nothing, you will stay in your current plan.`,
      tasks: [T(['review', 'compare', 'enroll', 'switch', 'plan'], iso(end), false)] };
  },
];

const ES_TEMPLATES = [
  (base, s) => { const due = add(base, 7);
    return { kind: 'prescription', text: `${es(base, 'long')}\n\nHola ${pick(PEOPLE)}:\nSu receta de ${pick(DRUGS)} está lista en ${pick(PHARM)}.\nPor favor recójala antes del ${es(due, s)}. Después de esa fecha la devolvemos al inventario.\n¿Preguntas? Llame al (555) 014-2290.`,
      tasks: [T(['pick', 'recog', 'receta', 'prescription', 'medic', 'refill'], iso(due))] }; },
  (base, s) => { const appt = add(base, 14); const forms = add(appt, -4);
    return { kind: 'appointment', text: `Recordatorio de cita - ${pick(CLINICS)}\n\n${pick(PEOPLE)} tiene una cita con ${pick(DOCS)} el ${es(appt, s)} a las 10:30 a. m.\nPor favor llene los formularios de admisión en el portal antes del ${es(forms, s)}.\nTraiga su tarjeta del seguro.`,
      tasks: [T(['appointment', 'cita', 'attend', 'visit', 'asist'], iso(appt)), T(['form', 'formulario', 'admis', 'intake'], iso(forms)), T(['bring', 'card', 'tarjeta', 'traiga'], 'any', false)] }; },
  (base, s) => { const due = add(base, 25); const claim = add(base, -12);
    return { kind: 'bill', text: `${pick(CLINICS)} - Estado de cuenta\nFecha del estado de cuenta: ${es(base, s)}\nPaciente: ${pick(PEOPLE)}\nSu seguro procesó este reclamo el ${es(claim, s)}.\nSaldo a pagar: $212.40\nFecha límite de pago: ${es(due, s)}.`,
      tasks: [T(['pay', 'pag', 'bill', 'balance', 'saldo', 'factura'], iso(due))] }; },
  (base, s) => { const call = add(base, 9); const neg = add(base, 16);
    return { kind: 'portal_message', text: `Mensaje de la oficina de ${pick(DOCS)}\n\nSus resultados de laboratorio ya están en el portal.\nPor favor llame a la clínica antes del ${es(call, s)} para programar su cita de seguimiento.\nNo tiene que pagar la factura del laboratorio antes del ${es(neg, s)}; su seguro todavía la está revisando.`,
      tasks: [T(['call', 'llam', 'follow', 'seguimiento', 'schedul', 'program'], iso(call)), T(['pay', 'pag', 'lab'], null, false)] }; },
  (base) => ({ kind: 'appointment', text: `${es(base, 'long')}\n\nEstimado/a ${pick(PEOPLE)}:\nSegún nuestros registros, ya le toca su visita anual de bienestar.\nPor favor llame a ${pick(CLINICS)} al (555) 019-3301 para hacer una cita cuando le convenga.`,
    tasks: [T(['call', 'llam', 'schedul', 'cita', 'wellness', 'bienestar', 'visit'], null)] }),
];

const letters = [];
const bases = [new Date(Date.UTC(2026, 11, 1)), new Date(Date.UTC(2026, 11, 3)), new Date(Date.UTC(2026, 11, 8)), new Date(Date.UTC(2026, 11, 15))];
const enStyles = ['long', 'short', 'noyear', 'num'];
const esStyles = ['long', 'noyear', 'num', 'long'];
EN_TEMPLATES.forEach((tpl, ti) => bases.forEach((b, bi) => {
  const l = tpl(b, enStyles[bi]);
  letters.push({ id: `en-${String(ti + 1).padStart(2, '0')}-${bi + 1}`, lang: 'en', style: enStyles[bi], ...l });
}));
ES_TEMPLATES.forEach((tpl, ti) => bases.forEach((b, bi) => {
  const l = tpl(b, esStyles[bi]);
  letters.push({ id: `es-${String(ti + 1).padStart(2, '0')}-${bi + 1}`, lang: 'es', style: esStyles[bi], ...l });
}));
writeFileSync(new URL('./letters.json', import.meta.url), JSON.stringify(letters, null, 1));
console.log(`${letters.length} fictional letters written (${letters.filter((l) => l.lang === 'en').length} English, ${letters.filter((l) => l.lang === 'es').length} Spanish)`);
