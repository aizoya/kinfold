// Firebase AI Logic wiring: three models, three different privacy rules.
//
//  privateReader  ONLY_ON_DEVICE  raw paperwork (names, diagnoses, member IDs). Never leaves the device.
//  cloudReader    ONLY_IN_CLOUD   used ONLY after the caregiver taps "Read it in the cloud" on a device
//                                 without an on-device model (phones, older laptops). Explicit consent.
//  familyWriter   PREFER_IN_CLOUD sees only the short task lines the caregiver approved for the family.
//                                 Gemini in the cloud writes it; offline it falls back to Gemini Nano on the device.
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import {
  READ_SCHEMA, readPrompt, translatePrompt, familyUpdatePrompt, parseModelJson, normalizeReading, verifyDates,
  mergeTranslation, pseudonymize, restoreNames, finishUpdate, cleanUpdate, codeUpdate,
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
      mode: InferenceMode.PREFER_IN_CLOUD,
      inCloudParams: { model: CLOUD_MODEL, generationConfig: { temperature: 0.4 } },
      onDeviceParams: { createOptions: { expectedOutputs: [{ type: 'text', languages: ['en', 'es'] }] } },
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
  let raw = parseModelJson(await s.prompt(`${readPrompt()}\n\nDOCUMENT:\n${input.text}`, { responseConstraint: READ_SCHEMA }));
  if (lang === 'es' && raw) raw = mergeTranslation(raw, parseModelJson(await s.prompt(translatePrompt(raw), { responseConstraint: READ_SCHEMA })));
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
    raw = mergeTranslation(raw, parseModelJson(tr.response.text()));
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
  const { lines, names } = pseudonymize(tasks); // names stay on this device
  const res = await m.familyWriter.generateContent(familyUpdatePrompt(lines, lang));
  // Check the placeholders BEFORE restoring names, then restore; if the model's text fails, code writes it.
  const cleaned = cleanUpdate(res.response.text());
  const body = cleaned ? restoreNames(cleaned, names, parentName, lang) : codeUpdate(tasks, parentName, lang);
  return { text: finishUpdate(body, tasks, lang), source: res.response.inferenceSource || 'in_cloud', byCode: !cleaned };
}
