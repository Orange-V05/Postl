import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Dashboard from './Dashboard';
import BrandVoiceForm, { VOICE_EMPTY_TEXT, VOICES_LOAD_FAILED } from '../components/BrandVoiceForm';
import ContextSelector from '../components/studio/ContextSelector';
import { AuthContext } from '../context/AuthContext';
import { flags } from '../config/flags';

// Spec 021: users see brands as "Your Voice". Identifiers and the `brands` collection keep the old name.

const owned: { brands: Array<Record<string, unknown>>; campaigns: Array<Record<string, unknown>> } = { brands: [], campaigns: [] };

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ name })), doc: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), startAfter: vi.fn(),
  getDocs: vi.fn(async () => ({ docs: [] })), deleteDoc: vi.fn(async () => {}), updateDoc: vi.fn(async () => {}),
  addDoc: vi.fn(async () => ({ id: 'new1' })), serverTimestamp: vi.fn(() => 'ts'),
}));
vi.mock('../lib/ownedDocs', () => ({
  loadOwnedDocs: vi.fn(async (_db: unknown, name: 'brands' | 'campaigns') => owned[name] || []),
}));
vi.mock('../api/client', () => ({
  getModels: vi.fn(async () => ({ models: [{ id: 'free-cloud', label: 'Free Cloud', capabilities: ['generation'], local: false, privacy: 'cloud' }], platforms: {}, objectives: [], tones: [] })),
  generatePost: vi.fn(),
  repurposeContent: vi.fn(),
  compileBrandVoice: vi.fn(async () => ({})),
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

const auth = { user: { uid: 'u1', email: 'a@example.com' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') };
const renderWithAuth = (ui: JSX.Element) => render(<AuthContext.Provider value={auth}>{ui}</AuthContext.Provider>);

// "personal brand" is a topic idea in the studio's prompt suggestions, not a name for the user's voice.
const ALLOWED = [/personal brand/gi];

/** Visible text plus the attributes a user reads or hears (placeholders, accessible names, tooltips). */
function userVisibleText(root: HTMLElement = document.body) {
  const attrs = [...root.querySelectorAll('[placeholder], [aria-label], [title], [alt]')]
    .flatMap((el) => ['placeholder', 'aria-label', 'title', 'alt'].map((a) => el.getAttribute(a) || ''));
  return [root.textContent || '', ...attrs].join('\n');
}

function expectNoBrandWording() {
  const text = ALLOWED.reduce((t, re) => t.replace(re, ''), userVisibleText());
  expect(text).not.toMatch(/\bbrand/i);
}

beforeEach(() => {
  owned.brands = [];
  owned.campaigns = [];
});

describe('Dashboard says "Your Voice", not "Brand"', () => {
  it('has a "Your Voice" tab and no "Brand" tab', async () => {
    renderWithAuth(<Dashboard />);
    await screen.findByText('AI Engine');
    const names = screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label'));
    expect(names).toContain('Your Voice');
    expect(names).not.toContain('Brand');
  });

  // Spec 022: the Campaign tab is behind the `campaigns` flag; it is checked here with the flag on.
  afterEach(() => { flags.campaigns = false; });

  it('shows no brand wording on any tab, with a voice saved', async () => {
    flags.campaigns = true;
    owned.brands = [{ id: 'b1', brandName: 'Roastery', sampleContent: '' }];
    renderWithAuth(<Dashboard />);
    await screen.findByText('AI Engine');
    await screen.findByRole('combobox', { name: 'Voice' });
    expectNoBrandWording();

    for (const name of ['Library', 'Repurpose', 'Your Voice', 'Campaign', 'Analytics']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(name));
      // The studio stays mounted (hidden) with "Roastery" in its Voice picker, so look only outside
      // hidden panels: otherwise this matched the hidden option before the card loaded, and failed
      // with "multiple elements" when the card had already loaded (a race under a loaded run).
      if (name === 'Your Voice') await screen.findByText('Roastery', { selector: 'p', ignore: 'script, style, [hidden] *' });
      expectNoBrandWording();
    }
  }, 15_000);
});

describe('BrandVoiceForm copy', () => {
  it('shows no brand wording when empty', async () => {
    renderWithAuth(<BrandVoiceForm />);
    await screen.findByText('No voices yet');
    // Spec 015: the list header's button and the empty state's button both say "Add a voice".
    expect(screen.getAllByRole('button', { name: /Add a voice/ })).toHaveLength(2);
    expect(screen.getByText(VOICE_EMPTY_TEXT)).toBeInTheDocument();
    expectNoBrandWording();
  });

  it('a failed read says it could not load, offers "Try again", and does not say "No voices yet" (spec 015)', async () => {
    const { loadOwnedDocs } = await import('../lib/ownedDocs');
    vi.mocked(loadOwnedDocs).mockRejectedValueOnce(new Error('offline'));
    owned.brands = [{ id: 'b1', brandName: 'Roastery' }];
    renderWithAuth(<BrandVoiceForm />);
    expect(await screen.findByText(VOICES_LOAD_FAILED)).toBeInTheDocument();
    expect(screen.queryByText('No voices yet')).not.toBeInTheDocument();
    expect(screen.queryByText(VOICE_EMPTY_TEXT)).not.toBeInTheDocument();
    expectNoBrandWording();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Roastery', { selector: 'p' })).toBeInTheDocument();
  });

  it('a rejected delete keeps the voice and shows a notice (spec 015)', async () => {
    const { deleteDoc } = await import('firebase/firestore');
    vi.mocked(deleteDoc).mockRejectedValueOnce(new Error('permission-denied'));
    owned.brands = [{ id: 'b1', brandName: 'Roastery' }];
    const { container } = renderWithAuth(<BrandVoiceForm />);
    await screen.findByText('Roastery');
    // The card's second icon button is Delete (its accessible name comes in spec 016).
    const iconButtons = container.querySelectorAll('.group button');
    fireEvent.click(iconButtons[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete that voice");
    expect(screen.getByText('Roastery')).toBeInTheDocument();
  });

  it('"Add a voice" in the empty state opens the form with focus on the posts field (spec 015)', async () => {
    renderWithAuth(<BrandVoiceForm />);
    fireEvent.click(await screen.findByTestId('voice-empty-add'));
    const posts = await screen.findByPlaceholderText(/^Paste 3–10/);
    await waitFor(() => expect(posts).toHaveFocus());
  });

  it('shows no brand wording with one voice, or with the form open', async () => {
    owned.brands = [{ id: 'b1', brandName: 'Roastery', industry: 'Coffee', sampleContent: '' }];
    renderWithAuth(<BrandVoiceForm />);
    await screen.findByText('Roastery');
    expect(screen.getByText('Your voices')).toBeInTheDocument();
    expectNoBrandWording();

    fireEvent.click(screen.getByRole('button', { name: /Add a voice/ }));
    await screen.findByText('Voice name');
    expect(screen.getByText('About this voice')).toBeInTheDocument();
    expect(screen.getByText('Words to avoid')).toBeInTheDocument();
    expectNoBrandWording();
  });

  it('asks for a name, and still saves to `brands` with the same keys', async () => {
    const { addDoc, collection } = await import('firebase/firestore');
    vi.mocked(addDoc).mockClear();
    renderWithAuth(<BrandVoiceForm />);
    fireEvent.click(await screen.findByTestId('voice-empty-add'));
    await screen.findByText('Voice name');

    fireEvent.click(screen.getByRole('button', { name: /Save voice/ }));
    expect(await screen.findByText('Give this voice a name.')).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText(/Whose voice is this/), { target: { value: 'QA Voice' } });
    fireEvent.click(screen.getByRole('button', { name: /Save voice/ }));
    await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
    expect(vi.mocked(collection)).toHaveBeenLastCalledWith({}, 'brands');
    const payload = vi.mocked(addDoc).mock.calls[0][1] as Record<string, unknown>;
    expect(payload).toMatchObject({ brandName: 'QA Voice', userId: 'u1' });
  });

  it('shows "Voice X saved." on the list after the form closes, and clears it on the next action (spec 017)', async () => {
    renderWithAuth(<BrandVoiceForm />);
    fireEvent.click(await screen.findByTestId('voice-empty-add'));
    fireEvent.change(await screen.findByPlaceholderText(/Whose voice is this/), { target: { value: 'QA Voice' } });
    fireEvent.click(screen.getByRole('button', { name: /Save voice/ }));
    const notice = await screen.findByTestId('voice-saved-notice');
    expect(notice).toHaveTextContent('Voice "QA Voice" saved.');
    await waitFor(() => expect(screen.queryByText('Voice name')).not.toBeInTheDocument());
    expect(screen.getByTestId('voice-saved-notice')).toBeInTheDocument();
    // The list header's button (the empty state has one too while the mocked list stays empty).
    fireEvent.click(screen.getAllByRole('button', { name: /Add a voice/ })[0]);
    expect(screen.queryByTestId('voice-saved-notice')).not.toBeInTheDocument();
  });

  // Spec 018 removed the client-side "voiceAnalysis" (and its caveat text) from new saves;
  // the stored payload carries no wording at all, so it cannot say "brand".
  it('stores no voiceAnalysis and no "Heuristic draft" caveat (specs 017, 018)', async () => {
    const { addDoc } = await import('firebase/firestore');
    vi.mocked(addDoc).mockClear();
    renderWithAuth(<BrandVoiceForm />);
    fireEvent.click(await screen.findByTestId('voice-empty-add'));
    fireEvent.change(await screen.findByPlaceholderText(/Whose voice is this/), { target: { value: 'QA Voice' } });
    fireEvent.click(screen.getByRole('button', { name: /Save voice/ }));
    await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(addDoc).mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('voiceAnalysis');
    expect(JSON.stringify(payload)).not.toMatch(/Heuristic draft|brand voice/i);
  });

  it('gives no left/right directions, which are wrong when the list sits above at 375 px (spec 017)', async () => {
    owned.brands = [{ id: 'b1', brandName: 'Roastery' }];
    renderWithAuth(<BrandVoiceForm />);
    await screen.findByText('Roastery');
    expect(document.body.textContent).toContain('Choose a voice from your list');
    expect(document.body.textContent).not.toMatch(/on the (left|right)/i);
  });
});

describe('CampaignForm copy (spec 017)', () => {
  it('gives no left/right directions and confirms a save on the list', async () => {
    const { default: CampaignForm } = await import('../components/CampaignForm');
    owned.campaigns = [{ id: 'c1', name: 'Spring', status: 'draft' }];
    renderWithAuth(<CampaignForm />);
    await screen.findByText('Spring');
    expect(document.body.textContent).toContain('Choose a campaign from your list');
    expect(document.body.textContent).not.toMatch(/on the (left|right)/i);

    fireEvent.click(screen.getByRole('button', { name: /^New$/ }));
    const name = await screen.findByPlaceholderText('A clear, memorable name for this campaign');
    fireEvent.change(name, { target: { value: 'Autumn' } });
    fireEvent.submit(name.closest('form')!);
    expect(await screen.findByTestId('campaign-saved-notice')).toHaveTextContent('"Autumn" created as draft.');
  });
});

describe('ContextSelector copy', () => {
  it('offers a "Voice" picker whose first option is "None (no Voice Match)"', async () => {
    owned.brands = [{ id: 'b1', brandName: 'Roastery' }, { id: 'b2' }];
    renderWithAuth(<ContextSelector brandId="" campaignId="" onChange={vi.fn()} />);
    const select = await screen.findByRole('combobox', { name: 'Voice' }) as HTMLSelectElement;
    expect(select.options[0].textContent).toBe('None (no Voice Match)');
    expect(screen.getByRole('option', { name: 'Untitled voice' })).toBeInTheDocument();
    expectNoBrandWording();
  });
});
