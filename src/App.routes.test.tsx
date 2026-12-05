import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import App from './App';
import PrivateRoute from './components/PrivateRoute';
import { AuthContext } from './context/AuthContext';
import { flags } from './config/flags';
import { hasFlashNotice, setFlashNotice } from './lib/flashNotice';

const defaultDataControls = flags.dataControls;

// Routing is what is under test here: the pages are stand-ins, and the
// stand-ins show the current path so redirects and Back/Forward are visible.
vi.mock('./hooks/useMeridian', () => ({ useMeridian: vi.fn() }));
vi.mock('./api/client', () => ({ apiConfigError: '' }));
vi.mock('./store/useStore', () => ({
  useStore: () => ({ prefs: { darkMode: true }, setPrefs: vi.fn() }),
}));

function Page({ name }: { name: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <p>{name} page</p>
      <p data-testid="path">{pathname}</p>
      <button type="button" onClick={() => navigate(-1)}>Go back</button>
      <button type="button" onClick={() => navigate(1)}>Go forward</button>
    </div>
  );
}
vi.mock('./pages/home', () => ({ default: () => <Page name="Home" /> }));
vi.mock('./pages/Login', () => ({ default: () => <Page name="Login" /> }));
vi.mock('./pages/Signup', () => ({ default: () => <Page name="Signup" /> }));
vi.mock('./pages/Dashboard', () => ({ default: () => <Page name="Dashboard" /> }));
vi.mock('./pages/Account', () => ({ default: () => <Page name="Account" /> }));

const signedIn = { user: { uid: 'u1', email: 'a@example.com' }, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn() };
const signedOut = { ...signedIn, user: null };

function renderAt(path: string, auth: object = signedIn) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={auth as any}>
        <App />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('App routes', () => {
  it.each([
    ['/', 'Home'],
    ['/login', 'Login'],
    ['/signup', 'Signup'],
    ['/dashboard', 'Dashboard'],
    ['/generate', 'Dashboard'],
  ])('%s renders the %s page', async (path, name) => {
    renderAt(path);
    expect(await screen.findByText(`${name} page`)).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(path);
  });

  it.each(['/dashboard', '/generate'])('signed out, %s redirects to /login', async (path) => {
    renderAt(path, signedOut);
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/login');
    expect(screen.queryByText('Dashboard page')).not.toBeInTheDocument();
  });

  it('nav links navigate, and Back and Forward return through history', async () => {
    renderAt('/', signedOut);
    await screen.findByText('Home page');

    fireEvent.click(screen.getAllByRole('link', { name: 'Go to Login' })[0]);
    expect(await screen.findByText('Login page')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(await screen.findByText('Home page')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Go forward' }));
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/login');
  });

  it('an unknown address says "Page not found" and links home, instead of rendering blank (spec 015)', async () => {
    renderAt('/nope', signedOut);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Go to the home page' }));
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/');
  });

  it('/account does not exist when the dataControls flag is switched off', async () => {
    flags.dataControls = false;
    try {
      renderAt('/account');
      // No route matches: neither the page nor the redirect renders, only "Page not found" (spec 015).
      expect(await screen.findByText('Page not found')).toBeInTheDocument();
      expect(screen.queryByText('Account page')).not.toBeInTheDocument();
    } finally {
      flags.dataControls = defaultDataControls;
    }
  });

  it('/account renders the "Your data" page for a signed-in user when the flag is on', async () => {
    flags.dataControls = true;
    try {
      renderAt('/account');
      expect(await screen.findByText('Account page')).toBeInTheDocument();
    } finally {
      flags.dataControls = defaultDataControls;
    }
  });

  it('signed out, /account redirects to /login when the flag is on', async () => {
    flags.dataControls = true;
    try {
      renderAt('/account', signedOut);
      expect(await screen.findByText('Login page')).toBeInTheDocument();
    } finally {
      flags.dataControls = defaultDataControls;
    }
  });

  it('shows a flash notice once on "/", then removes it so a reload does not show it again', async () => {
    setFlashNotice('Your account and all your POSTL data were deleted.');
    const first = renderAt('/', signedOut);
    expect(await screen.findByRole('status')).toHaveTextContent('Your account and all your POSTL data were deleted.');
    expect(hasFlashNotice()).toBe(false);
    first.unmount();
    renderAt('/', signedOut);
    await screen.findByText('Home page');
    expect(screen.queryByText('Your account and all your POSTL data were deleted.')).not.toBeInTheDocument();
  });

  it('a signed-out user on a private route goes to "/" while a flash notice waits', async () => {
    setFlashNotice('Your account and all your POSTL data were deleted.');
    renderAt('/dashboard', signedOut);
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Your account and all your POSTL data were deleted.');
  });

  it('signed in, the nav Dashboard link opens the dashboard', async () => {
    renderAt('/');
    await screen.findByText('Home page');
    fireEvent.click(screen.getAllByRole('link', { name: 'Go to Dashboard' })[0]);
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
  });
});

describe('PrivateRoute', () => {
  const renderGuard = (auth: object | undefined) =>
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthContext.Provider value={auth as any}>
          <PrivateRoute><p>Secret</p></PrivateRoute>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

  it('renders its children for a signed-in user', () => {
    renderGuard(signedIn);
    expect(screen.getByText('Secret')).toBeInTheDocument();
  });

  it('shows neither the children nor a redirect while auth is loading', () => {
    const { container } = renderGuard({ ...signedOut, loading: true });
    expect(screen.queryByText('Secret')).not.toBeInTheDocument();
    expect(container.querySelector('.animate-spin')).not.toBeNull();
  });
});
