// A one-time notice that survives a sign-out redirect (spec 012: "Your account ... were deleted.").
// Kept in sessionStorage, not in history state, so PrivateRoute's redirect cannot drop it and
// Back or a reload cannot show it again: App takes (reads and removes) it once.

const KEY = 'postl-flash-notice';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function setFlashNotice(text: string) {
  try {
    storage()?.setItem(KEY, text);
  } catch {
    // Storage full or blocked: the notice is a courtesy, not required.
  }
}

/** True while a notice is waiting; PrivateRoute then sends a signed-out user to "/" instead of /login. */
export function hasFlashNotice() {
  try {
    return Boolean(storage()?.getItem(KEY));
  } catch {
    return false;
  }
}

export function takeFlashNotice(): string | null {
  try {
    const s = storage();
    const text = s?.getItem(KEY) || null;
    if (text) s?.removeItem(KEY);
    return text;
  } catch {
    return null;
  }
}
