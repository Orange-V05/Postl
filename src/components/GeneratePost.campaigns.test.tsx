import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GeneratePost from './GeneratePost';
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
  useStore: () => ({ prefs: { selectedModel: 'free-cloud', tone: 'professional', creativity: 0.7, fontSize: 28, darkMode: true }, setPrefs: vi.fn(), addRecentPrompt: vi.fn(), recentPrompts: [] }),
}));

const BRAND = { id: 'b1', brandName: 'Roastery', audience: 'Home baristas', ctaStyle: 'Order this week' };
const CAMPAIGN = { id: 'c1', name: 'Spring launch', status: 'active', objective: 'lead_generation', audience: 'Cafe owners', CTA: 'Book a tasting' };
const response = { requestId: 'r', variants: [{ id: 'authority', label: 'Authority / Educational', strategyId: 'authority', content: 'A draft.', analysis: { score: 70, label: 'usable', maxScore: 100, factors: [] }, provider: { name: 'pollinations', model: 'openai', latencyMs: 1000, local: false } }], failedVariants: [], briefAnalysis: { score: 50, status: 'ok', missing: [], suggestions: [] }, benchmarkTiming: { timezone: 'UTC', source: 'benchmark', recommendation: 'Tue 9:00', disclaimer: '' } };

async function setup() {
  const { loadOwnedDocs } = await import('../lib/ownedDocs');
  vi.mocked(loadOwnedDocs).mockImplementation(async (_db, name) => (name === 'brands' ? [BRAND] : name === 'campaigns' ? [CAMPAIGN] : []) as any);
  const { addDoc } = await import('firebase/firestore');
  vi.mocked(addDoc).mockClear();
  const { generatePost } = await import('../api/client');
  vi.mocked(generatePost).mockReset();
  vi.mocked(generatePost).mockResolvedValue(response as any);
  render(<AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}><GeneratePost /></AuthContext.Provider>);
  fireEvent.change(await screen.findByRole('combobox', { name: 'Voice' }), { target: { value: 'b1' } });
  return { generatePost: vi.mocked(generatePost), addDoc: vi.mocked(addDoc) };
}

async function generate(generatePost: Awaited<ReturnType<typeof setup>>['generatePost']) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Prompt' }), { target: { value: 'Announce our new Colombian single-origin' } });
  fireEvent.click(screen.getByText('Generate'));
  await waitFor(() => expect(generatePost).toHaveBeenCalled());
  return generatePost.mock.calls[0][1];
}

describe('GeneratePost and the campaigns flag (spec 022)', () => {
  afterEach(() => { flags.campaigns = false; });

  it('flag off: sends campaignId null, objective engagement, audience and CTA from the voice; saves campaignId null', async () => {
    flags.campaigns = false;
    const { generatePost, addDoc } = await setup();
    expect(screen.queryByRole('combobox', { name: 'Campaign' })).not.toBeInTheDocument();
    const body = await generate(generatePost);
    expect(body).toMatchObject({ brandProfileId: 'b1', campaignId: null, objective: 'engagement', audience: 'Home baristas', callToAction: 'Order this week' });
    await waitFor(() => expect(addDoc).toHaveBeenCalled());
    expect(addDoc.mock.calls[0][1]).toMatchObject({ brandId: 'b1', campaignId: null });
  });

  it('flag on: a chosen campaign still sends its id, objective, audience and CTA', async () => {
    flags.campaigns = true;
    const { generatePost, addDoc } = await setup();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Campaign' }), { target: { value: 'c1' } });
    const body = await generate(generatePost);
    expect(body).toMatchObject({ brandProfileId: 'b1', campaignId: 'c1', objective: 'lead-generation', audience: 'Cafe owners', callToAction: 'Book a tasting' });
    await waitFor(() => expect(addDoc).toHaveBeenCalled());
    expect(addDoc.mock.calls[0][1]).toMatchObject({ campaignId: 'c1' });
  });

  it('a campaign chosen while the flag was on is dropped once it is off', async () => {
    flags.campaigns = true;
    const { generatePost } = await setup();
    fireEvent.change(await screen.findByRole('combobox', { name: 'Campaign' }), { target: { value: 'c1' } });
    flags.campaigns = false;
    const body = await generate(generatePost);
    expect(body).toMatchObject({ campaignId: null, objective: 'engagement', audience: 'Home baristas', callToAction: 'Order this week' });
  });
});
