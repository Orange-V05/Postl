/** How long a Firestore write may wait for the server before the UI gives up on it. */
export const FIRESTORE_WRITE_TIMEOUT_MS = 15_000;

export class FirestoreTimeoutError extends Error {
  constructor(ms: number) {
    super(`Firestore did not respond within ${Math.round(ms / 1000)} seconds.`);
    this.name = 'FirestoreTimeoutError';
  }
}

/**
 * Firestore write promises settle only when the server acknowledges the write. If the connection is
 * blocked, or the project has no database, they never settle. Race the write against a timer so
 * the UI can stop spinning and say so. The SDK keeps the write queued, so it may still land later.
 */
export function withFirestoreTimeout<T>(write: Promise<T>, ms: number = FIRESTORE_WRITE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new FirestoreTimeoutError(ms)), ms);
  });
  return Promise.race([write, timeout]).finally(() => clearTimeout(timer));
}

/**
 * The message to show when a save fails, with specific ones for a timeout and for a write the
 * security rules refused (a field past its cap in firestore.rules, or the user is signed out).
 */
export function describeSaveError(err: unknown): string {
  if (err instanceof FirestoreTimeoutError) {
    return 'Saving timed out after 15 seconds: the database did not respond. Check your connection and try again. If it keeps happening, the Firestore database may not be set up for this project.';
  }
  if (err && typeof err === 'object' && (err as { code?: unknown }).code === 'permission-denied') {
    return "Couldn't save: one of the fields is longer than POSTL allows, or you're signed out. Shorten it and try again.";
  }
  return 'Failed to save. Please try again.';
}
