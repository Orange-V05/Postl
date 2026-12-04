import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFlag } from './flags';

describe('readFlag', () => {
  it('a default-off flag turns on only for exactly "true"', () => {
    expect(readFlag(undefined, false)).toBe(false);
    expect(readFlag('', false)).toBe(false);
    expect(readFlag('1', false)).toBe(false);
    expect(readFlag('true', false)).toBe(true);
  });

  it('a default-on flag turns off only for exactly "false"', () => {
    expect(readFlag(undefined, true)).toBe(true);
    expect(readFlag('', true)).toBe(true);
    expect(readFlag('true', true)).toBe(true);
    expect(readFlag('false', true)).toBe(false);
  });
});

describe('flags.dataControls (spec 012, switched on after QA and review)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const load = async () => (await import('./flags')).flags.dataControls;

  it('is on by default', async () => {
    vi.stubEnv('VITE_FLAG_DATA_CONTROLS', undefined);
    vi.resetModules();
    expect(await load()).toBe(true);
  });

  it('VITE_FLAG_DATA_CONTROLS=false turns it off', async () => {
    vi.stubEnv('VITE_FLAG_DATA_CONTROLS', 'false');
    vi.resetModules();
    expect(await load()).toBe(false);
  });
});

describe('flags.firstRun (specs 018, 019, off while it is built)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const load = async () => (await import('./flags')).flags.firstRun;

  it.each([[undefined], [''], ['1'], ['TRUE']])('is off when VITE_FLAG_FIRST_RUN is %s', async (value) => {
    vi.stubEnv('VITE_FLAG_FIRST_RUN', value);
    vi.resetModules();
    expect(await load()).toBe(false);
  });

  it('VITE_FLAG_FIRST_RUN=true turns it on, and the emulated stack sets it', async () => {
    vi.stubEnv('VITE_FLAG_FIRST_RUN', 'true');
    vi.resetModules();
    expect(await load()).toBe(true);
    const { EMULATOR_WEB_ENV } = await import('./emulatorWebEnv');
    expect(EMULATOR_WEB_ENV.VITE_FLAG_FIRST_RUN).toBe('true');
  });
});

describe('flags.campaigns (spec 022, off is the intended state)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const load = async () => (await import('./flags')).flags.campaigns;

  it.each([[undefined], [''], ['1'], ['TRUE'], ['false']])('is off when VITE_FLAG_CAMPAIGNS is %s', async (value) => {
    vi.stubEnv('VITE_FLAG_CAMPAIGNS', value);
    vi.resetModules();
    expect(await load()).toBe(false);
  });

  it('VITE_FLAG_CAMPAIGNS=true turns it on', async () => {
    vi.stubEnv('VITE_FLAG_CAMPAIGNS', 'true');
    vi.resetModules();
    expect(await load()).toBe(true);
  });
});
