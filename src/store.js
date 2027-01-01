// Family plan storage. Only approved task lines are ever stored: never documents, never readings.
// With Firebase configured: Firestore, shared by a private circle link (anonymous sign-in).
// Without it: this browser only (localStorage), so the app still works end to end.
import { getAuth, signInAnonymously } from 'firebase/auth';
import {
  getFirestore, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp, setDoc, getDoc,
} from 'firebase/firestore';
import { firebaseApp } from './firebase.js';
import { toFamilyTask, shareBlockReason, cleanName } from './logic.js';

const LS = 'kinfold.tasks.v1';

export function circleIdFromUrl() {
  const m = location.hash.match(/circle=([A-Za-z0-9]{12,40})/);
  return m ? m[1] : null;
}

export function newCircleId() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return [...a].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
}

async function cloud() {
  const app = firebaseApp();
  if (!app) return null;
  const auth = getAuth(app);
  if (!auth.currentUser) await signInAnonymously(auth);
  return { db: getFirestore(app), uid: auth.currentUser.uid };
}

/** Subscribe to the family plan. Returns an unsubscribe function. */
export async function watchTasks(circleId, onChange, isCancelled = () => false, onError = () => {}) {
  const c = circleId ? await cloud().catch(() => null) : null;
  if (isCancelled()) return () => {};
  if (!c) {
    const read = () => onChange(JSON.parse(localStorage.getItem(LS) || '[]'), 'local');
    read();
    const h = (e) => e.key === LS && read();
    addEventListener('storage', h);
    return () => removeEventListener('storage', h);
  }
  return onSnapshot(collection(c.db, 'circles', circleId, 'tasks'), (snap) => {
    onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() })), 'cloud');
  }, onError);
}

export async function ensureCircle(circleId) {
  const c = await cloud();
  if (!c) return false;
  const ref = doc(c.db, 'circles', circleId);
  // Rules allow creating a circle once, never rewriting it: re-sharing an existing link must not write.
  if (!(await getDoc(ref)).exists()) await setDoc(ref, { createdAt: serverTimestamp() });
  return true;
}

export function localTasks() { return JSON.parse(localStorage.getItem(LS) || '[]'); }
export function clearLocalTasks() { localStorage.removeItem(LS); }

export async function addTask(circleId, action, who) {
  const reason = shareBlockReason(action.title) || shareBlockReason(who || 'ok-name');
  if (reason) throw new Error(`blocked:${reason}`);
  const task = toFamilyTask(action, cleanName(who));
  const c = circleId ? await cloud() : null;
  if (!c) {
    const all = JSON.parse(localStorage.getItem(LS) || '[]');
    all.push({ id: crypto.randomUUID(), ...task });
    localStorage.setItem(LS, JSON.stringify(all));
    dispatchEvent(new StorageEvent('storage', { key: LS }));
    return;
  }
  await addDoc(collection(c.db, 'circles', circleId, 'tasks'), { ...task, createdAt: serverTimestamp() });
}

export async function patchTask(circleId, id, patch) {
  const c = circleId ? await cloud() : null;
  if (!c) {
    const safePatch = { ...patch };
    if ('doneBy' in safePatch) safePatch.doneBy = cleanName(safePatch.doneBy);
    const all = JSON.parse(localStorage.getItem(LS) || '[]').map((t) => (t.id === id ? { ...t, ...safePatch } : t));
    localStorage.setItem(LS, JSON.stringify(all));
    dispatchEvent(new StorageEvent('storage', { key: LS }));
    return;
  }
  // Completion metadata stays on the task line; letter text never enters this patch.
  const safePatch = { ...patch };
  if ('doneBy' in safePatch) safePatch.doneBy = cleanName(safePatch.doneBy);
  await updateDoc(doc(c.db, 'circles', circleId, 'tasks', id), safePatch);
}

export async function removeTask(circleId, id) {
  const c = circleId ? await cloud() : null;
  if (!c) {
    const all = JSON.parse(localStorage.getItem(LS) || '[]').filter((t) => t.id !== id);
    localStorage.setItem(LS, JSON.stringify(all));
    dispatchEvent(new StorageEvent('storage', { key: LS }));
    return;
  }
  await deleteDoc(doc(c.db, 'circles', circleId, 'tasks', id));
}
