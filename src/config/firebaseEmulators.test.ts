import { describe, expect, it } from 'vitest';
import { firebaseEmulatorSettings } from './firebaseEmulators';

const USE = { use: true, authUrl: 'http://127.0.0.1:9099', firestoreHost: '127.0.0.1', firestorePort: 8080 };
const DEV = { DEV: true, PROD: false };
const FLAG = { VITE_USE_FIREBASE_EMULATORS: 'true' };
const DEMO = { VITE_FIREBASE_PROJECT_ID: 'demo-postl' };
const REAL = { VITE_FIREBASE_PROJECT_ID: 'postl-0' };

describe('firebaseEmulatorSettings', () => {
  it('uses the emulators only in dev, with the flag, and with a demo- project', () => {
    expect(firebaseEmulatorSettings({ ...DEV, ...FLAG, ...DEMO })).toEqual(USE);
  });

  it('never in a production build, even with the flag and a demo- project', () => {
    expect(firebaseEmulatorSettings({ DEV: false, PROD: true, ...FLAG, ...DEMO })).toEqual({ use: false, reason: 'not_dev' });
  });

  it('never when DEV and PROD are both set, or DEV is missing or not the boolean true', () => {
    expect(firebaseEmulatorSettings({ DEV: true, PROD: true, ...FLAG, ...DEMO })).toEqual({ use: false, reason: 'not_dev' });
    expect(firebaseEmulatorSettings({ ...FLAG, ...DEMO })).toEqual({ use: false, reason: 'not_dev' });
    expect(firebaseEmulatorSettings({ DEV: 'true', PROD: false, ...FLAG, ...DEMO })).toEqual({ use: false, reason: 'not_dev' });
  });

  it('not without the flag, or with any flag value other than "true"', () => {
    expect(firebaseEmulatorSettings({ ...DEV, ...DEMO })).toEqual({ use: false, reason: 'flag_off' });
    expect(firebaseEmulatorSettings({ ...DEV, ...DEMO, VITE_USE_FIREBASE_EMULATORS: 'false' })).toEqual({ use: false, reason: 'flag_off' });
    expect(firebaseEmulatorSettings({ ...DEV, ...DEMO, VITE_USE_FIREBASE_EMULATORS: '1' })).toEqual({ use: false, reason: 'flag_off' });
    expect(firebaseEmulatorSettings({ ...DEV, ...REAL })).toEqual({ use: false, reason: 'flag_off' });
  });

  it('the flag is not enough: a real or missing project id gives emulator_needs_demo_project', () => {
    expect(firebaseEmulatorSettings({ ...DEV, ...FLAG, ...REAL })).toEqual({ use: false, reason: 'emulator_needs_demo_project' });
    expect(firebaseEmulatorSettings({ ...DEV, ...FLAG })).toEqual({ use: false, reason: 'emulator_needs_demo_project' });
    expect(firebaseEmulatorSettings({ ...DEV, ...FLAG, VITE_FIREBASE_PROJECT_ID: 'postl-demo-1' })).toEqual({ use: false, reason: 'emulator_needs_demo_project' });
  });
});
