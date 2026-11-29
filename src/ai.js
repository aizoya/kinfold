// Firebase AI Logic wiring: three models, three different privacy rules.
//
//  privateReader  ONLY_ON_DEVICE  raw paperwork (names, diagnoses, member IDs). Never leaves the device.
//  cloudReader    ONLY_IN_CLOUD   used ONLY after the caregiver taps "Read it in the cloud" on a device
//                                 without an on-device model (phones, older laptops). Explicit consent.
//  familyWriter   ONLY_IN_CLOUD   sees only the short task lines the caregiver approved for the family.
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import {
  READ_SCHEMA, readPrompt, translatePrompt, familyUpdatePrompt, parseModelJson, normalizeReading, verifyDates,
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
    familyWriter: getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: { model: CLOUD_MODEL, generationConfig: { temperature: 0.6 } },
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
/**
 * Wake the on-device model in the background as soon as the page opens. The first session in a
 * browser takes ~40-70 s on a 2019 Intel Mac; once one is alive, Firebase AI Logic's own
 * per-request sessions start in seconds. Only runs when the model is already downloaded.
 */
export async function warmDevice() {
  if (warmSession || typeof LanguageModel === 'undefined') return !!warmSession;
  if ((await deviceStatus()) !== 'available') return false;
  warmSession = await LanguageModel.create({
    expectedInputs: [{ type: 'text' }, { type: 'image' }],
    expectedOutputs: [{ type: 'text', languages: ['en', 'es'] }],
  });
  return true;
}

/** Download / warm the on-device model. Chrome requires this after a user click. */
export async function prepareDevice(onProgress) {
  const m = getModels();
  if (!m) throw new Error('not-configured');
  await m.privateReader.initializeDeviceModel?.(onProgress);
}

async function filePart(file) {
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
  let raw = parseModelJson(await s.prompt(`${readPrompt()}\n\nDOCUMENT:\n${input.text}`, { responseConstraint: READ_SCHEMA }));
  if (lang === 'es' && raw) {
    const tr = parseModelJson(await s.prompt(translatePrompt(raw), { responseConstraint: READ_SCHEMA }));
    if (tr) raw = { ...tr, actions: (tr.actions || []).map((a, i) => ({ ...a, due: raw.actions?.[i]?.due ?? null })) };
  }
  s.destroy();
  const reading = verifyDates(normalizeReading(raw, 'on_device'), input.text);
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
  const res = await model.generateContent(parts);
  const source = res.response.inferenceSource || (where === 'cloud' ? 'in_cloud' : 'on_device');
  let raw = parseModelJson(res.response.text());

  // Spanish is a second step on the SAME side (device stays device, cloud stays cloud).
  if (lang === 'es' && raw) {
    const tr = await model.generateContent(translatePrompt(raw) + hint);
    const translated = parseModelJson(tr.response.text());
    if (translated) raw = { ...translated, actions: (translated.actions || []).map((a, i) => ({ ...a, due: raw.actions?.[i]?.due ?? null })) };
  }

  // Code, not AI, decides whether each date is real: it must appear in the document's text.
  let reading = normalizeReading(raw, source);
  if (input.text && !input.file) reading = verifyDates(reading, input.text);
  else reading = { ...reading, actions: reading.actions.map((a) => (a.due ? { ...a, dateCheck: 'photo' } : a)) };
  reading.ms = Math.round(performance.now() - started);
  return reading;
}

/** Cloud writes the family update from approved task lines only. */
export async function writeFamilyUpdate(tasks, lang, parentName) {
  const m = getModels();
  if (!m) throw new Error('not-configured');
  const lines = tasks.map((t) => ({ task: t.title, due: t.due, done: t.done, who: t.owner || null }));
  const res = await m.familyWriter.generateContent(familyUpdatePrompt(lines, lang, parentName));
  return { text: res.response.text().trim(), source: res.response.inferenceSource || 'in_cloud' };
}
