import { describe, it, expect, vi, afterEach } from 'vitest';
import { withFirestoreTimeout, FirestoreTimeoutError, describeSaveError } from './firestoreTimeout';

afterEach(() => { vi.useRealTimers(); });

describe('withFirestoreTimeout', () => {
  it('passes through a write that settles in time', async () => {
    await expect(withFirestoreTimeout(Promise.resolve('ok'), 50)).resolves.toBe('ok');
  });

  it('passes through a write that fails in time', async () => {
    await expect(withFirestoreTimeout(Promise.reject(new Error('denied')), 50)).rejects.toThrow('denied');
  });

  it('rejects with FirestoreTimeoutError when the write never settles', async () => {
    vi.useFakeTimers();
    const pending = withFirestoreTimeout(new Promise(() => {}));
    vi.advanceTimersByTime(15_000);
    await expect(pending).rejects.toBeInstanceOf(FirestoreTimeoutError);
  });
});

describe('describeSaveError', () => {
  it('names the timeout and gives the generic message otherwise', () => {
    expect(describeSaveError(new FirestoreTimeoutError(15_000))).toMatch(/timed out after 15 seconds/);
    expect(describeSaveError(new Error('x'))).toBe('Failed to save. Please try again.');
  });

  it('explains a write the security rules refused', () => {
    const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    expect(describeSaveError(denied)).toBe(
      "Couldn't save: one of the fields is longer than POSTL allows, or you're signed out. Shorten it and try again.",
    );
    const unavailable = Object.assign(new Error('offline'), { code: 'unavailable' });
    expect(describeSaveError(unavailable)).toBe('Failed to save. Please try again.');
  });
});
