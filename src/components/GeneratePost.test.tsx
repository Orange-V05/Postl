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

describe('GeneratePost "Generate 3 variants"', () => {
  const DRAFT = 'Our first roast ships Wednesday.';
  const timing = { timezone: 'UTC', source: 'benchmark', recommendation: 'Tue 9:00', disclaimer: '' };
  const brief = { score: 50, status: 'ok', missing: [], suggestions: [] };
  const variant = (strategyId: string, label: string, content: string, extra: Record<string, unknown> = {}) => ({
    id: strategyId, label, strategyId, content,
    analysis: { score: 70, label: 'usable', maxScore: 100, factors: [] },
    provider: { name: 'pollinations', model: 'openai', latencyMs: 1000, local: false },
    ...extra,
  });
  let clock = 0;

  async function setup() {
    const client = await import('../api/client');
    const generatePost = vi.mocked(client.generatePost);
    generatePost.mockReset();
    clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
    await screen.findByText('AI Engine');
    // First press Generate and get one Authority draft (no strategyId sent back by older servers is covered by the default).
    generatePost.mockImplementationOnce(async () => { clock += 4200; return { requestId: 'r1', variants: [variant('authority', 'Authority / Educational', DRAFT)], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing }; });
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
    fireEvent.click(screen.getByText('Generate'));
    await waitFor(() => expect(document.body.textContent).toContain(DRAFT), { timeout: 3000 });
    return generatePost;
  }

  afterEach(() => { vi.restoreAllMocks(); });

  it('keeps the draft as variant 1 and asks only for the two other strategies', async () => {
    const generatePost = await setup();
    expect(screen.getByTestId('time-chip')).toHaveTextContent('4.2s');
    expect(screen.getByTestId('engine-chip')).toHaveTextContent('Cloud');
    generatePost.mockResolvedValueOnce({ requestId: 'r2', variants: [variant('story', 'Personal Story / Emotional', 'A story draft.'), variant('conversion', 'Contrarian / High-Conversion', 'A contrarian draft.')], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 3');

    const [, body, timeoutMs] = generatePost.mock.calls[1];
    expect(body).toMatchObject({ variants: 2, strategies: ['story', 'conversion'] });
    expect(timeoutMs === undefined || timeoutMs >= 150000).toBe(true);
    expect(document.body.textContent).toContain(DRAFT);
    expect(screen.getByText('· Your draft')).toBeInTheDocument();
    expect(screen.queryByText('Generate 3 variants')).not.toBeInTheDocument();
  });

  it('says how many drafts came back and why one is missing', async () => {
    const generatePost = await setup();
    generatePost.mockResolvedValueOnce({ requestId: 'r2', variants: [variant('story', 'Personal Story / Emotional', 'A story draft.')], failedVariants: [{ strategyId: 'conversion', label: 'Contrarian / High-Conversion', code: 'ai_busy' }], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 2');
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('2 of 3');
    expect(notice).toHaveTextContent('busy');
  });

  it('keeps the draft on screen when asking for more fails', async () => {
    const generatePost = await setup();
    generatePost.mockRejectedValueOnce(new Error('busy'));
    fireEvent.click(screen.getByText('Generate 3 variants'));
    expect(await screen.findByRole('alert')).toHaveTextContent('mock error');
    expect(document.body.textContent).toContain(DRAFT);
    expect(document.body.textContent).not.toContain('AI Engine Error');
  });

  it('shows the wall-clock wait, not the provider latency', async () => {
    const generatePost = await setup();
    generatePost.mockImplementationOnce(async () => {
      clock += 118000;
      return { requestId: 'r2', variants: [variant('story', 'Personal Story / Emotional', 'A story draft.', { provider: { name: 'pollinations', model: 'openai', latencyMs: 22900, local: false } }), variant('conversion', 'Contrarian / High-Conversion', 'A contrarian draft.', { provider: { name: 'pollinations', model: 'openai', latencyMs: 22900 } })], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing };
    });
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 3');
    expect(screen.getByTestId('time-chip')).toHaveTextContent('118.0s');
    expect(screen.getByTestId('time-chip')).toHaveAttribute('title', 'Time from pressing the button to the result');
    expect(document.body.textContent).not.toContain('22.9s');
  });
});
