import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Account, { ACCOUNT_DELETED_NOTICE, DELETE_RETRY_HINT, DELETE_TIMEOUT_MESSAGE, EXPORT_TIMEOUT_MESSAGE, describeDeleteError, describeExportError } from './Account';
import { AuthContext } from '../context/AuthContext';
import { ApiClientError, deleteAccount, describeApiError, downloadAccountData } from '../api/client';

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return { ...actual, deleteAccount: vi.fn(), downloadAccountData: vi.fn() };
});

const mockedDelete = vi.mocked(deleteAccount);
const mockedDownload = vi.mocked(downloadAccountData);

function Home() {
  const { pathname } = useLocation();
  // The notice waits in sessionStorage for App to take it (see AccountDeleteFlow.test.tsx).
  return <p>Home at {pathname} with notice: {sessionStorage.getItem('postl-flash-notice')}</p>;
}

function renderAccount(auth = makeAuth()) {
  render(
    <MemoryRouter initialEntries={['/account']}>
      <AuthContext.Provider value={auth as any}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/account" element={<Account />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return auth;
}

function makeAuth() {
  return {
    user: { uid: 'u1', email: 'a@example.com' },
    loading: false,
    login: vi.fn(),
    logout: vi.fn(async () => {}),
    getToken: vi.fn(async () => 'token-1'),
  };
}

const openDialog = () => fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
const confirmButton = () => screen.getByRole('button', { name: 'Delete everything' });
const confirmInput = () => screen.getByLabelText('Type DELETE to confirm');

beforeEach(() => {
  mockedDelete.mockReset();
  mockedDownload.mockReset();
  sessionStorage.clear();
});

describe('Your data page', () => {
  it('the confirm button stays disabled until DELETE is typed', () => {
    renderAccount();
    openDialog();
    expect(screen.getByRole('dialog', { name: 'Delete your account?' })).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
    fireEvent.change(confirmInput(), { target: { value: 'delete' } });
    expect(confirmButton()).toBeDisabled();
    fireEvent.change(confirmInput(), { target: { value: 'DELET' } });
    expect(confirmButton()).toBeDisabled();
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    expect(confirmButton()).toBeEnabled();
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('the dialog lists what is deleted, using "voices"', () => {
    renderAccount();
    openDialog();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Your voices, with their writing samples and voice profiles');
    expect(dialog).toHaveTextContent('cannot be undone');
    expect(dialog).not.toHaveTextContent(/brand/i);
  });

  it('success calls logout and navigates to / with the notice', async () => {
    mockedDelete.mockResolvedValue({ deleted: { posts: 2, brands: 1, campaigns: 0, feedback: 0, usageQuotas: 1, users: 0 }, authDeleted: true });
    const auth = renderAccount();
    openDialog();
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    fireEvent.click(confirmButton());
    expect(await screen.findByText(`Home at / with notice: ${ACCOUNT_DELETED_NOTICE}`)).toBeInTheDocument();
    expect(mockedDelete).toHaveBeenCalledWith('token-1');
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it('a failure says what happened and that pressing Delete again is safe, without signing out', async () => {
    mockedDelete.mockRejectedValue(new ApiClientError(503, { code: 'account_delete_incomplete', message: 'Your POSTL data was deleted, but your sign-in account could not be removed yet.', retryable: true }));
    const auth = renderAccount();
    openDialog();
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    fireEvent.click(confirmButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('could not be removed yet');
    expect(alert).toHaveTextContent('Pressing Delete everything again is safe');
    expect(screen.getByRole('button', { name: 'Delete everything' })).toBeInTheDocument();
    expect(auth.logout).not.toHaveBeenCalled();
    expect(confirmButton()).toBeEnabled();
  });

  it('Escape and Cancel close the dialog and return focus to the trigger', async () => {
    renderAccount();
    const trigger = screen.getByRole('button', { name: /delete my account/i });
    openDialog();
    expect(confirmInput()).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());

    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  it('export triggers a Blob download named postl-data-…json', async () => {
    const blob = new Blob(['{"format":"postl-export"}'], { type: 'application/json' });
    mockedDownload.mockResolvedValue({ blob, filename: 'postl-data-2026-12-04.json' });
    const createObjectURL = vi.fn(() => 'blob:postl-export');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicks: HTMLAnchorElement[] = [];
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this); });

    renderAccount();
    fireEvent.click(screen.getByRole('button', { name: 'Download my data' }));
    expect(await screen.findByText('Saved postl-data-2026-12-04.json.')).toBeInTheDocument();
    expect(mockedDownload).toHaveBeenCalledWith('token-1');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toMatch(/^postl-data-.*\.json$/);
    expect(clicks[0].href).toBe('blob:postl-export');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:postl-export');
    clickSpy.mockRestore();
  });

  it('an export timeout shows download text, not the AI engine text', async () => {
    mockedDownload.mockRejectedValue(new ApiClientError(408, { code: 'request_timeout', message: 'The request timed out.', retryable: true }));
    renderAccount();
    fireEvent.click(screen.getByRole('button', { name: 'Download my data' }));
    expect(await screen.findByText(EXPORT_TIMEOUT_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/AI engine|AI took/)).not.toBeInTheDocument();
  });

  it('a delete timeout says some data may be gone and retrying is safe, once, with no AI engine text', async () => {
    mockedDelete.mockRejectedValue(new ApiClientError(408, { code: 'request_timeout', message: 'The request timed out.', retryable: true }));
    renderAccount();
    openDialog();
    fireEvent.change(confirmInput(), { target: { value: 'DELETE' } });
    fireEvent.click(confirmButton());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(DELETE_TIMEOUT_MESSAGE);
    expect(alert).not.toHaveTextContent(/AI engine|AI took|brief/);
  });

  it('generation keeps its own timeout text', () => {
    const timeout = new ApiClientError(408, { code: 'request_timeout', message: 'The request timed out.', retryable: true });
    // Spec 015: one wording for generation ("The AI took too long"); the account page keeps its own.
    expect(describeApiError(timeout)).toMatch(/AI took too long/);
    expect(describeExportError(timeout, 'x')).toBe(EXPORT_TIMEOUT_MESSAGE);
    expect(describeDeleteError(timeout, 'x')).toBe(DELETE_TIMEOUT_MESSAGE);
  });

  it('says retrying is safe once when the message already says so', () => {
    const unavailable = new ApiClientError(503, { code: 'account_data_unavailable', message: 'x', retryable: true });
    const text = describeDeleteError(unavailable, 'x');
    expect(text).toMatch(/Trying again is safe\./);
    expect(text.match(/again is safe/gi)).toHaveLength(1);
    expect(text).not.toContain(DELETE_RETRY_HINT);
    const incomplete = new ApiClientError(503, { code: 'account_delete_incomplete', message: 'x', retryable: true });
    expect(describeDeleteError(incomplete, 'x')).toContain(DELETE_RETRY_HINT);
  });

  it('an export error is shown through describeApiError', async () => {
    mockedDownload.mockRejectedValue(new ApiClientError(429, { code: 'rate_limited', message: 'slow down', retryable: true, retryAfterSeconds: 30 }));
    renderAccount();
    fireEvent.click(screen.getByRole('button', { name: 'Download my data' }));
    expect(await screen.findByText("You're going a little fast. Try again in 30 s.")).toBeInTheDocument();
  });
});
