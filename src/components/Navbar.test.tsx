import { fireEvent, render, screen } from '@testing-library/react';
import { flags } from '../config/flags';
import { MemoryRouter } from 'react-router-dom';
import Navbar from './Navbar';
import { AuthContext } from '../context/AuthContext';

vi.mock('../store/useStore', () => ({
  useStore: () => ({ prefs: { darkMode: true }, setPrefs: vi.fn() }),
}));

const authValue = { user: null, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn() };
const signedIn = { ...authValue, user: { uid: 'u1', email: 'a@example.com' } };

const renderNav = (auth: object) =>
  render(<MemoryRouter><AuthContext.Provider value={auth as any}><Navbar /></AuthContext.Provider></MemoryRouter>);

describe('Navbar "Your data" link (flag dataControls)', () => {
  const defaultDataControls = flags.dataControls;
  afterEach(() => { flags.dataControls = defaultDataControls; });

  it('is absent when the flag is off, and Logout is still there', () => {
    flags.dataControls = false;
    renderNav(signedIn);
    expect(screen.queryByRole('link', { name: /your data/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Logout' })).toBeInTheDocument();
  });

  it('links to /account on desktop and in the mobile menu when the flag is on', () => {
    flags.dataControls = true;
    renderNav(signedIn);
    const desktop = screen.getByRole('link', { name: 'Your data' });
    expect(desktop).toHaveAttribute('href', '/account');
    // An explicit accessible name, like the other nav links (qa-user found it missing in the a11y tree).
    expect(desktop).toHaveAttribute('aria-label', 'Your data');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle menu' }));
    const links = screen.getAllByRole('link', { name: /your data/i });
    expect(links).toHaveLength(2);
    links.forEach((a) => expect(a).toHaveAttribute('href', '/account'));
  });

  it('is never shown to a signed-out visitor', () => {
    flags.dataControls = true;
    renderNav(authValue);
    expect(screen.queryByRole('link', { name: /your data/i })).not.toBeInTheDocument();
  });
});

describe('Navbar', () => {
  it('renders unauthenticated navigation', () => {
    render(<MemoryRouter><AuthContext.Provider value={authValue as any}><Navbar /></AuthContext.Provider></MemoryRouter>);
    expect(screen.getByText('POSTL')).toBeInTheDocument();
    expect(screen.getByText('Login')).toBeInTheDocument();
    expect(screen.getByText('Join Free')).toBeInTheDocument();
  });
});
