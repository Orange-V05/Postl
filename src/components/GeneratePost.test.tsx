import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import GeneratePost from './GeneratePost';
import { AuthContext } from '../context/AuthContext';

vi.mock('../firebase', () => ({ db: {} }));
// addDoc resolves like the real one; a bare vi.fn() returned undefined, so `.catch` threw inside handleGenerate.
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), addDoc: vi.fn(async () => ({ id: 'p1' })), serverTimestamp: vi.fn(() => new Date()) }));
vi.mock('../api/client', () => {
  const describeApiError = vi.fn((_err?: unknown) => 'mock error');
  return {
    getModels: vi.fn(async () => ({ models: [{ id: 'free-cloud', label: 'Free Cloud', capabilities: ['generation'], local: false, privacy: 'cloud' }], platforms: {}, objectives: [], tones: [] })),
    generatePost: vi.fn(),
    isQuotaExceeded: vi.fn(() => false),
    describeApiError,
    // The studio uses explainApiError (spec 015); here its message follows the describeApiError mock.
    // The real mapping and its actions are tested in GeneratePost.errors.test.tsx.
    explainApiError: vi.fn((err: unknown) => ({ message: describeApiError(err), action: { type: 'none' } })),
    sendFeedback: vi.fn(async () => ({ id: 'f1', accepted: true })),
    ApiClientError: class ApiClientError extends Error {},
  };
});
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

describe('GeneratePost format follows the platform', () => {
  const renderStudio = () => render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
  // The platform tiles are the buttons in the "Target platform" group (the Ad Copy format button shares a name).
  const platformButton = (name: string) => within(screen.getByText('Target platform').parentElement!).getByRole('button', { name: new RegExp(`^${name}`) });
  const formatGroup = () => within(screen.getByText('Content Type').parentElement!);

  async function generateOn(platformName: string) {
    const { generatePost } = await import('../api/client');
    vi.mocked(generatePost).mockReset();
    renderStudio();
    await screen.findByText('AI Engine');
    fireEvent.click(platformButton(platformName));
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
    fireEvent.click(screen.getByText('Generate'));
    await waitFor(() => expect(generatePost).toHaveBeenCalled());
    return vi.mocked(generatePost).mock.calls[0][1];
  }

  it.each([
    ['TikTok', 'tiktok', 'script'],
    ['Instagram', 'instagram', 'caption'],
    ['Email', 'email', 'email'],
    ['Blog', 'blog', 'blog'],
    ['Ad Copy', 'ad', 'ad'],
  ])('selecting %s sends its default format', async (name, platform, contentType) => {
    expect(await generateOn(name)).toMatchObject({ platform, contentType });
  });

  it('keeps Ad Copy when switching from Twitter to Instagram', async () => {
    const { generatePost } = await import('../api/client');
    vi.mocked(generatePost).mockReset();
    renderStudio();
    await screen.findByText('AI Engine');
    fireEvent.click(formatGroup().getByRole('button', { name: 'Ad Copy' }));
    fireEvent.click(platformButton('Instagram'));
    expect(formatGroup().getByRole('button', { name: 'Ad Copy' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
    fireEvent.click(screen.getByText('Generate'));
    await waitFor(() => expect(generatePost).toHaveBeenCalled());
    expect(vi.mocked(generatePost).mock.calls[0][1]).toMatchObject({ platform: 'instagram', contentType: 'ad' });
  });

  it('does not offer Elevator Pitch', async () => {
    renderStudio();
    await screen.findByText('AI Engine');
    expect(document.body.textContent).not.toContain('Elevator Pitch');
  });
});

describe('GeneratePost errors are notices, not drafts', () => {
  // Put the module-level mocks back as the other tests expect them.
  afterEach(async () => {
    const client = await import('../api/client');
    vi.mocked(client.isQuotaExceeded).mockImplementation(() => false);
    vi.mocked(client.describeApiError).mockImplementation(() => 'mock error');
  });

  async function failGenerate(quota: boolean) {
    const clientMocks = await import('../api/client');
    const generatePost = vi.mocked(clientMocks.generatePost);
    generatePost.mockReset();
    generatePost.mockRejectedValueOnce(new Error(quota ? 'quota' : 'boom'));
    vi.mocked(clientMocks.isQuotaExceeded).mockImplementation(() => quota);
    vi.mocked(clientMocks.describeApiError).mockImplementation(() => (quota ? 'You have used today\'s generations.' : 'The AI took too long to answer.'));
    render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
    await screen.findByText('AI Engine');
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
    fireEvent.click(screen.getByText('Generate'));
    return screen.findByRole('alert');
  }

  function expectNoDraftChrome() {
    const text = document.body.textContent || '';
    expect(text).not.toContain('AI Engine Error');
    expect(text).not.toContain('Was this useful?');
    expect(screen.queryByTitle('Copy to Clipboard')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Export Markdown')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Copy/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Words')).not.toBeInTheDocument();
  }

  it('shows a failed Generate as an alert in the empty state', async () => {
    const alert = await failGenerate(false);
    expect(alert).toHaveTextContent('The AI took too long to answer.');
    expect(screen.getByText('Your draft will appear here')).toBeInTheDocument();
    expectNoDraftChrome();
  });

  it('shows a quota error the same way', async () => {
    const alert = await failGenerate(true);
    expect(alert).toHaveTextContent('You have used today\'s generations.');
    expectNoDraftChrome();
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

  it('passes the server\'s analysis.charLimit to the character bar', async () => {
    const generatePost = await setup();
    // The first draft's analysis has no charLimit, so no bar (the prompt box has its own "N / 500" counter).
    expect(screen.queryByText(/^\d+ \/ (?!500$)\d+$/)).not.toBeInTheDocument();
    generatePost.mockResolvedValueOnce({ requestId: 'r2', variants: [variant('story', 'Personal Story / Emotional', 'A story draft.', { analysis: { score: 70, label: 'usable', maxScore: 100, factors: [], charLimit: { max: 1000, kind: 'guide' } } })], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Show variant 2' }));
    expect(await screen.findByText('14 / 1000', {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it('shows why Platform Fit is low when a draft is over the platform limit (spec 017)', async () => {
    const generatePost = await setup();
    const note = '334 characters: 54 over the Twitter / X limit of 280. Shorten it before posting.';
    const over = { score: 50, label: 'needs-work', maxScore: 100, charLimit: { max: 280, kind: 'platform' }, factors: [{ key: 'length', score: 0, max: 25, explanation: note }] };
    const guide = { score: 70, label: 'usable', maxScore: 100, charLimit: { max: 1000, kind: 'guide' }, factors: [{ key: 'length', score: 0, max: 25, explanation: 'Long guide note.' }] };
    generatePost.mockResolvedValueOnce({ requestId: 'r2', variants: [variant('story', 'Personal Story / Emotional', 'A story draft.', { analysis: over }), variant('conversion', 'Contrarian / High-Conversion', 'A contrarian draft.', { analysis: guide })], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Show variant 2' }));
    const panel = await screen.findByRole('region', { name: 'Platform Fit' }, { timeout: 3000 });
    expect(panel).toHaveTextContent('Needs work');
    expect(panel).toHaveTextContent(note);
    // A guide (POSTL's suggested length) is not a hard limit: no over-the-limit note.
    fireEvent.click(screen.getByRole('button', { name: 'Show variant 3' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Platform Fit' })).toHaveTextContent('Usable'), { timeout: 3000 });
    expect(screen.queryByTestId('platform-fit-length-note')).not.toBeInTheDocument();
  });

  it('Generate sends no fresh; Regenerate sends fresh: true', async () => {
    const generatePost = await setup();
    expect(generatePost.mock.calls[0][1].fresh ?? false).toBe(false);
    generatePost.mockResolvedValueOnce({ requestId: 'r2', variants: [variant('authority', 'Authority / Educational', 'A regenerated draft.')], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.click(screen.getByTitle('Regenerate'));
    await waitFor(() => expect(generatePost).toHaveBeenCalledTimes(2));
    expect(generatePost.mock.calls[1][1]).toMatchObject({ fresh: true, platform: 'twitter', contentType: 'single', variants: 1 });
    await waitFor(() => expect(document.body.textContent).toContain('A regenerated draft.'), { timeout: 3000 });

    // Ctrl+Enter is a plain Generate too.
    generatePost.mockResolvedValueOnce({ requestId: 'r3', variants: [variant('authority', 'Authority / Educational', DRAFT)], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(generatePost).toHaveBeenCalledTimes(3));
    expect(generatePost.mock.calls[2][1].fresh ?? false).toBe(false);
  });

  it('keeps describing the draft after the platform control changes', async () => {
    const generatePost = await setup();
    // The setup draft was generated for the default platform, Twitter / X.
    fireEvent.click(screen.getByRole('button', { name: /LinkedIn/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'A different idea typed afterwards' } });

    // Feedback is filed against the draft's platform, format and brief.
    const { sendFeedback } = await import('../api/client');
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sendFeedback).toHaveBeenCalled());
    expect(vi.mocked(sendFeedback).mock.calls[0][1].message).toBe('[twitter/single] Announce our new Colombian single-origin');
    // The result header's platform chip (the platform picker has its own, differently styled, labels).
    expect(screen.getByText('Twitter / X', { selector: 'span.rounded-md' })).toBeInTheDocument();
    expect(screen.queryByText('LinkedIn', { selector: 'span.rounded-md' })).not.toBeInTheDocument();

    generatePost.mockResolvedValueOnce({ requestId: 'r2', variants: [variant('story', 'Personal Story / Emotional', 'A story draft.', { analysis: { score: 70, label: 'usable', maxScore: 100, factors: [], charLimit: { max: 280, kind: 'platform' } } })], failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 2');
    // More variants of this draft are asked for its own platform, not the changed control.
    expect(generatePost.mock.calls[1][1]).toMatchObject({ platform: 'twitter', contentType: 'single', prompt: 'Announce our new Colombian single-origin', topic: 'general' });
    fireEvent.click(screen.getByRole('button', { name: 'Show variant 2' }));
    expect(await screen.findByText(/Fits Twitter \/ X/, {}, { timeout: 3000 })).toBeInTheDocument();
  });
});

describe('GeneratePost brief detail (spec 017)', () => {
  it('calls a brief scoring 53 "Some detail", not "Strong", and says what it counts', async () => {
    render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
    await screen.findByText('AI Engine');
    // 11 words with a full stop, under 80 characters: 11/18*70 + 10 = 53.
    fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new coffee to regulars in town this week, please.' } });
    const panel = screen.getByTestId('brief-detail').parentElement!;
    expect(panel).toHaveTextContent('53');
    expect(within(panel).getByText('Brief detail')).toBeInTheDocument();
    expect(within(panel).getByText('Some detail')).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/strong/i);
    expect(within(panel).getByText(/not a prediction/)).toBeInTheDocument();
  });

  it('stacks the brief tiles on narrow phones', async () => {
    render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
    await screen.findByText('AI Engine');
    expect(screen.getByTestId('launch-brief-tiles')).toHaveClass('grid-cols-1', 'min-[420px]:grid-cols-2');
  });
});
