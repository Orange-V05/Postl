// Web settings for `vite --mode emulator` (npm run dev:emulated:web). Not secrets: the local
// emulators accept any key, and the demo- project id makes the Firebase SDK refuse to reach Google.
// vite.config.ts puts these into process.env for that mode only, where they take priority over
// .env.local. Measurement id and API base URL are blank so the real values cannot leak in, and the
// /api proxy then reaches the emulated backend. The key differs from the real one, so the browser
// keeps the emulated session apart from the real one.
// Not imported by the app, so none of this is in the bundle.
export const EMULATOR_MODE = 'emulator';

export const EMULATOR_WEB_ENV: Readonly<Record<string, string>> = Object.freeze({
  VITE_USE_FIREBASE_EMULATORS: 'true',
  VITE_FIREBASE_API_KEY: 'demo-api-key-emulator-only-not-a-secret',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-postl.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'demo-postl',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo-postl.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
  VITE_FIREBASE_APP_ID: '1:000000000000:web:demopostlemulator',
  VITE_FIREBASE_MEASUREMENT_ID: '',
  VITE_API_BASE_URL: '',
  // Flagged features are on in the emulated stack so qa-user can test them; production defaults stay in code.
  VITE_FLAG_DATA_CONTROLS: 'true',
  VITE_FLAG_FIRST_RUN: 'true',
});
