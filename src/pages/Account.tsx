import React, { useContext, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, Trash2, X } from "lucide-react";
import { AuthContext } from "../context/AuthContext";
import { setFlashNotice } from "../lib/flashNotice";
import { ApiClientError, deleteAccount, describeApiError, downloadAccountData } from "../api/client";

// Spec 012 (flag dataControls): "Your data". Export everything POSTL stores, or delete the account.

export const ACCOUNT_DELETED_NOTICE = "Your account and all your POSTL data were deleted.";
const CONFIRM_WORD = "DELETE";

export const EXPORT_TIMEOUT_MESSAGE = "The download took too long. Try again.";
export const DELETE_TIMEOUT_MESSAGE = "POSTL didn't hear back in time. Some of your data may already be deleted — pressing Delete everything again is safe.";
export const DELETE_RETRY_HINT = "Pressing Delete everything again is safe: it only removes what is left.";

// describeApiError's timeout text is about the AI; these actions are not, so they get their own.
function isTimeout(err: unknown) {
  return err instanceof ApiClientError && err.code === "request_timeout";
}

export function describeExportError(err: unknown, fallback: string) {
  return isTimeout(err) ? EXPORT_TIMEOUT_MESSAGE : describeApiError(err, fallback);
}

export function describeDeleteError(err: unknown, fallback: string) {
  // The timeout text already says that retrying is safe.
  if (isTimeout(err)) return DELETE_TIMEOUT_MESSAGE;
  const message = describeApiError(err, fallback);
  // Some messages already say retrying is safe; don't say it twice.
  return /again is safe/i.test(message) ? message : `${message} ${DELETE_RETRY_HINT}`;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const WHAT_WE_DELETE = [
  "Your drafts and their scores",
  "Your voices, with their writing samples and voice profiles",
  "Your campaigns",
  "Feedback you sent",
  "Your daily usage counts",
  "Your sign-in account",
];

const Account: React.FC = () => {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  const [download, setDownload] = useState<{ status: "idle" | "working" | "done" | "error"; message?: string }>({ status: "idle" });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descId = useId();
  const inputId = useId();

  const closeDialog = () => {
    if (deleting) return;
    setDialogOpen(false);
    setTyped("");
    setDeleteError("");
    // Focus returns to the button that opened the dialog.
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (!dialogOpen) return;
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      // Keep Tab inside the dialog.
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])"));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // closeDialog reads `deleting`; re-bind when it changes.
  }, [dialogOpen, deleting]);

  const handleDownload = async () => {
    setDownload({ status: "working" });
    try {
      const token = (await auth?.getToken()) ?? null;
      const { blob, filename } = await downloadAccountData(token);
      saveBlob(blob, filename);
      setDownload({ status: "done", message: `Saved ${filename}.` });
    } catch (err) {
      setDownload({ status: "error", message: describeExportError(err, "POSTL could not reach the server to prepare your file. Try again in a moment.") });
    }
  };

  const handleDelete = async () => {
    if (typed !== CONFIRM_WORD || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const token = (await auth?.getToken()) ?? null;
      await deleteAccount(token);
    } catch (err) {
      setDeleting(false);
      setDeleteError(describeDeleteError(err, "POSTL could not reach the server."));
      return;
    }
    // The notice goes to sessionStorage first, so that whichever happens first (this navigation, or
    // PrivateRoute reacting to the sign-out) the user lands on "/" and App shows it once.
    setFlashNotice(ACCOUNT_DELETED_NOTICE);
    navigate("/", { replace: true });
    try {
      // logout() signs out and clears the local store (recent prompts, usage counts, preferences).
      await auth?.logout();
    } catch {
      // The account is already gone on the server; signing out locally is best effort.
    }
  };

  const sectionTitle = "text-[15px] font-medium text-[var(--text-color)]";
  const body = "mt-1.5 text-sm leading-relaxed text-[var(--muted-color)]";
  const secondaryButton =
    "inline-flex h-10 items-center gap-2 rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-4 text-sm font-medium text-[var(--text-color)] transition-colors hover:bg-[var(--surface-2)] disabled:opacity-50";
  const dangerButton =
    "inline-flex h-10 items-center gap-2 rounded-lg bg-danger px-4 text-sm font-medium text-on-danger transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="page-container min-h-screen">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-16 sm:px-6">
        <header>
          <h1 className="text-2xl font-medium tracking-tight text-[var(--text-color)] sm:text-3xl">Your data</h1>
          <p className={body}>
            Take a copy of everything POSTL keeps about you, or delete your account and all of it.
            {auth?.user?.email && <> Signed in as <span className="text-[var(--text-color)]">{auth.user.email}</span>.</>}
          </p>
        </header>

        <section className="glass-panel rounded-2xl p-6" aria-labelledby="download-title">
          <h2 id="download-title" className={sectionTitle}>Download my data</h2>
          <p className={body}>
            One JSON file with your drafts, your voices and their voice profiles, your campaigns, the feedback you sent,
            your daily usage counts, and your account email, sign-up date and last sign-in time.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={handleDownload} disabled={download.status === "working"} className={secondaryButton}>
              <Download size={16} strokeWidth={1.75} />
              {download.status === "working" ? "Preparing your file…" : "Download my data"}
            </button>
            <p role="status" aria-live="polite" className={`text-sm ${download.status === "error" ? "text-danger" : "text-[var(--muted-color)]"}`}>
              {download.status === "done" || download.status === "error" ? download.message : ""}
            </p>
          </div>
        </section>

        <section className="glass-panel rounded-2xl p-6" aria-labelledby="delete-title">
          <h2 id="delete-title" className={sectionTitle}>Delete my account and data</h2>
          <p className={body}>
            Removes your sign-in account and everything POSTL stores for it. This cannot be undone.
          </p>
          <div className="mt-4">
            <button ref={triggerRef} type="button" onClick={() => setDialogOpen(true)} className={dangerButton}>
              <Trash2 size={16} strokeWidth={1.75} />
              Delete my account…
            </button>
          </div>
        </section>
      </div>

      {dialogOpen && (
        <div className="fixed inset-0 z-[200] grid place-items-center px-4">
          <div className="absolute inset-0 frost" aria-hidden="true" onClick={closeDialog} />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            className="glass-panel relative w-full max-w-md rounded-2xl p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id={titleId} className="text-lg font-medium text-[var(--text-color)]">Delete your account?</h2>
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Close"
                className="grid h-8 w-8 place-items-center rounded-lg text-[var(--muted-color)] hover:bg-[var(--surface-2)] hover:text-[var(--text-color)]"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
            <div id={descId}>
              <p className={body}>This permanently deletes:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--muted-color)]">
                {WHAT_WE_DELETE.map((item) => <li key={item}>{item}</li>)}
              </ul>
              <p className={body}>
                It cannot be undone. If you want a copy, download your data first.
              </p>
            </div>
            <label htmlFor={inputId} className="mt-4 block text-xs font-medium text-[var(--muted-color)]">
              Type {CONFIRM_WORD} to confirm
            </label>
            <input
              id={inputId}
              ref={inputRef}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={deleting}
              className="mt-1.5 h-10 w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3 text-sm text-[var(--text-color)]"
            />
            {deleteError && (
              <p role="alert" className="mt-3 text-sm text-danger">
                {deleteError}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={closeDialog} disabled={deleting} className={secondaryButton}>Cancel</button>
              <button type="button" onClick={handleDelete} disabled={typed !== CONFIRM_WORD || deleting} className={dangerButton}>
                {deleting ? "Deleting…" : "Delete everything"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Account;
