import React, { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import App from '../App';
import { AuthContext } from '../context/AuthContext';
import { flags } from '../config/flags';
import { deleteAccount } from '../api/client';
import { ACCOUNT_DELETED_NOTICE } from './Account';

// Spec 012, end to end in the client: the real App routes, the real PrivateRoute and the real
// Account page, with an AuthContext whose logout() clears the user the way Firebase does.
// Only the network call and the unrelated pages are stand-ins.
vi.mock('../hooks/useMeridian', () => ({ useMeridian: vi.fn() }));
vi.mock('../store/useStore', () => ({
  useStore: () => ({ prefs: { darkMode: true }, setPrefs: vi.fn() }),
}));
vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>();
  return { ...actual, apiConfigError: '', deleteAccount: vi.fn() };
});

function Page({ name }: { name: string }) {
  const { pathname } = useLocation();
  return (
    <div>
      <p>{name} page</p>
      <p data-testid="path">{pathname}</p>
    </div>
  );
}
vi.mock('./home', () => ({ default: () => <Page name="Home" /> }));
vi.mock('./Login', () => ({ default: () => <Page name="Login" /> }));
vi.mock('./Signup', () => ({ default: () => <Page name="Signup" /> }));
vi.mock('./Dashboard', () => ({ default: () => <Page name="Dashboard" /> }));

const logoutSpy = vi.fn();

function FakeAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<{ uid: string; email: string } | null>({ uid: 'u1', email: 'alice@postl.test' });
  const value = {
    user,
    loading: false,
    login: vi.fn(),
    // Like Firebase: signing out clears the user, which re-renders PrivateRoute.
    logout: async () => {
      logoutSpy();
      setUser(null);
    },
    getToken: async () => (user ? 'token-1' : null),
  };
  return <AuthContext.Provider value={value as any}>{children}</AuthContext.Provider>;
}

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={['/dashboard', path]} initialIndex={1}>
      <FakeAuthProvider>
        <App />
      </FakeAuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  flags.dataControls = true;
  sessionStorage.clear();
  logoutSpy.mockReset();
  vi.mocked(deleteAccount).mockReset();
});
const defaultDataControls = flags.dataControls;
afterEach(() => {
  flags.dataControls = defaultDataControls;
});

describe('delete account flow through the real routes', () => {
  it('lands on "/" (not /login) and shows the notice once', async () => {
    vi.mocked(deleteAccount).mockResolvedValue({ deleted: { posts: 1, brands: 0, campaigns: 0, feedback: 0, usageQuotas: 0, users: 0 }, authDeleted: true });
    renderApp('/account');
    fireEvent.click(await screen.findByRole('button', { name: /delete my account/i }));
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    });

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
    expect(screen.getByText(ACCOUNT_DELETED_NOTICE)).toBeInTheDocument();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    // Taken once: nothing is left for Back or a reload to show again.
    expect(sessionStorage.length).toBe(0);
  });

  it('a later visit to "/" does not show the notice again', async () => {
    renderApp('/');
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(screen.queryByText(ACCOUNT_DELETED_NOTICE)).not.toBeInTheDocument();
  });
});
