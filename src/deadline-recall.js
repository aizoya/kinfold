// Conservative, local action/date linking for pasted letters. No network or model.
// Date recognition and action linking are separate; cross-sentence inference is
// deliberately limited to an adjacent, unambiguous pickup antecedent.
const EN = ['jan(?:uary)?','feb(?:ruary)?','mar(?:ch)?','apr(?:il)?','may','jun(?:e)?','jul(?:y)?','aug(?:ust)?','sep(?:t(?:ember)?)?','oct(?:ober)?','nov(?:ember)?','dec(?:ember)?'];
const ES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const flat = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const DAY = 86400000;
const iso = (y,m,d) => {
  if (!Number.isInteger(y) || y < 1900 || y > 2099) return null;
  const s = `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  const dt = new Date(s+'T12:00:00Z');
  return Number.isFinite(dt.getTime()) && dt.toISOString().slice(0,10)===s ? s : null;
};
const dated = (d) => Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
const epoch = (s) => Date.parse(s+'T00:00:00Z');
const near = (s,t,lo,hi) => {const n=(epoch(s)-t)/DAY; return n>=lo&&n<=hi;};
const knownNumericOrder = (text) => {
  const t=flat(text); const us=/\bmm[/-]dd[/-]yyyy\b/.test(t), dm=/\bdd[/-]mm[/-](?:yyyy|aaaa)\b/.test(t);
  return us!==dm ? (us?'mdy':'dmy') : null;
};

/** Literal calendar mentions, with local ambiguity explicitly preserved. */
export function literalDates(text, order = null, todayYear = new Date().getFullYear()) {
  const t=flat(text), out=[];
  const add=(m,d,y,x,ambiguous=false,alternate=null)=>{
    m=Number(m); d=Number(d); y=y?Number(y):null;
    if (m<1||m>12||d<1||d>31 || (y && !iso(y,m,d))) return;
    if (out.some(o=>x.index<o.end && x.index+x[0].length>o.index)) return;
    out.push({m,d,y,index:x.index,end:x.index+x[0].length,ambiguous,alternate});
  };
  for(const x of t.matchAll(/(?<![\d/.-])(19\d\d|20\d\d)([-/])(\d{1,2})\2(\d{1,2})(?![\d/-]|\.\d)/g)) add(x[3],x[4],x[1],x);
  for(let i=0;i<12;i++){
    const en=new RegExp(`\\b${EN[i]}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s+(19\\d\\d|20\\d\\d)(?!\\d))?`,'g');
    for(const x of t.matchAll(en)) add(i+1,x[1],x[2],x);
    const es=new RegExp(`(?<!\\d)(\\d{1,2})\\s+de\\s+${ES[i]}\\b(?:\\s+del?\\s+(19\\d\\d|20\\d\\d)(?!\\d))?`,'g');
    for(const x of t.matchAll(es)) add(i+1,x[1],x[2],x);
  }
  for(const x of t.matchAll(/(?<![\d./-])(\d{1,2})\/(\d{1,2})(?:\/(19\d\d|20\d\d|\d{2}))?(?![\d/-]|\.\d)/g)){
    const a=Number(x[1]), b=Number(x[2]);
    let y=x[3]?.length===4?x[3]:null;
    // Two-digit years follow the existing narrow near-today rule; otherwise
    // abstain. Numeric day/month order is not guessed from the language.
    if(x[3]?.length===2){const yy=2000+Number(x[3]);if(Math.abs(yy-todayYear)>2)continue;y=String(yy);}
    if(order==='mdy') add(a,b,y,x);
    else if(order==='dmy') add(b,a,y,x);
    else if(a>12 && b<=12) add(b,a,y,x);
    else if(b>12 && a<=12 || a===b) add(a,b,y,x);
    else if(a<=12 && b<=12) add(a,b,y,x,true,[b,a]);
  }
  return out.sort((a,b)=>a.index-b.index);
}

function spans(text){
  const result=[];
  for(const line of String(text).split(/\n+|;|,\s*(?:but|pero|while|mientras)\s+/i)){
    let start=0;
    for(const mark of line.matchAll(/[.!?]\s+/g)){
      if(mark[0][0]==='.'&&/\b(?:dr|dra|mr|mrs|ms|sr|sra|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|a|p|m)\.$/i.test(line.slice(0,mark.index+1)))continue;
      result.push(line.slice(start,mark.index+1).trim());start=mark.index+mark[0].length;
    }
    result.push(line.slice(start).trim());
  }
  return result.filter(Boolean);
}
const hardUnsafe = (s) => {
  const t=flat(s).replace(/\b(?:no later than|no mas tarde(?: del?)?|no later)\b/g,'');
  return /\b(?:not|never|don't|do not|does not|no necesita|no tiene que|no debe|no hace falta|no es necesario|no se requiere|no deadline|sin fecha limite|no hay plazo|no payment required|sin obligacion|no (?:pague|pagar|llame|llamar|envie|enviar|firme|asista|recoja|recoger|retire|presente|devuelva|confirme|complete|llene)|cancel(?:led|ed|ation|ado|ada)|anulad[oa]|tentative|tentativ[oa]|provisional|postponed|pospuest[oa]|rescheduled from|previous|last visit|last appointment|prior visit|was reviewed|was processed|was paid|already (?:paid|completed|submitted)|ya (?:pago|pagado|envio|enviado|completo)|pagad[oa]|was cancelled|fecha de nacimiento|date of birth|dob)\b/.test(t)
    || /\b(?:if|unless|si)\b/.test(t) || /\b(?:might|could|may be|podria|tal vez|quizas)\b/.test(t);
};
const cue = /\b(?:by|before|no later than|on or before|due|deadline|must (?:reach|be received)|within \d+ days|antes del?|a mas tardar|no mas tarde|para el|vence|fecha limite|plazo|dentro de \d+ dias)\b/;
const titleKind=(a)=>{
  const t=flat(a.title);
  if(/\b(?:confirm|confirmar|confirme)\b/.test(t)&&!/\b(?:payment|receipt|pago|recibo)\b/.test(t))return 'confirm';
  if(/\b(?:appeal|apelacion|apelar|disagree)\b/.test(t))return 'appeal';
  if(/\b(?:enroll|switch|inscrib\w*|cambiar)\b/.test(t))return 'enroll';
  if(/\b(?:pick up|recog\w*|recoj\w*|retir\w*)\b/.test(t)&&/\b(?:glass\w*|optical|lentes|gafas)\b/.test(t))return 'glasses';
  if(/\b(?:pick up|recog\w*|recoj\w*|retir\w*)\b/.test(t)&&/\b(?:prescription|refill|medicine|medic\w*|receta)\b/.test(t))return 'refill';
  if(/\b(?:be home|at home|nurse|enfermer\w*|adult presence)\b/.test(t)&&!/\b(?:reschedul\w*|call|llam\w*)\b/.test(t))return 'home';
  if(/\b(?:blood|lab|analisis de sangre|sangre)\b/.test(t)&&/\b(?:draw|test|blood work|attend|complete|get|schedul\w*|asist\w*|realiz\w*)\b/.test(t)&&!/\bfollow fasting\b/.test(t))return 'blood';
  if(/\b(?:mammogram|screening mammogram|mamograf\w*)\b/.test(t)&&!/\b(?:call|schedule|book|llam\w*|program\w*)\b/.test(t))return 'mammogram';
  if(/^(?:pay\b|make (?:a )?payment\b|pagar\b|pague\b|realizar (?:el )?pago\b)/.test(t)&&!/\b(?:copay|copago|payment plan|plan de pago)\b/.test(t))return 'payment';
  if(/\b(?:form\w*|release|formulario\w*|packet|paquete|worksheet|hoja|report|informe|log|registro|comprobante)\b/.test(t)&&/\b(?:sign|return|send|mail|upload|complete|fill|submit|file|deliver|firm\w*|envi\w*|devolv\w*|devuelv\w*|llen\w*|present\w*|entreg\w*)\b/.test(t))return 'form';
  if(/\b(?:recertif\w*|renewal|renovacion)\b/.test(t)&&/\b(?:return|send|mail|complete|submit|devolv\w*|devuelv\w*|envi\w*|complet\w*)\b/.test(t))return 'form';
  if(/\b(?:prior authorization|autorizacion previa)\b/.test(t))return 'auth';
  if(/\b(?:call|phone|llam\w*|schedul\w*|program\w*)\b/.test(t)&&/\b(?:clinic\w*|follow[- ]?up|seguimiento|consultorio)\b/.test(t)&&!/\b(?:insur\w*|seguro|asegur\w*)\b/.test(t))return 'followup';
  if(/^(?:attend|go to|asist\w*|acud\w*)\b/.test(t)&&/\b(?:appointment|visit|cita|consulta|hearing|audiencia)\b/.test(t))return 'appointment';
  return null;
};
const make=(kind,title,type,canCreate=true)=>({kind,title,type,canCreate});
function candidateFor(scope, previous, text){
  const t=flat(scope), p=flat(previous), whole=flat(text);
  if(hardUnsafe(scope))return null;
  if(/\b(?:has (?:an? )?appointment|your (?:next )?appointment is|appointment (?:is )?scheduled|appointment confirmed|tiene (?:una )?cita|su cita[^.]{0,90} (?:es el|esta programada|confirmada))\b/.test(t)||/^(?:appointment(?: date)?|appt|cita(?: confirmada)?):\s*/.test(t)){
    if(/\b(?:blood|sangre)\b/.test(t))return make('blood','Attend blood test appointment','appointment');
    return make('appointment','Attend appointment','appointment');
  }
  if(/\b(?:hearing|audiencia)\b/.test(t)&&/\b(?:attend|asista|set for|el)\b/.test(t)&&!/\b(?:cancel(?:led|ed|ada)|anulad)\b/.test(t))return make('appointment','Attend hearing','appointment');
  if(/\b(?:screening mammogram|mammogram|mamografia)\b.{0,30}\b(?:scheduled for|programada para|es el)\b/.test(t))return make('mammogram','Attend mammogram','appointment');
  if(/\b(?:nurse will visit|nurse visit scheduled)\b.{0,80}\b(?:at home|home)\b/.test(t)&&/\b(?:adult must be at home|adult must be home|adult needs to be at home)\b/.test(whole))return make('home','Be home for nurse visit','appointment');
  if(!cue.test(t))return null;
  if(/\b(?:confirm(?:e|ar)?|confirmacion)\b/.test(t)&&/\b(?:appointment|appt|cita)\b/.test(whole)&&!/\b(?:receipt|claim|payment|pago|recibo)\b/.test(t))return make('confirm','Confirm appointment','call');
  if(/\b(?:appeal must (?:reach|be received|be filed|be submitted)|file the appeal|send the appeal|apelacion debe (?:llegar|recibirse|presentarse)|presente la apelacion|envie el paquete de apelacion)\b/.test(t))return make('appeal','File appeal (if desired)','form');
  if(/\b(?:fecha limite de pago|payment (?:due|deadline)|pay (?:the )?(?:full )?(?:[a-z]+ )?(?:balance|bill|statement)|pague (?:el |la )?(?:saldo|factura|estado de cuenta)|pague la factura del [a-z]+)\b/.test(t)&&!/\b(?:this is not a bill|esto no es una factura|no payment is due|no hay pago pendiente|usage summary|resumen de uso)\b/.test(whole)&&!/\b(?:copay|copago|payment plan|plan de pago)\b/.test(t))return make('payment','Pay bill','payment',false);
  if(/\b(?:prior authorization|autorizacion previa)\b/.test(t))return make('auth','Send prior authorization','call',false);
  if(/\b(?:llame|llamar|call|phone)\b/.test(t)&&/\b(?:clinic\w*|consultorio)\b/.test(t)&&/\b(?:follow[- ]?up|seguimiento|schedul\w*|program\w*)\b/.test(t)&&!/\b(?:insur\w*|asegur\w*|seguro)\b/.test(t))return make('followup','Call clinic to schedule follow-up','call',false);
  if(/\b(?:return(?:ed)?|send|submit|mail|upload|complete|fill|file|deliver|firm\w*|envi\w*|devolv\w*|devuelv\w*|llen\w*|present\w*|entreg\w*)\b/.test(t)&&/\b(?:form\w*|formulario\w*|packet|paquete|worksheet|hoja|report|informe|log|registro|comprobante|recertif\w*)\b/.test(t)){
    const title=/\b(?:renewal|renovacion)\b/.test(t)?'Return renewal form':/\b(?:medical release|release form)\b/.test(t)?'Return medical release form':/\b(?:recertif\w*)\b/.test(t)?'Return recertification form':'Return form';
    return make('form',title,'form',false);
  }
  if(/\b(?:have your blood drawn|complete (?:the )?blood draw|blood work must be completed|realice (?:el )?analisis de sangre)\b/.test(t))return make('blood','Complete blood draw','appointment');
  if(/\b(?:enroll before open enrollment ends|inscrib\w* antes (?:de que )?termine)\b/.test(t))return make('enroll','Enroll in plan (if switching)','form',false);
  const pick=/\b(?:pick (?:it|them) up|recog\w*|recoj\w*|retir\w*)\b/.test(t);
  const glasses=/\b(?:glasses|lentes|gafas)\b/.test(t)||pick&&/\b(?:glasses|lentes|gafas)\b/.test(p)&&/\b(?:ready|list[oa]s?)\b/.test(p)&&!/\b(?:prescription|receta|medicine|medicamento)\b/.test(p);
  const refill=/\b(?:prescription|receta|refill)\b/.test(t)||pick&&/\b(?:prescription|receta|refill)\b/.test(p)&&/\b(?:ready|list[oa]s?)\b/.test(p)&&!/\b(?:glasses|lentes|gafas)\b/.test(p);
  if(pick&&glasses!==refill)return glasses?make('glasses','Pick up glasses','other'):make('refill','Pick up prescription','refill',false);
  return null;
}
// An ordinary date elsewhere in the same sentence is not an action deadline.
// The date must directly follow an explicit due marker or an appointment
// relation; more complex cross-clause/relative temporal relations abstain.
function directDate(scope,m,c){
  const prefix=flat(scope).slice(0,m.index);
  const deadline=/(?:\b(?:by|before|no later than|on or before|due(?: on| by| date)?|deadline(?: is)?|antes del?|a mas tardar(?: el)?|no mas tarde(?: del?)?|para el|vence(?: el)?|fecha limite(?: de pago)?|plazo(?: hasta)?)\s*[:=-]?\s*)$/i.test(prefix);
  if(deadline)return true;
  if(!c)return false;
  if(c.kind==='enroll'&&/\b(?:ends on|termine el)\s*$/.test(prefix))return true;
  if(['appointment','mammogram','blood','home'].includes(c.kind)&&/\b(?:on|for|is|el|para el|es el)\s*$|:\s*$/.test(prefix))return true;
  return false;
}
function relativeDays(scope){
  const t=flat(scope);
  const m=t.match(/\b(?:within|no later than|dentro de|a mas tardar)\s+(\d{1,2})\s+(?:days|dias)\b/);
  if(!m)return null;
  if(!/\b(?:this notice|this letter|the date of this (?:notice|letter)|este aviso|esta carta|esta notificacion|fecha de este aviso)\b/.test(t))return null;
  const n=Number(m[1]);
  return n>=1&&n<=90?n:null;
}
function addDays(isoDate, days){
  const d=new Date(isoDate+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+days);
  return iso(d.getUTCFullYear(), d.getUTCMonth()+1, d.getUTCDate());
}
// Cross-language equivalence is deliberately limited to generic, named
// actions (not model type). Additional object words must match source text.
function compatible(a,c,scope,text,legacyScore){
  if(titleKind(a)!==c.kind)return false;
  const t=flat(a.title).replace(/[.!]$/,'').trim();
  if(c.kind==='blood'&&c.title.startsWith('Attend')&&/^(?:schedule|book|call|program|llam)/.test(t))return false;
  if(legacyScore(a,scope,text)>0)return true;
  const generic={
    payment:/^(?:pay (?:the )?(?:bill|balance)|make (?:a )?payment|pagar (?:la factura|el saldo)|pague (?:la factura|el saldo))$/,
    confirm:/^(?:confirm (?:the )?appointment|confirmar (?:la )?cita|confirme (?:la )?cita)$/,
    appeal:/^(?:file (?:an? )?appeal|submit (?:an? )?appeal|presentar (?:una )?apelacion)$/,
    appointment:/^(?:attend (?:the |an? )?appointment|go to (?:the )?appointment|asistir a (?:la )?cita)$/,
    blood:/^(?:(?:attend|complete|schedule|get) (?:the |a )?(?:blood test appointment|blood test|blood draw|blood work)|asistir a (?:la )?cita para analisis de sangre)$/,
    mammogram:/^(?:attend (?:the )?(?:screening )?mammogram(?: appointment)?|asistir a (?:la )?mamografia)$/,
    followup:/^(?:call (?:the )?clinic|schedule (?:the )?follow[- ]?up (?:visit|appointment)|llamar a (?:la )?clinica|programar (?:la )?cita de seguimiento)$/,
    glasses:/^(?:pick up (?:the )?(?:new )?glasses|recoger (?:los )?lentes|recoger (?:las )?gafas)$/,
    refill:/^(?:pick up (?:the )?(?:prescription|refill)|recoger (?:la )?receta)$/,
    home:/^(?:be home for (?:the )?nurse visit|greet (?:the )?nurse|ensure adult presence)$/,
    enroll:/^(?:enroll in (?:a )?(?:new )?plan|switch plans|inscribirse en (?:el )?plan)$/,
    auth:/^(?:(?:ask|send|request).{0,40}prior authorization|pedir.{0,40}autorizacion previa)$/,
  };
  if(c.kind==='form'){
    if(/\b(?:renewal|renovacion)\b/.test(flat(scope))&&/^(?:sign(?: and return)?|return|send|submit|mail) (?:the )?(?:completed )?(?:medicaid )?renewal (?:form|packet)$/.test(t))return true;
    if(/\b(?:medical release|release form)\b/.test(flat(scope))&&/^(?:mail|return|send|sign) (?:the )?(?:medical )?release form$/.test(t))return true;
    return /^(?:return|send|submit|complete|fill(?: out)?|mail|file|deliver|devolver|enviar|presentar|entregar|completar) /.test(t);
  }
  return !!generic[c.kind]?.test(t);
}
function matchesDate(m, due){
  const [y,mm,d]=due.split('-').map(Number);
  return !m.ambiguous&&m.m===mm&&m.d===d&&(!m.y||m.y===y);
}
function headerReference(text,order){
  const found=new Set();
  for(const line of String(text).split('\n')){
    const t=flat(line).trim();
    // Only an explicitly labelled or standalone document date; never a
    // service/birth/coverage date elsewhere in a notice.
    if(!/^(?:statement date|letter date|notice date|date of (?:this )?notice|issued(?: on)?|date|fecha del estado de cuenta|fecha de emision|fecha de la carta|fecha del aviso|fecha de la notificacion)\s*:|^(?:\d{1,2}\s+de\s+\w+|\w+\.?\s+\d{1,2})(?:,?\s+(?:de\s+)?(?:19|20)\d\d)\.?$/i.test(t))continue;
    const ms=literalDates(line,order);
    if(ms.length===1&&ms[0].y&&!ms[0].ambiguous){const d=iso(ms[0].y,ms[0].m,ms[0].d);if(d)found.add(d);}
  }
  return found.size===1?epoch([...found][0]):null;
}
function resolve(m, reference, today, modelActions, kind){
  if(m.ambiguous)return null;
  if(m.y)return iso(m.y,m.m,m.d);
  if(reference!==null){
    const yr=new Date(reference).getUTCFullYear();
    const dates=[yr-1,yr,yr+1].map(y=>iso(y,m.m,m.d)).filter(s=>s&&near(s,reference,-31,90));
    if(dates.length===1)return dates[0];
    return null;
  }
  // No document anchor: only reuse an already proposed, year-normalized
  // same-action date close to the reading day. Do not invent a missing year.
  const dates=new Set(modelActions.filter(a=>titleKind(a)===kind&&a.due&&matchesDate(m,a.due)&&near(a.due,dated(today),-45,90)).map(a=>a.due));
  return dates.size===1?[...dates][0]:null;
}

/** Recover narrowly linked dates / omitted explicit tasks. No auto-confirmation.
 *  Existing suggestions survive only on a literal, non-ambiguous, non-negated
 *  actionable scope; if new rules can't resolve the relation, abstain.
 */
export function recallDeadlines(checked, text, modelActions, today, legacyScore){
  if(!checked||typeof text!=='string')return checked;
  const order=knownNumericOrder(text), clauses=spans(text), ref=headerReference(text,order);
  const records=clauses.map((scope,i)=>{
    const mentions=literalDates(scope,order,today.getFullYear());
    const c=candidateFor(scope,clauses[i-1],text);
    const rel=relativeDays(scope);
    const direct=mentions.length===1&&directDate(scope,mentions[0],c)&&!/(?:reviewed by|processed by|sent by|signed by|approved by)\b/.test(flat(scope));
    return {scope,mentions,c,direct,rel};
  });
  let removed=0, recovered=0;
  const actions=checked.actions.map(a=>{
    if(!a.due)return {...a};
    const lineOf=(scope)=>String(text).split(/\n+/).find((l)=>l.includes(scope))||scope;
    const supported=records.some(r=>{
      if(hardUnsafe(r.scope))return false;
      if(r.rel&&ref!==null&&r.mentions.length===0){
        const notice=new Date(ref).toISOString().slice(0,10);
        if(addDays(notice,r.rel)!==a.due)return false;
      }else if(!r.direct||r.mentions.length!==1||!matchesDate(r.mentions[0],a.due))return false;
      if(r.c&&compatible(a,r.c,r.scope,text,legacyScore))return true;
      // A continuation sentence ("Please call by December 12") may not rename
      // the task. Look back on the same line, never forward to a later task.
      const ctx=legacyScore(a,r.scope,text)>0?r.scope:lineOf(r.scope);
      if(!r.c&&legacyScore(a,ctx,text)>0)return true;
      // Retain independently verified existing task on an unambiguous
      // obligation even if candidate class is more specific than title.
      return !!(r.c&&titleKind(a)===null&&(!['appointment','mammogram','blood','home'].includes(r.c.kind)||!/^(?:book|schedule|call|reschedul|program|llam)/.test(flat(a.title)))&&legacyScore(a,ctx,text)>0);
    });
    if(supported)return {...a};
    removed++;return {...a,due:null,dateCheck:'removed'};
  });
  const candidates=[];
  for(const r of records){
    if(!r.c)continue;
    if(r.rel&&ref!==null&&r.mentions.length===0){
      const notice=new Date(ref).toISOString().slice(0,10);
      const due=addDays(notice,r.rel);
      if(due)candidates.push({...r.c,scope:r.scope,due,inferredYear:false,relative:true});
      continue;
    }
    if(!r.direct||r.mentions.length!==1)continue;
    const due=resolve(r.mentions[0],ref,today,modelActions,r.c.kind);
    if(due)candidates.push({...r.c,scope:r.scope,due,inferredYear:!r.mentions[0].y});
  }
  // Multiple deadlines for the same kind are inherently ambiguous without
  // additional object-level evidence. Don't assign any additional one.
  for(const c of candidates){
    if(candidates.filter(d=>d.kind===c.kind).length!==1)continue;
    const matching=actions.map((a,i)=>({a,i})).filter(x=>compatible(x.a,c,c.scope,text,legacyScore));
    // Preserve explicit optionality and distinguish a required completed
    // blood draw from merely booking one. Do not change any other title.
    const clarify = (a) => {
      if(c.kind==='appeal'&&!/\b(?:if|si)\b/.test(flat(a.title)))return {...a,title:a.title+' (if desired)'};
      if(c.kind==='enroll'&&!/\b(?:if|si)\b/.test(flat(a.title)))return {...a,title:a.title+' (if switching)'};
      if(c.kind==='blood'&&c.title==='Complete blood draw'&&/^schedule\b/.test(flat(a.title)))return {...a,title:c.title};
      return a;
    };
    if(matching.some(x=>x.a.due===c.due)){
      for(const x of matching.filter(x=>x.a.due===c.due))actions[x.i]=clarify(x.a);
      continue;
    }
    if(matching.some(x=>x.a.due))continue;
    // One clear match wins. If several titles share the action kind, keep the
    // unique best word-overlap with this sentence; a tie still abstains.
    const ranked=matching.map(x=>({...x,s:legacyScore(x.a,c.scope,text)})).sort((x,y)=>y.s-x.s);
    const unique=matching.length===1?matching[0]
      :matching.length>1&&matching.every(x=>flat(x.a.title)===flat(matching[0].a.title))?matching[0]
      :ranked[0]&&ranked[0].s>0&&ranked[0].s>(ranked[1]?.s??-1)?ranked[0]
      :null;
    const dateMeta={due:c.due,dateCheck:'verified',dateFrom:'letter',...(c.inferredYear?{dateFix:'year'}:{})};
    if(unique){
      actions[unique.i]={...clarify(unique.a),...dateMeta};
      recovered++;
    }else if(!matching.length&&c.canCreate&&actions.length<8&&!actions.some(a=>!a.due&&titleKind(a)===c.kind)){
      actions.push({title:c.title,type:c.type,...dateMeta});recovered++;
    }
  }
  return {...checked,actions,datesRemoved:(checked.datesRemoved||0)+removed,datesFilled:(checked.datesFilled||0)+recovered};
}
