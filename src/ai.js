// Firebase AI Logic wiring: three models, three different privacy rules.
//
//  privateReader  ONLY_ON_DEVICE  raw paperwork (names, diagnoses, member IDs). Never leaves the device.
//  cloudReader    ONLY_IN_CLOUD   used ONLY after the caregiver taps "Read it in the cloud" on a device
//                                 without an on-device model (phones, older laptops). Explicit consent.
//  familyWriter   ONLY_IN_CLOUD   sees only the short task lines the caregiver approved for the family.
//                                 If the cloud can't be reached, code writes the update on the device.
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import {
  toSuggestions, READ_SCHEMA, readPrompt, translatePrompt, familyUpdatePrompt, parseModelJson, normalizeReading, checkPastedDeadlines,
  mergeTranslation, pseudonymize, restoreNames, finishUpdate, cleanUpdate, codeUpdate, attachDeadlineSources, deadlineWarnings,
} from './logic.js';
import { firebaseApp } from './firebase.js';

const CLOUD_MODEL = import.meta.env.VITE_GEMINI_MODEL || 'gemini-3.1-flash-lite';

let models = null;
function getModels() {
  if (models) return models;
  const app = firebaseApp();
  if (!app) return null;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  models = {
    privateReader: getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: 'text' }, { type: 'image' }],
          expectedOutputs: [{ type: 'text', languages: ['en', 'es'] }],
        },
        promptOptions: { responseConstraint: READ_SCHEMA },
      },
    }),
    cloudReader: getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: { model: CLOUD_MODEL, generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } },
    }),
    // Cloud only, on purpose. We started with PREFER_IN_CLOUD, but in our Nov 30 tests its on-device fallback
    // invented chores in 5 of 5 drafts, and on a slow laptop a call made while Gemini Nano was still warming up
    // hung for minutes. So the cloud writes it, and code writes it when the cloud can't be reached.
    familyWriter: getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: { model: CLOUD_MODEL, generationConfig: { temperature: 0.4 } },
    }),
  };
  return models;
}

/** 'available' | 'downloadable' | 'downloading' | 'unavailable' */
export async function deviceStatus() {
  if (typeof LanguageModel === 'undefined') return 'unavailable';
  try {
    return await LanguageModel.availability({
      expectedInputs: [{ type: 'text' }, { type: 'image' }],
      expectedOutputs: [{ type: 'text', languages: ['en', 'es'] }],
    });
  } catch {
    return 'unavailable';
  }
}

let warmSession = null;
let warming = null;
/**
 * Wake the on-device model in the background as soon as the page opens. The first session in a
 * browser took 54-111 s on a 2019 Intel Mac; once one is alive, Firebase AI Logic's own
 * per-request sessions start in seconds. Only runs when the model is already downloaded.
 */
export function warmDevice() {
  if (warming) return warming; // one shared promise: never two cold starts on a slow laptop
  warming = (async () => {
    if (typeof LanguageModel === 'undefined' || (await deviceStatus()) !== 'available') return false;
    const m = getModels();
    if (m) {
      // Warm through Firebase AI Logic itself, so the caregiver's first real read is a warm one.
      await m.privateReader.generateContent('Return an empty reading: kind other, empty summary, no actions, no questions.');
      return true;
    }
    warmSession = await LanguageModel.create({
      expectedInputs: [{ type: 'text' }, { type: 'image' }],
      expectedOutputs: [{ type: 'text', languages: ['en', 'es'] }],
    });
    return true;
  })().catch(() => { warming = null; return false; });
  return warming;
}

/** Download / warm the on-device model. Chrome requires this after a user click. */
export async function prepareDevice(onProgress) {
  const m = getModels();
  if (!m) throw new Error('not-configured');
  await m.privateReader.initializeDeviceModel?.(onProgress);
}

// The on-device model takes PNG or JPEG; other browser-readable images (WebP, GIF) are converted here.
async function toPngOrJpeg(file) {
  if (file.type === 'image/png' || file.type === 'image/jpeg') return file;
  const bmp = await createImageBitmap(file); // throws for formats the browser can't decode (e.g. HEIC)
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}

async function filePart(original) {
  const file = await toPngOrJpeg(original);
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { inlineData: { data: btoa(bin), mimeType: file.type || 'image/png' } };
}

const CLOUD_JSON_HINT =
  ' Reply with JSON only: {"kind": one of portal_message|appointment|prescription|bill|insurance|test_result|other, ' +
  '"summary": string, "actions": [{"title": string, "due": "YYYY-MM-DD" or null, "type": appointment|refill|payment|call|form|other}], ' +
  '"questions": [string]}';

/**
 * Read one document. where = 'device' (default, private) or 'cloud' (only after consent).
 * input = { text } or { file }.
 */
// Developer mode only (no Firebase config): call Chrome's built-in model directly so the UI can be
// exercised end to end. The submitted app always runs through Firebase AI Logic above.
async function readDirect(input, lang) {
  if (typeof LanguageModel === 'undefined') throw new Error('not-configured');
  const started = performance.now();
  await warmDevice();
  const s = await warmSession.clone();
  const raw = parseModelJson(await s.prompt(`${readPrompt()}\n\nDOCUMENT:\n${input.text}`, { responseConstraint: READ_SCHEMA }));
  let reading = attachDeadlineSources(toSuggestions(checkPastedDeadlines(normalizeReading(raw, 'on_device'), input.text)), input.text);
  reading.warnings = deadlineWarnings(reading, input.text);
  reading.lang = 'en';
  if (lang === 'es' && raw) {
    const plain = { kind: reading.kind, summary: reading.summary, questions: reading.questions,
      actions: reading.actions.map(a => ({ title: a.title, due: a.due, type: a.type })) };
    reading = { ...mergeTranslation(reading, parseModelJson(await s.prompt(translatePrompt(plain), { responseConstraint: READ_SCHEMA }))), lang: 'es', en: reading };
  }
  s.destroy();
  reading.ms = Math.round(performance.now() - started);
  reading.dev = true;
  return reading;
}

export async function readDocument(input, lang, where = 'device') {
  const m = getModels();
  if (!m) {
    if (where === 'device' && input.text && !input.file) return readDirect(input, lang);
    throw new Error('not-configured');
  }
  const model = where === 'cloud' ? m.cloudReader : m.privateReader;
  const hint = where === 'cloud' ? CLOUD_JSON_HINT : '';
  const prompt = readPrompt() + hint;
  const parts = input.file ? [prompt, await filePart(input.file)] : [`${prompt}\n\nDOCUMENT:\n${input.text}`];
  const started = performance.now();
  // A private read gets 90 s in total (reading AND the Spanish step), then a clear "try again".
  // It never falls back to the cloud.
  // The on-device model can't be cancelled, so a timed-out read keeps running: the error carries it as
  // `pending`, and the app waits for it before allowing a new private read (no retry queued behind it).
  const deviceLimit = (call) => (where === 'cloud' ? call : Promise.race([call, new Promise((_, reject) => {
    setTimeout(() => {
      const e = new Error('device-timeout');
      e.pending = call.then(() => {}, () => {});
      reject(e);
    }, Math.max(1000, 90000 - (performance.now() - started)));
  })]));
  let res;
  try {
    res = await deviceLimit(model.generateContent(parts));
  } catch (e) {
    if (where !== 'cloud') throw e; // a private read never retries or falls back
    await new Promise((r) => { setTimeout(r, 800); }); // cloud "high demand" errors are usually brief
    res = await model.generateContent(parts);
  }
  const source = res.response.inferenceSource || (where === 'cloud' ? 'in_cloud' : 'on_device');
  const raw = parseModelJson(res.response.text());

  // Code, not AI, decides whether each date is real: it must appear in the document's text, on a line
  // about that task. These checks run on the reading in the letter's own words, BEFORE any translation.
  let reading = normalizeReading(raw, source);
  if (input.text && !input.file) reading = checkPastedDeadlines(reading, input.text);
  else reading = { ...reading, actions: reading.actions.map((a) => (a.due ? { ...a, dateCheck: 'photo' } : a)) };
  reading = toSuggestions(reading); // no deadline is set until the caregiver confirms it
  if (input.text && !input.file) {
    reading = attachDeadlineSources(reading, input.text);
    reading.warnings = deadlineWarnings(reading, input.text);
  } else {
    reading.warnings = deadlineWarnings(reading, '', { photo: true });
  }
  reading.lang = 'en';

  // Spanish is a second step on the SAME side (device stays device, cloud stays cloud); dates stay as checked.
  if (lang === 'es' && raw) {
    const plain = { kind: reading.kind, summary: reading.summary, questions: reading.questions, actions: reading.actions.map((a) => ({ title: a.title, due: a.due, type: a.type })) };
    const tr = await deviceLimit(model.generateContent(translatePrompt(plain) + hint));
    reading = { ...mergeTranslation(reading, parseModelJson(tr.response.text())), lang: 'es', en: reading };
  }
  reading.ms = Math.round(performance.now() - started);
  return reading;
}

/**
 * The caregiver switched language after a reading: translate the result on the SAME side it was read
 * (private reads stay on the device; a cloud read the caregiver already allowed stays in the cloud).
 * Dates, types and date checks come from the original reading; only the words change.
 */
export async function translateReading(reading, lang) {
  if (!reading || reading.lang === lang) return reading;
  if (lang === 'en' && reading.en) return reading.en;
  if (lang !== 'es') return reading;
  const m = getModels();
  if (!m) return reading;
  const cloud = reading.source === 'in_cloud';
  const model = cloud ? m.cloudReader : m.privateReader;
  const plain = { kind: reading.kind, summary: reading.summary, questions: reading.questions, actions: reading.actions.map((a) => ({ title: a.title, due: a.due, type: a.type })) };
  const call = model.generateContent(translatePrompt(plain) + (cloud ? CLOUD_JSON_HINT : ''));
  const tr = await (cloud ? call : Promise.race([call, new Promise((_, reject) => { setTimeout(() => reject(new Error('device-timeout')), 90000); })]));
  return { ...mergeTranslation(reading, parseModelJson(tr.response.text())), lang: 'es', en: reading };
}

/** Cloud writes the family update from approved task lines only. */
export async function writeFamilyUpdate(tasks, lang, parentName) {
  const m = getModels();
  if (!m) throw new Error('not-configured');
  const { lines, names } = pseudonymize(tasks); // names stay on this device
  // Up to two cloud drafts inside one 20 s limit. Each is checked BEFORE names are restored (placeholders,
  // dates that must be on a task); if neither passes, or the cloud can't be reached, code writes it.
  const deadline = Date.now() + 20000;
  let reached = false;
  let cleaned = null;
  for (let attempt = 0; attempt < 2 && !cleaned && Date.now() < deadline; attempt += 1) {
    try {
      const left = deadline - Date.now();
      const timeout = new Promise((_, reject) => { setTimeout(() => reject(new Error('timeout')), left); });
      const res = await Promise.race([m.familyWriter.generateContent(familyUpdatePrompt(lines, lang)), timeout]);
      reached = true;
      cleaned = cleanUpdate(res.response.text(), tasks);
    } catch (e) {
      // Google sometimes answers 500 "high demand"; try once more after a short pause. A timeout ends it.
      if (String(e?.message) === 'timeout' || Date.now() > deadline - 2000) break;
      await new Promise((r) => { setTimeout(r, 800); });
    }
  }
  const source = reached ? 'in_cloud' : 'code';
  const body = cleaned ? restoreNames(cleaned, names, parentName, lang) : codeUpdate(tasks, parentName, lang);
  return { text: finishUpdate(body, tasks, lang), source, byCode: !cleaned };
}
