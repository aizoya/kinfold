// Kinfold for iPhone: the same three privacy rules as the web app (../src/ai.js).
//
//  1. Apple Vision reads the photo ON THE PHONE (modules/kinfold-ai). The photo never leaves it.
//  2. Apple's on-device model (Foundation Models) reads the text where Apple Intelligence is on.
//  3. Otherwise ONLY the text goes to Gemini through Firebase AI Logic, and only after the caregiver
//     taps "Yes, read it in the cloud". App Check (App Attest) protects the Gemini API.
// Code, not AI, then checks every date against the text (the shared logic.js), and Kinfold never sets a
// deadline by itself: a checked date is only a SUGGESTION until the caregiver taps it.
import { getApp } from '@react-native-firebase/app';
import { initializeAppCheck, ReactNativeFirebaseAppCheckProvider, type AppCheck } from '@react-native-firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend } from '@react-native-firebase/ai';
import { onDeviceStatus, readOnDevice } from '../modules/kinfold-ai';
// @ts-ignore: shared plain-JS rules file
import { readPrompt, translatePrompt, mergeTranslation, parseModelJson, normalizeReading, verifyDates, tieDatesToTasks, deadlinesFromLetter, toSuggestions } from './logic';

export const CLOUD_MODEL = 'gemini-3.1-flash-lite';

export type Action = { title: string; due: string | null; type: string; suggested?: string; dateCheck?: 'verified' | 'removed' | 'suggested' | 'photo' };
export type Reading = {
  kind: string; summary: string; actions: Action[]; questions: string[];
  source: 'on_device' | 'in_cloud'; ok: boolean; datesRemoved?: number; ms?: number;
};

// The on-device model has no responseConstraint here, so the JSON shape is spelled out.
const SHAPE =
  ' Return ONLY one JSON object, no other text: {"kind": "portal_message"|"appointment"|"prescription"|"bill"|"insurance"|"test_result"|"other", ' +
  '"summary": string, "actions": [{"title": string, "due": "YYYY-MM-DD" or null, "type": "appointment"|"refill"|"payment"|"call"|"form"|"other"}], ' +
  '"questions": [string]}.';

let appCheck: AppCheck | null = null;
function cloudModel() {
  const app = getApp();
  if (!appCheck) {
    const provider = new ReactNativeFirebaseAppCheckProvider();
    provider.configure({ apple: { provider: __DEV__ ? 'debug' : 'appAttestWithDeviceCheckFallback' } });
    appCheck = initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
  }
  const ai = getAI(app, { backend: new GoogleAIBackend(), appCheck });
  return getGenerativeModel(ai, {
    model: CLOUD_MODEL,
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
  });
}

export const deviceStatus = onDeviceStatus;

function finish(raw: string, text: string, source: Reading['source'], t0: number): Reading {
  const r = normalizeReading(parseModelJson(raw), source);
  const checked = toSuggestions(deadlinesFromLetter(tieDatesToTasks(verifyDates(r, text), text), text)) as Reading;
  return { ...checked, ms: Date.now() - t0 };
}

/**
 * A private read gets 90 s, then a clear "try again". It never falls back to the cloud. The on-device
 * model can't be cancelled, so the error carries the running call as `pending` and the app waits for it.
 */
export class DeviceTimeout extends Error { constructor(public pending: Promise<void>) { super('device-timeout'); } }
function within90s<T>(call: Promise<T>, t0: number): Promise<T> {
  return Promise.race([call, new Promise<T>((_, reject) => {
    setTimeout(() => reject(new DeviceTimeout(call.then(() => {}, () => {}))), Math.max(1000, 90000 - (Date.now() - t0)));
  })]);
}

/** On the phone only. Never falls back to the cloud by itself. */
export async function readPrivately(text: string): Promise<Reading> {
  const t0 = Date.now();
  const raw = await within90s(readOnDevice(readPrompt() + SHAPE, `DOCUMENT:\n${text}`), t0);
  return finish(raw, text, 'on_device', t0);
}

/** Called only after explicit consent. Sends the recognized TEXT, never the photo. */
export async function readInCloud(text: string): Promise<Reading> {
  const t0 = Date.now();
  const result = await cloudModel().generateContent(`${readPrompt()}${SHAPE}\n\nDOCUMENT:\n${text}`);
  return finish(result.response.text(), text, 'in_cloud', t0);
}

/** Spanish is a second step on the same side (phone or cloud); dates and types stay from the original. */
export async function toSpanish(reading: Reading): Promise<Reading> {
  const plain = { kind: reading.kind, summary: reading.summary, actions: reading.actions, questions: reading.questions };
  const raw = reading.source === 'on_device'
    ? await readOnDevice('Translate faithfully.', translatePrompt(plain))
    : (await cloudModel().generateContent(translatePrompt(plain))).response.text();
  return mergeTranslation(reading, parseModelJson(raw)) as Reading;
}
