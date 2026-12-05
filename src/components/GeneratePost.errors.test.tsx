import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import GeneratePost from './GeneratePost';
import { AuthContext } from '../context/AuthContext';
import { ApiClientError } from '../api/client';

// Spec 015: the real explainApiError and ApiClientError; only the network calls are mocked.
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), addDoc: vi.fn(async () => ({ id: 'p1' })), serverTimestamp: vi.fn(() => new Date()) }));
vi.mock('../lib/ownedDocs', () => ({ loadOwnedDocs: vi.fn(async () => [{ id: 'b1', brandName: 'Roastery' }]) }));
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  getModels: vi.fn(async () => ({ models: [{ id: 'free-cloud', label: 'Free Cloud', capabilities: ['generation'], local: false, privacy: 'cloud' }], platforms: {}, objectives: [], tones: [] })),
  generatePost: vi.fn(),
  sendFeedback: vi.fn(async () => ({ id: 'f1', accepted: true })),
}));
vi.mock('../store/useStore', () => ({
  useStore: () => ({ prefs: { selectedModel: 'free-cloud', tone: 'professional', creativity: 0.7, fontSize: 28, darkMode: true }, setPrefs: vi.fn(), addRecentPrompt: vi.fn(), recentPrompts: [], incrementUsage: vi.fn() }),
}));

const response = { requestId: 'r', variants: [{ id: 'authority', label: 'Authority / Educational', strategyId: 'authority', content: 'A draft after the retry.', analysis: { score: 70, label: 'usable', maxScore: 100, factors: [] }, provider: { name: 'pollinations', model: 'openai', latencyMs: 1000, local: false } }], failedVariants: [], briefAnalysis: { score: 50, status: 'ok', missing: [], suggestions: [] }, benchmarkTiming: { timezone: 'UTC', source: 'benchmark', recommendation: 'Tue 9:00', disclaimer: '' } };

async function failGenerate(error: unknown, onOpenTab = vi.fn()) {
  const { generatePost } = await import('../api/client');
  const generate = vi.mocked(generatePost);
  generate.mockReset();
  generate.mockRejectedValueOnce(error);
  render(
    <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
      <GeneratePost onOpenTab={onOpenTab} />
    </AuthContext.Provider>,
  );
  await screen.findByText('AI Engine');
  fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
  fireEvent.click(screen.getByText('Generate'));
  const alert = await screen.findByRole('alert');
  return { alert, generate };
}

describe('GeneratePost error notices act (spec 015)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('ai_busy: "Try again" is disabled for 40 s, then enabled, and retries the generation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { alert, generate } = await failGenerate(new ApiClientError(503, { code: 'ai_busy', message: 'raw provider text', retryable: true, details: { retryAfterMs: 40000 } }));
    expect(alert).toHaveTextContent('The free AI is busy. Try again in 40 s.');
    expect(alert).not.toHaveTextContent('raw provider text');
    const button = screen.getByRole('button', { name: /^Try again/ });
    expect(button).toBeDisabled();

    act(() => { vi.advanceTimersByTime(20000); });
    expect(screen.getByRole('button', { name: /^Try again/ })).toBeDisabled();
    act(() => { vi.advanceTimersByTime(21000); });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();

    generate.mockResolvedValueOnce(response as any);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    expect(generate.mock.calls[1][1]).toMatchObject({ prompt: 'Announce our new Colombian single-origin' });
  });

  it('auth_invalid_token shows a "Sign in again" link to /login', async () => {
    const { alert } = await failGenerate(new ApiClientError(401, { code: 'auth_invalid_token', message: 'Authentication token is invalid or expired.' }));
    expect(alert).toHaveTextContent('Your session expired. Sign in again to continue.');
    expect(screen.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/login');
  });

  it('brand_not_found offers "Choose a voice", which focuses the Voice picker', async () => {
    await failGenerate(new ApiClientError(404, { code: 'brand_not_found', message: 'voice not found' }));
    const picker = await screen.findByRole('combobox', { name: 'Voice' });
    fireEvent.click(screen.getByRole('button', { name: 'Choose a voice' }));
    expect(picker).toHaveFocus();
    expect(screen.getByRole('alert').textContent).not.toMatch(/brand/i);
  });

  it('an unknown error shows its request id with a Copy button', async () => {
    const { alert } = await failGenerate(new ApiClientError(500, { code: 'internal_error', message: 'TypeError at line 3', requestId: 'abc-123' }));
    expect(alert).toHaveTextContent('abc-123');
    expect(alert).not.toHaveTextContent('TypeError');
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument();
  });

  it('a backend that cannot be reached says so, and "Try again" works at once', async () => {
    const { alert, generate } = await failGenerate(new ApiClientError(0, { code: 'network_unavailable', message: 'POSTL could not reach the backend API.', retryable: true }));
    expect(alert).toHaveTextContent("POSTL can't reach its server. Check your internet connection, then try again.");
    generate.mockResolvedValueOnce(response as any);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(document.body.textContent).toContain('A draft after the retry.'), { timeout: 3000 });
  });
});
