import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import Dashboard from './Dashboard';
import { AuthContext } from '../context/AuthContext';
import { flags } from '../config/flags';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), addDoc: vi.fn(async () => ({ id: 'p1' })), serverTimestamp: vi.fn(() => new Date()) }));
vi.mock('../lib/ownedDocs', () => ({ loadOwnedDocs: vi.fn(async () => []) }));
vi.mock('../api/client', () => ({
  getModels: vi.fn(async () => ({ models: [{ id: 'free-cloud', label: 'Free Cloud', capabilities: ['generation'], local: false, privacy: 'cloud' }], platforms: {}, objectives: [], tones: [] })),
  generatePost: vi.fn(),
  isQuotaExceeded: vi.fn(() => false),
  describeApiError: vi.fn(() => 'mock error'),
  explainApiError: vi.fn(() => ({ message: 'mock error', action: { type: 'none' } })),
  sendFeedback: vi.fn(async () => ({ id: 'f1', accepted: true })),
  ApiClientError: class ApiClientError extends Error {},
}));
vi.mock('../store/useStore', () => ({
  useStore: () => ({
    prefs: { selectedModel: 'free-cloud', tone: 'professional', creativity: 0.7, fontSize: 28, darkMode: true },
    setPrefs: vi.fn(), addRecentPrompt: vi.fn(), recentPrompts: [], incrementUsage: vi.fn(),
    usageStats: { totalGenerations: 0, platformCounts: {}, toneCounts: {}, lastGeneratedAt: null },
  }),
}));
// The other tabs are stand-ins: these tests are about the studio surviving a visit to them.
vi.mock('../components/PostHistory', () => ({ default: () => <p>Library panel</p> }));
vi.mock('../components/RepurposeStudio', () => ({ default: () => <p>Repurpose panel</p> }));
vi.mock('../components/BrandVoiceForm', () => ({ default: () => <p>Your Voice panel</p> }));
vi.mock('../components/CampaignForm', () => ({ default: () => <p>Campaign panel</p> }));

const DRAFT = 'Our first roast ships Wednesday.';
const STORY = 'A story draft about the roast.';
const timing = { timezone: 'UTC', source: 'benchmark', recommendation: 'Tue 9:00', disclaimer: '' };
const brief = { score: 50, status: 'ok', missing: [], suggestions: [] };
const variant = (strategyId: string, label: string, content: string) => ({
  id: strategyId, label, strategyId, content,
  analysis: { score: 70, label: 'usable', maxScore: 100, factors: [] },
  provider: { name: 'pollinations', model: 'openai', latencyMs: 1000, local: false },
});
const response = (variants: ReturnType<typeof variant>[]) => ({ requestId: 'r', variants, failedVariants: [], briefAnalysis: brief, benchmarkTiming: timing });

async function renderDashboard() {
  const client = await import('../api/client');
  const generatePost = vi.mocked(client.generatePost);
  generatePost.mockReset();
  render(<AuthContext.Provider value={{ user: { uid: 'u1', email: 'a@example.com' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><Dashboard /></AuthContext.Provider>);
  await screen.findByText('AI Engine');
  return generatePost;
}

const openTab = async (name: string) => {
  fireEvent.click(screen.getByRole('tab', { name }));
  if (name !== 'Studio') await screen.findByText(`${name} panel`);
};
const studio = () => screen.getByTestId('studio-panel');
const typePrompt = () => fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });

describe('Dashboard keeps the studio across tabs', () => {
  it('shows the same variant set, on the same variant, after Library and back, without generating again', async () => {
    const generatePost = await renderDashboard();
    generatePost.mockResolvedValueOnce(response([variant('authority', 'Authority / Educational', DRAFT)]));
    typePrompt();
    fireEvent.click(screen.getByText('Generate'));
    await waitFor(() => expect(studio().textContent).toContain(DRAFT), { timeout: 3000 });

    generatePost.mockResolvedValueOnce(response([variant('story', 'Personal Story / Emotional', STORY), variant('conversion', 'Contrarian / High-Conversion', 'A contrarian draft.')]));
    fireEvent.click(screen.getByText('Generate 3 variants'));
    await screen.findByText('Variant 1 of 3');
    fireEvent.click(screen.getByRole('button', { name: 'Show variant 2' }));
    await waitFor(() => expect(studio().textContent).toContain(STORY), { timeout: 3000 });

    await openTab('Library');
    expect(studio()).not.toBeVisible();
    await openTab('Repurpose');
    await openTab('Studio');

    expect(studio()).toBeVisible();
    await waitFor(() => expect(screen.queryByText('Repurpose panel')).not.toBeInTheDocument());
    expect(screen.getByText('Variant 2 of 3')).toBeVisible();
    expect(studio().textContent).toContain(STORY);
    expect(generatePost).toHaveBeenCalledTimes(2);
  }, 15_000); // Waits on the real typewriter timers more than once; 5 s is too tight under a full parallel run.

  it('keeps a generation that finishes while another tab is open', async () => {
    const generatePost = await renderDashboard();
    let resolve!: (value: unknown) => void;
    generatePost.mockImplementationOnce(() => new Promise((r) => { resolve = r; }) as any);
    typePrompt();
    fireEvent.click(screen.getByText('Generate'));
    await waitFor(() => expect(generatePost).toHaveBeenCalled());

    await openTab('Library');
    await act(async () => { resolve(response([variant('authority', 'Authority / Educational', DRAFT)])); });
    await openTab('Studio');

    await waitFor(() => expect(studio().textContent).toContain(DRAFT), { timeout: 3000 });
    expect(studio()).toBeVisible();
    expect(generatePost).toHaveBeenCalledTimes(1);
  }, 15_000);
});

describe('the Campaign tab follows the campaigns flag (spec 022)', () => {
  afterEach(() => { flags.campaigns = false; });

  it('flag off: no Campaign tab; Studio, Library, Repurpose, Your Voice, Analytics in that order', async () => {
    flags.campaigns = false;
    await renderDashboard();
    expect(screen.queryByRole('tab', { name: 'Campaign' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))).toEqual(['Studio', 'Library', 'Repurpose', 'Your Voice', 'Analytics']);
  });

  it('flag on: the Campaign tab is there and opens the campaign form', async () => {
    flags.campaigns = true;
    await renderDashboard();
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))).toEqual(['Studio', 'Library', 'Repurpose', 'Your Voice', 'Campaign', 'Analytics']);
    await openTab('Campaign');
    expect(screen.getByText('Campaign panel')).toBeInTheDocument();
  });
});

describe('the studio reloads brands and campaigns when it is shown again', () => {
  it('offers a brand added in between and clears a selected brand that was deleted', async () => {
    const { loadOwnedDocs } = await import('../lib/ownedDocs');
    const load = vi.mocked(loadOwnedDocs);
    let brands = [{ id: 'b1', brandName: 'Roastery' }];
    load.mockImplementation(async (_db, name) => (name === 'brands' ? brands : []) as any);

    await renderDashboard();
    const select = await screen.findByRole('combobox', { name: 'Voice' }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'b1' } });
    expect(select.value).toBe('b1');

    // A brand is created in the Your Voice tab.
    await openTab('Your Voice');
    brands = [{ id: 'b1', brandName: 'Roastery' }, { id: 'b2', brandName: 'Bakery' }];
    await openTab('Studio');
    expect(await screen.findByRole('option', { name: 'Bakery' })).toBeInTheDocument();
    expect((screen.getByRole('combobox', { name: 'Voice' }) as HTMLSelectElement).value).toBe('b1');

    // The selected brand is deleted.
    await openTab('Your Voice');
    brands = [{ id: 'b2', brandName: 'Bakery' }];
    await openTab('Studio');
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Roastery' })).not.toBeInTheDocument());
    expect((screen.getByRole('combobox', { name: 'Voice' }) as HTMLSelectElement).value).toBe('');
    load.mockImplementation(async () => []);
  });
});

describe('Dashboard empty states switch tabs without a reload (spec 015)', () => {
  it('the Studio\'s "Add your voice" line opens the Your Voice tab', async () => {
    await renderDashboard();
    fireEvent.click(await screen.findByRole('button', { name: /^Add your voice from 3 of your posts/ }));
    expect(await screen.findByText('Your Voice panel')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your Voice');
  });

  it('Analytics with nothing counted says "on this device" and "Go to Studio" goes back to the Studio', async () => {
    await renderDashboard();
    fireEvent.click(screen.getByRole('tab', { name: 'Analytics' }));
    expect(await screen.findByText('Nothing counted on this device yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Studio' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Studio'));
    expect(studio()).not.toHaveAttribute('hidden');
  });
});
