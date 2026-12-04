import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import App from './App';
import PrivateRoute from './components/PrivateRoute';
import { AuthContext } from './context/AuthContext';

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
