import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GeneratePost from './GeneratePost';
import { AuthContext } from '../context/AuthContext';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(() => new Date()) }));
vi.mock('../api/client', () => ({

  getModels: vi.fn(async () => ({ models: [{ id: 'free-cloud', label: 'Free Cloud', capabilities: ['generation'], local: false, privacy: 'cloud' }], platforms: {}, objectives: [], tones: [] })),
  generatePost: vi.fn(),
  isQuotaExceeded: vi.fn(() => false),
  describeApiError: vi.fn(() => 'mock error'),
  ApiClientError: class ApiClientError extends Error {},
}));
vi.mock('../store/useStore', () => ({
  useStore: () => ({ prefs: { selectedModel: 'free-cloud', tone: 'professional', creativity: 0.7, fontSize: 28, darkMode: true }, setPrefs: vi.fn(), addRecentPrompt: vi.fn(), recentPrompts: [] }),
}));

describe('GeneratePost', () => {
  it('renders current studio controls', async () => {
    render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
    expect(await screen.findByText('AI Engine')).toBeInTheDocument();
    expect(screen.getByText('Target platform')).toBeInTheDocument();
    expect(screen.getByText('Generate')).toBeInTheDocument();
  });

  it('starts on the General topic and sends it with the first generation', async () => {
    const { generatePost } = await import('../api/client');
    render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
    expect(await screen.findByRole('button', { name: /General/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Tech & AI/ })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
    fireEvent.click(screen.getByText('Generate'));
    await waitFor(() => expect(generatePost).toHaveBeenCalled());
    expect(vi.mocked(generatePost).mock.calls[0][1]).toMatchObject({ topic: 'general' });
  });
});
