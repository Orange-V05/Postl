import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import { getAuth, Auth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, Firestore, connectFirestoreEmulator } from 'firebase/firestore';
import { validateFirebaseClientConfig } from './config/firebaseConfig';
import { firebaseEmulatorSettings } from './config/firebaseEmulators';

export const firebaseConfigState = validateFirebaseClientConfig(import.meta.env, Boolean(import.meta.env.PROD));
export const firebaseConfigError = firebaseConfigState.userMessage;
export const firebaseConfigDeveloperError = firebaseConfigState.developerMessage;
export const firebaseReady = firebaseConfigState.ready;

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (firebaseReady && firebaseConfigState.config) {
  app = getApps()[0] ?? initializeApp(firebaseConfigState.config);
  authInstance = getAuth(app);
  dbInstance = getFirestore(app);

  // Dev only: Vite replaces import.meta.env.DEV with false in builds, so this branch is not shipped.
  if (import.meta.env.DEV) {
    const emulators = firebaseEmulatorSettings(import.meta.env);
    if (emulators.use) {
      const g = globalThis as typeof globalThis & { __postlEmulatorsConnected?: boolean };
      // HMR can re-run this module; Firestore throws if it is connected again after use.
      if (!g.__postlEmulatorsConnected) {
        connectAuthEmulator(authInstance, emulators.authUrl, { disableWarnings: true });
        connectFirestoreEmulator(dbInstance, emulators.firestoreHost, emulators.firestorePort);
        g.__postlEmulatorsConnected = true;
      }
      console.info(`POSTL: using Firebase emulators (project ${firebaseConfigState.config.projectId})`);
      if (typeof document !== 'undefined') document.documentElement.dataset.firebaseEmulators = firebaseConfigState.config.projectId;
    } else if (emulators.reason === 'emulator_needs_demo_project') {
      console.error('POSTL: VITE_USE_FIREBASE_EMULATORS is set but the project id does not start with "demo-", so the Firebase emulators were not used (emulator_needs_demo_project). Run `npm run dev:emulated:web` instead.');
    }
  }

  if (typeof window !== 'undefined' && firebaseConfigState.config.measurementId && !import.meta.env.DEV && !import.meta.env.TEST) {
    isSupported().then((supported) => {
      if (supported && app) getAnalytics(app);
    }).catch(() => {
      // Analytics should never break authentication, Firestore, rendering, or tests.
    });
  }
} else if (import.meta.env.DEV) {
  console.warn(firebaseConfigDeveloperError);
}

export const auth = authInstance;
export const db = dbInstance;
export const firebaseApp = app;
