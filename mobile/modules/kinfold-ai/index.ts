import { requireOptionalNativeModule } from 'expo';

export type OnDeviceStatus = 'available' | 'notEnabled' | 'notReady' | 'unsupported';

type Native = {
  recognizeText(uri: string): Promise<string>;
  onDeviceStatus(): OnDeviceStatus;
  readOnDevice(instructions: string, prompt: string): Promise<string>;
};

// Optional so the JS still loads in Expo Go or on Android, where this iOS module is absent.
const native = requireOptionalNativeModule<Native>('KinfoldAi');

export const hasNativeReader = native != null;

/** Apple Vision text recognition on the iPhone. The photo never leaves the phone. */
export function recognizeText(uri: string): Promise<string> {
  if (!native) return Promise.reject(new Error('native-missing'));
  return native.recognizeText(uri);
}

export function onDeviceStatus(): OnDeviceStatus {
  return native ? native.onDeviceStatus() : 'unsupported';
}

/** Apple's on-device model (Foundation Models). Never falls back to the cloud by itself. */
export function readOnDevice(instructions: string, prompt: string): Promise<string> {
  if (!native) return Promise.reject(new Error('native-missing'));
  return native.readOnDevice(instructions, prompt);
}
