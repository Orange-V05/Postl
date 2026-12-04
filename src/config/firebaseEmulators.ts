import type { EnvLike } from './firebaseConfig';

export type FirebaseEmulatorSettings =
  | { use: true; authUrl: string; firestoreHost: string; firestorePort: number }
  | { use: false; reason: 'not_dev' | 'flag_off' | 'emulator_needs_demo_project' };

/**
 * Whether the web app should talk to the local Firebase emulators (project demo-postl) instead of
 * real Firebase. Only in a dev server, only when asked, and only with a `demo-` project id: a
 * `demo-` project makes the SDK refuse to reach any real Google resource. The flag alone is not enough.
 */
export function firebaseEmulatorSettings(env: EnvLike): FirebaseEmulatorSettings {
  if (env.DEV !== true || env.PROD === true) return { use: false, reason: 'not_dev' };
  if (env.VITE_USE_FIREBASE_EMULATORS !== 'true') return { use: false, reason: 'flag_off' };
  const projectId = typeof env.VITE_FIREBASE_PROJECT_ID === 'string' ? env.VITE_FIREBASE_PROJECT_ID.trim() : '';
  if (!projectId.startsWith('demo-')) return { use: false, reason: 'emulator_needs_demo_project' };
  return { use: true, authUrl: 'http://127.0.0.1:9099', firestoreHost: '127.0.0.1', firestorePort: 8080 };
}
