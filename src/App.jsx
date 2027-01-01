import { useEffect, useMemo, useRef, useState } from 'react';
import { STRINGS } from './i18n.js';
import { SAMPLES } from './samples.js';
import { configured } from './firebase.js';
import { deviceStatus, prepareDevice, readDocument, translateReading, writeFamilyUpdate, warmDevice } from './ai.js';
import { findDates, shareBlockReason, sortTasks, daysUntil, completionPatch } from './logic.js';
import { cleanName } from './logic.js';
import { watchTasks, addTask, patchTask, removeTask, circleIdFromUrl, newCircleId, ensureCircle, localTasks, clearLocalTasks } from './store.js';
import { Icon } from './icons.jsx';

const fmtDate = (iso, lang) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function DueChip({ iso, t, lang }) {
  if (!iso) return <span className="chip chip-muted">{t.noDate}</span>;
  const n = daysUntil(iso);
  const cls = n < 0 ? 'chip-danger' : n <= 3 ? 'chip-warn' : 'chip-soft';
  const rel = n < 0 ? t.overdue : n === 0 ? t.today : t.inDays(n);
  return <span className={`chip ${cls}`}>{fmtDate(iso, lang)} · {rel}</span>;
}

export default function App() {
  const [lang, setLang] = useState(() => localStorage.getItem('kinfold.lang') || (navigator.language?.startsWith('es') ? 'es' : 'en'));
  const t = STRINGS[lang];
  const [tab, setTab] = useState('read');
  const [device, setDevice] = useState('checking');
  const [prepping, setPrepping] = useState(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(null);
  const [reading, setReading] = useState(null);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const [edits, setEdits] = useState({});
  const [addedIdx, setAddedIdx] = useState({});
  const [speaking, setSpeaking] = useState(false);
  const [circle, setCircle] = useState(() => circleIdFromUrl() || localStorage.getItem('kinfold.circle'));
  const [tasks, setTasks] = useState([]);
  const [mode, setMode] = useState('local');
  const [me, setMe] = useState(() => localStorage.getItem('kinfold.me') || '');
  const [parent, setParent] = useState(() => localStorage.getItem('kinfold.parent') || '');
  const [update, setUpdate] = useState(null);
  const [copied, setCopied] = useState('');
  const fileRef = useRef(null);
  const docRef = useRef(null);
  const fmtWhen = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };
  function showSource(action) {
    const el = docRef.current;
    if (!el || action?.sourceStart == null) return;
    el.focus();
    el.setSelectionRange(action.sourceStart, action.sourceEnd);
  }

  useEffect(() => { localStorage.setItem('kinfold.lang', lang); document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { localStorage.setItem('kinfold.me', me); }, [me]);
  useEffect(() => { localStorage.setItem('kinfold.parent', parent); }, [parent]);
  const [warm, setWarm] = useState('idle');
  const [finishing, setFinishing] = useState(false); // a timed-out private read still running on this computer
  const finishId = useRef(0);
  // Wake the on-device model before the first read: on page load, and again right after "Get private reading ready".
  const startWarm = () => {
    setWarm('waking');
    warmDevice().then(() => setWarm('ready')).catch(() => setWarm('idle'));
    setTimeout(() => setWarm((w) => (w === 'waking' ? 'ready' : w)), 240000); // never lock Read for good
  };
  useEffect(() => {
    deviceStatus().then((d) => {
      setDevice(d);
      if (d === 'available') startWarm();
    });
  }, []);
  const [dueEdits, setDueEdits] = useState({});
  const [planMsg, setPlanMsg] = useState('');
  async function safe(fn) { setPlanMsg(''); try { await fn(); } catch { setPlanMsg(t.errSave); } }
  // Switching EN/ES after a reading translates the result too (same side it was read on); the letter itself never changes.
  useEffect(() => {
    if (!reading || !reading.lang || reading.lang === lang || busy) return undefined;
    let off = false;
    translateReading(reading, lang).then((r) => { if (!off && r && r !== reading) setReading(r); }).catch(() => {});
    return () => { off = true; };
  }, [lang, reading, busy]);
  const consentRef = useRef(null);
  useEffect(() => { if (consent) consentRef.current?.focus(); }, [consent]);
  useEffect(() => {
    if (circle) localStorage.setItem('kinfold.circle', circle);
    let off = () => {};
    let cancelled = false;
    watchTasks(circle, (list, m) => { if (!cancelled) { setTasks(list); setMode(m); setPlanMsg(''); } }, () => cancelled,
      () => { if (!cancelled) setPlanMsg(t.errSync); })
      .then((u) => { if (cancelled) u(); else off = u; });
    return () => { cancelled = true; off(); };
  }, [circle]);

  const dates = useMemo(() => findDates(text), [text]);
  const sorted = useMemo(() => sortTasks(tasks), [tasks]);
  const openCount = tasks.filter((x) => !x.done).length;

  function pickSample(s) { setText(s.text); setFile(null); setReading(null); setError(''); setEdits({}); setAddedIdx({}); }
  function onFile(f) { if (!f) return; setFile(f); setReading(null); setError(''); setEdits({}); setAddedIdx({}); }

  async function run(where) {
    setError(''); setReading(null); setEdits({}); setDueEdits({}); setAddedIdx({}); setConsent(false);
    if (where === 'device' && (device === 'checking' || warm === 'waking' || finishing)) return; // never offer the cloud, never queue behind the warm-up
    if (where === 'device' && device !== 'available' && configured) { setConsent(true); return; }
    if (where === 'device' && device !== 'available' && !configured) { setError(t.devMode); return; }
    setBusy(where);
    try {
      const r = await readDocument(file ? { file, text } : { text }, lang, where);
      if (!r.ok) setError(t.errEmpty); else setReading(r);
    } catch (e) {
      const msg = String(e?.message || e);
      if (e?.pending) {
        // Only the newest timed-out read may turn Read back on: an older one finishing (or its
        // safety timer) must not re-enable the button while a newer read is still running.
        const id = ++finishId.current;
        setFinishing(true);
        const done = () => { if (finishId.current === id) setFinishing(false); };
        e.pending.then(done, done);
        setTimeout(done, 300000); // never lock Read for good
      }
      setError(msg.includes('not-configured') ? t.devMode : msg.includes('device-timeout') ? t.errDeviceTimeout : t.errGeneric);
    } finally { setBusy(null); }
  }

  async function prepare() {
    setPrepping(0);
    try { await prepareDevice((p) => setPrepping(Math.round(p * 100))); } catch { /* status below tells the truth */ }
    const d = await deviceStatus();
    setDevice(d);
    setPrepping(null);
    if (d === 'available') startWarm();
  }

  async function addAction(i, a) {
    const title = (edits[i] ?? a.title).trim();
    if (shareBlockReason(title)) return;
    try {
      await addTask(circle, { ...a, title, due: dueEdits[i] ?? a.due }, '');
      setAddedIdx((x) => ({ ...x, [i]: true }));
    } catch { setError(t.errSave); }
  }

  const [linkMsg, setLinkMsg] = useState('');
  async function makeLink() {
    setLinkMsg('');
    if (!configured) { setLinkMsg(t.needsFirebase); return; } // never wipe the local plan
    const id = circle || newCircleId();
    try {
      await ensureCircle(id);
      const pending = mode === 'local' ? localTasks() : [];
      for (const task of pending) await addTask(id, task, task.owner); // keeps done + owner
      if (pending.length) clearLocalTasks(); // only after every task made it
      setCircle(id);
      location.hash = `circle=${id}`;
      copy(`${location.origin}${location.pathname}#circle=${id}`, 'link');
    } catch {
      setLinkMsg(t.errGeneric); // local plan is untouched
    }
  }

  function copy(s, key) { navigator.clipboard?.writeText(s); setCopied(key); setTimeout(() => setCopied(''), 1600); }

  function speak() {
    if (speaking) { speechSynthesis.cancel(); setSpeaking(false); return; }
    if (!reading) return;
    const u = new SpeechSynthesisUtterance([reading.summary, ...reading.actions.map((a) => a.title)].join('. '));
    u.lang = lang === 'es' ? 'es-US' : 'en-US';
    u.rate = 0.95;
    u.onend = () => setSpeaking(false);
    setSpeaking(true);
    speechSynthesis.speak(u);
  }

  async function familyUpdate() {
    setUpdate({ busy: true });
    try { setUpdate(await writeFamilyUpdate(sorted, lang, parent)); } catch { setUpdate({ error: t.errGeneric }); }
  }

  const deviceBadge = warm === 'waking'
    ? { cls: 'pill-warn', icon: 'lock', text: t.waking }
    : !configured
    ? { cls: 'pill-warn', icon: 'alert', text: t.devMode }
    : device === 'available'
      ? { cls: 'pill-ok', icon: 'lock', text: t.devicePrivate }
      : device === 'downloadable' || device === 'downloading'
        ? { cls: 'pill-warn', icon: 'download', text: t.deviceDownload }
        : device === 'checking' ? { cls: 'pill-muted', icon: 'lock', text: '…' } : { cls: 'pill-muted', icon: 'cloud', text: t.deviceNone };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <div className="mark" aria-hidden="true"><Icon name="fold" /></div>
          <div>
            <div className="name">Kinfold</div>
            <div className="tag">{t.tagline}</div>
          </div>
        </div>
        <div className="top-right">
          <span className={`pill ${deviceBadge.cls}`}><Icon name={deviceBadge.icon} />{deviceBadge.text}</span>
          <div className="lang" role="group" aria-label="Language">
            <button type="button" aria-pressed={lang === 'en'} aria-label="English" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
            <button type="button" aria-pressed={lang === 'es'} aria-label="Español" className={lang === 'es' ? 'on' : ''} onClick={() => setLang('es')}>ES</button>
          </div>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'read'} className={tab === 'read' ? 'on' : ''} onClick={() => setTab('read')}><Icon name="doc" />{t.tabRead}</button>
        <button type="button" role="tab" aria-selected={tab === 'plan'} className={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}>
          <Icon name="people" />{t.tabPlan}{openCount > 0 && <span className="count">{openCount}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'privacy'} className={tab === 'privacy' ? 'on' : ''} onClick={() => setTab('privacy')}><Icon name="shield" />{t.tabPrivacy}</button>
      </nav>

      {tab === 'read' && (
        <main className="grid">
          <section className="card">
            <h2>{t.inputTitle}</h2>
            <p className="muted">{t.inputHint}</p>
            <div className="samples" aria-label={t.samples}>
              <span className="label">{t.samples}</span>
              {SAMPLES.map((s) => (
                <button type="button" key={s.id} className="sample" onClick={() => pickSample(s)}>{s.label[lang]}</button>
              ))}
            </div>
            <label className="sr" htmlFor="doc">{t.pastePlaceholder}</label>
            <textarea id="doc" ref={docRef} value={text} placeholder={t.pastePlaceholder} onChange={(e) => { setText(e.target.value); setReading(null); }} rows={12} />
            {file && (
              <div className="file"><Icon name="image" /><span>{file.name}</span>
                <button type="button" className="link" onClick={() => setFile(null)}>{t.clear}</button></div>
            )}
            {dates.length > 0 && (
              <div className="dates"><span className="label">{t.datesFound}</span>
                {dates.map((d) => <span className="chip chip-soft" key={d}>{fmtDate(d, lang)}</span>)}</div>
            )}
            <div className="row">
              <button type="button" className="btn primary" disabled={busy || device === 'checking' || warm === 'waking' || finishing || (!text.trim() && !file)} onClick={() => run('device')}>
                <Icon name="lock" />{busy === 'device' ? t.reading : t.read}
              </button>
              {warm === 'waking' && <span className="muted small" role="status">{t.waking}</span>}
              {finishing && <span className="muted small" role="status">{t.finishing}</span>}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onFile(e.target.files?.[0])} />
              <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}><Icon name="image" />{t.addPhoto}</button>
              {configured && (device === 'downloadable' || device === 'downloading') && (
                <button type="button" className="btn ghost" onClick={prepare} disabled={prepping !== null}>
                  <Icon name="download" />{prepping !== null ? `${t.preparing} ${prepping}%` : t.prepare}
                </button>
              )}
            </div>
            {consent && (
              <div className="consent" role="dialog" aria-labelledby="consent-title" tabIndex={-1} ref={consentRef}>
                <h3 id="consent-title"><Icon name="cloud" />{t.consentTitle}</h3>
                <p>{device === 'downloadable' || device === 'downloading' ? t.consentBodyDownload : t.consentBody}</p>
                <p className="fine">{t.consentTerms}</p>
                <div className="row">
                  <button type="button" className="btn primary" onClick={() => run('cloud')}>{t.consentYes}</button>
                  <button type="button" className="btn ghost" onClick={() => setConsent(false)}>{t.consentNo}</button>
                </div>
              </div>
            )}
            {error && <p className="error" role="alert">{error}</p>}
          </section>

          <section className="card result" aria-live="polite">
            {!reading && !busy && (
              <div className="empty">
                <div className="empty-icon"><Icon name="fold" /></div>
                <p>{t.inputHint}</p>
              </div>
            )}
            {busy && (
              <div className="empty"><div className="spinner" aria-hidden="true" /><p>{busy === 'cloud' ? t.readingCloud : t.reading}</p></div>
            )}
            {reading && (
              <>
                <div className="result-head">
                  <span className="chip chip-navy">{t.kinds[reading.kind]}</span>
                  <span className={`chip ${reading.source === 'in_cloud' ? 'chip-cloud' : 'chip-ok'}`}>
                    <Icon name={reading.source === 'in_cloud' ? 'cloud' : 'lock'} />
                    {reading.source === 'in_cloud' ? t.sourceCloud : t.sourceDevice} · {(reading.ms / 1000).toFixed(1)}s
                  </span>
                  <button type="button" className="btn small ghost" onClick={speak}><Icon name="speaker" />{speaking ? t.stop : t.readAloud}</button>
                </div>
                <h2>{t.resultTitle}</h2>
                <p className="summary">{reading.summary}</p>

                <h3>{t.actionsTitle}</h3>
                {reading.warnings?.noneFound && <p className="warn-banner" role="alert">{t.noDeadlineFound}</p>}
                {reading.warnings?.low && <p className="warn-banner" role="status">{reading.warnings.photo ? t.photoDeadline : t.lowConfidence}</p>}
                {reading.actions.length === 0 && <p className="muted">{t.noActions}</p>}
                <ul className="actions">
                  {reading.actions.map((a, i) => {
                    const title = edits[i] ?? a.title;
                    const due = dueEdits[i] ?? a.due;
                    const block = shareBlockReason(title);
                    return (
                      <li key={i} className="action">
                        <div className="action-top">
                          <span className="type">{t.types[a.type]}</span>
                          <DueChip iso={due} t={t} lang={lang} />
                        </div>
                        <textarea className="action-title" rows={1} value={title} aria-label={`${t.actionsTitle} ${i + 1}`}
                          ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }}
                          onChange={(e) => setEdits((x) => ({ ...x, [i]: e.target.value.replace(/\n/g, ' ') }))} disabled={addedIdx[i]} />
                        {a.dateCheck === 'removed' && <p className="note warn"><Icon name="alert" />{t.dateRemoved}</p>}
                        {a.suggested && !dueEdits[i] && !addedIdx[i] && <p className="note">{t.dateSuggested(fmtDate(a.suggested, lang))}</p>}
                        {dueEdits[i] && !addedIdx[i] && <p className="note ok"><Icon name="check" />{t.dateConfirmed}</p>}
                        {a.sourceSentence && (
                          <p className="source">{t.sourceSentence} <q>{a.sourceSentence}</q>{' '}
                            <button type="button" className="link" onClick={() => showSource(a)}>{t.showInLetter}</button>
                          </p>
                        )}
                        {!a.suggested && !due && <p className="note warn"><Icon name="alert" />{t.noDeadlineTask}</p>}
                        {!a.due && (dates.length > 0 || a.suggested) && !addedIdx[i] && (
                          <div className="pick"><span className="label">{a.suggested ? t.confirmDate : t.pickDate}</span>
                            {[...new Set([a.suggested, ...dates].filter(Boolean))].map((d) => (
                              <button type="button" key={d} aria-pressed={dueEdits[i] === d} className={`chip-btn ${dueEdits[i] === d ? 'on' : ''} ${d === a.suggested ? 'suggested' : ''}`}
                                onClick={() => setDueEdits((x) => ({ ...x, [i]: x[i] === d ? undefined : d }))}>{fmtDate(d, lang)}{d === a.suggested ? ` · ${t.suggestedTag}` : ''}</button>
                            ))}
                          </div>
                        )}
                        {a.dateCheck === 'photo' && <p className="note warn"><Icon name="alert" />{t.datePhoto}</p>}
                        {block && !addedIdx[i] && <p className="note warn"><Icon name="alert" />{t.blocked[block]}</p>}
                        <button type="button" className="btn small" disabled={!!block || addedIdx[i]} onClick={() => addAction(i, a)}>
                          <Icon name={addedIdx[i] ? 'check' : 'plus'} />{addedIdx[i] ? t.added : t.addToPlan}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {reading.questions.length > 0 && (
                  <>
                    <h3>{t.questionsTitle}</h3>
                    <ul className="questions">
                      {reading.questions.map((q, i) => <li key={i}>{q}</li>)}
                    </ul>
                    <button type="button" className="btn small ghost" onClick={() => copy(reading.questions.join('\n'), 'q')}>
                      <Icon name="copy" />{copied === 'q' ? t.copied : t.copy}
                    </button>
                  </>
                )}
                <p className="safety"><Icon name="shield" />{t.safety}</p>
              </>
            )}
          </section>
        </main>
      )}

      {tab === 'plan' && (
        <main className="grid">
          <section className="card">
            <h2>{t.planTitle}</h2>
            <p className="muted">{t.planHint}</p>
            <div className="plan-meta">
              <span className={`pill ${mode === 'cloud' ? 'pill-ok' : 'pill-muted'}`}>
                <Icon name={mode === 'cloud' ? 'people' : 'device'} />{mode === 'cloud' ? t.shared : t.localOnly}
              </span>
            </div>
            {planMsg && <p className="error" role="alert">{planMsg}</p>}
            {sorted.length === 0 && <p className="empty-line">{t.planEmpty}</p>}
            <ul className="tasks">
              {sorted.map((task) => (
                <li key={task.id} className={`task ${task.done ? 'is-done' : ''}`}>
                  <label className="check">
                    <input type="checkbox" checked={!!task.done} onChange={(e) => {
                      const patch = completionPatch(e.target.checked, me);
                      if (!patch) { setPlanMsg(t.needNameToConfirm); return; }
                      safe(() => patchTask(circle, task.id, patch));
                    }} />
                    <span className="sr">{t.done}: {task.title}</span>
                  </label>
                  <div className="task-body">
                    <div className="task-title">{task.title}</div>
                    <div className="task-meta">
                      <span className="type">{t.types[task.type]}</span>
                      <DueChip iso={task.due} t={t} lang={lang} />
                      {task.owner ? <span className="chip chip-navy"><Icon name="person" />{task.owner}</span>
                        : <button type="button" className="link" disabled={!cleanName(me)} onClick={() => safe(() => patchTask(circle, task.id, { owner: cleanName(me) }))}>{t.iWill}</button>}
                    </div>
                    {task.done && task.doneBy && <div className="done-meta">{t.doneBy(task.doneBy, task.doneAt ? fmtWhen(task.doneAt) : '')}</div>}
                  </div>
                  <button type="button" className="icon-btn" aria-label={t.remove} onClick={() => safe(() => removeTask(circle, task.id))}><Icon name="x" /></button>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <h2>{t.invite}</h2>
            <p className="muted">{t.inviteHint}</p>
            <div className="field"><label htmlFor="me">{t.who}</label>
              <input id="me" value={me} onChange={(e) => setMe(e.target.value)} placeholder="Ana" /></div>
            <button type="button" className="btn primary" onClick={makeLink}>
              <Icon name="link" />{copied === 'link' ? t.linkCopied : t.makeLink}
            </button>
            {linkMsg && <p className="note warn" role="status"><Icon name="alert" />{linkMsg}</p>}

            <div className="divider" />
            <h2>{t.updateTitle}</h2>
            <p className="muted">{t.updateHint}</p>
            <div className="field"><label htmlFor="parent">{t.parentName}</label>
              <input id="parent" value={parent} onChange={(e) => setParent(e.target.value)} placeholder={t.parentPh} /></div>
            <button type="button" className="btn primary" disabled={!tasks.length || update?.busy} onClick={familyUpdate}>
              <Icon name="cloud" />{update?.busy ? t.writing : t.writeUpdate}
            </button>
            {update?.text && (
              <div className="update">
                <p>{update.text}</p>
                <span className="chip chip-soft"><Icon name={update.byCode ? 'lock' : 'cloud'} />{update.byCode ? (update.source === 'code' ? t.updateCodeOffline : t.updateCode) : t.updateCloud}</span>
                <button type="button" className="btn small ghost" onClick={() => copy(update.text, 'u')}><Icon name="copy" />{copied === 'u' ? t.copied : t.copy}</button>
              </div>
            )}
            {update?.error && <p className="error" role="alert">{update.error}</p>}
          </section>
        </main>
      )}

      {tab === 'privacy' && (
        <main className="grid one">
          <section className="card">
            <h2>{t.privacyTitle}</h2>
            <div className="flow">
              <div className="zone here">
                <div className="zone-head"><Icon name="device" />{lang === 'es' ? 'En esta computadora' : 'On this computer'}</div>
                <ul>
                  <li>{lang === 'es' ? 'La carta completa: nombres, diagnósticos, números de miembro' : 'The whole letter: names, diagnoses, member numbers'}</li>
                  <li>{lang === 'es' ? 'La lectura de Gemini Nano (Firebase AI Logic, ONLY_ON_DEVICE)' : 'Gemini Nano’s reading (Firebase AI Logic, ONLY_ON_DEVICE)'}{!configured && ' *'}</li>
                  <li>{lang === 'es' ? 'La revisión de fechas (código, no IA)' : 'The date check (code, not AI)'}</li>
                  <li>{lang === 'es' ? 'La lectura en voz alta' : 'Read aloud'}</li>
                </ul>
              </div>
              <div className="arrow" aria-hidden="true"><Icon name="arrow" /></div>
              <div className="zone you">
                <div className="zone-head"><Icon name="person" />{lang === 'es' ? 'Usted aprueba' : 'You approve'}</div>
                <ul>
                  <li>{lang === 'es' ? 'Cada tarea, línea por línea' : 'Each task, line by line'}</li>
                  <li>{lang === 'es' ? 'Se bloquean números largos y correos' : 'Long numbers and emails are blocked'}</li>
                </ul>
              </div>
              <div className="arrow" aria-hidden="true"><Icon name="arrow" /></div>
              <div className="zone cloud">
                <div className="zone-head"><Icon name="cloud" />{lang === 'es' ? 'En la nube (Firebase)' : 'In the cloud (Firebase)'}</div>
                <ul>
                  <li>{lang === 'es' ? 'Solo las tareas aprobadas, tal como usted las escribe (Firestore)' : 'Only the approved task lines, as you wrote them (Firestore)'}</li>
                  <li>{lang === 'es' ? 'El mensaje familiar (Gemini en la nube; si no hay conexión, lo escribe la app). Los nombres de quienes ayudan se cambian por marcadores; las tareas van tal como usted las escribió' : 'The family update (Gemini in the cloud; if offline, the app writes it). Helper names are swapped for placeholders; task lines go as you wrote them'}</li>
                  <li>{lang === 'es' ? 'Cartas solo si usted lo permite, en equipos sin IA privada' : 'Letters only with your OK, on devices without private AI'}</li>
                </ul>
              </div>
            </div>
            <p className="muted fine-gap">{t.privacyNote}</p>
            {!configured && <p className="muted">* {t.devMode}</p>}
          </section>
        </main>
      )}

      <footer className="foot">
        <img src="/aizoya-circle.png" alt="AIZOYA logo" width="28" height="28" />
        <img src="/aizoya-wordmark-navy.png" alt="AIZOYA" height="14" />
        <span>{t.footer}</span>
        <a href="/judges/" target="_blank" rel="noopener">{t.judgesLink}</a>
      </footer>
    </div>
  );
}
