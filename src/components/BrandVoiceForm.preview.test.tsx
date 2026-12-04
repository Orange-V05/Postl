import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BrandVoiceForm from './BrandVoiceForm';
import { AuthContext } from '../context/AuthContext';
import { flags } from '../config/flags';

// Spec 018: the live voice profile preview in the Your Voice form, behind the `firstRun` flag.

const owned: { brands: Array<Record<string, unknown>> } = { brands: [] };

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ name })), doc: vi.fn(), deleteDoc: vi.fn(async () => {}), updateDoc: vi.fn(async () => {}),
  addDoc: vi.fn(async () => ({ id: 'new1' })), serverTimestamp: vi.fn(() => 'ts'),
}));
vi.mock('../lib/ownedDocs', () => ({
  loadOwnedDocs: vi.fn(async () => owned.brands),
}));
vi.mock('../api/client', () => ({
  compileBrandVoice: vi.fn(async () => ({ brandId: 'new1', voiceProfile: { sampleCount: 3, confidence: 'medium', signatureWords: ['shipping', 'honest', 'notes', 'fourth'], version: 'voice-v1' }, reason: null })),
}));

const auth = { user: { uid: 'u1', email: 'a@example.com' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') };
const renderForm = () => render(<AuthContext.Provider value={auth}><BrandVoiceForm /></AuthContext.Provider>);

const POSTS = [
  'Shipping the new invoices page took a week longer than planned.\n\nI kept it simple anyway: one table, one button, nothing hidden.',
  'Our support queue halved after shipping the search fix.\n\nNobody asked for it. Everyone noticed it.',
  'I wrote the release notes before writing the code this time.\n\nIt kept the scope honest and the shipping date real.',
].join('\n---\n');

const OLD_HINT = 'Paste 3–10 representative posts, separated by a blank line';

async function openNewVoice() {
  renderForm();
  fireEvent.click(await screen.findByRole('button', { name: /Add your first voice/ }));
  return (await screen.findByPlaceholderText(/^Paste 3–10/)) as HTMLTextAreaElement;
}

beforeEach(() => { owned.brands = []; });
afterEach(() => { flags.firstRun = false; });

describe('BrandVoiceForm with firstRun on', () => {
  beforeEach(() => { flags.firstRun = true; });

  it('shows the preview as samples are typed, with the --- hint', async () => {
    const textarea = await openNewVoice();
    const hint = screen.getByTestId('hint-sampleContent');
    expect(hint).toHaveTextContent('Paste 3–10 of your posts. Put a line with --- between posts.');
    // The separator is shown in monospace so its three hyphens stay visible.
    expect(hint.querySelector('code')).toHaveTextContent(/^---$/);
    expect(hint.querySelector('code')).toHaveClass('font-mono');
    expect(textarea.placeholder).toBe('Paste 3–10 of your posts. Put a line with --- between posts.');
    expect(screen.queryByText(OLD_HINT)).not.toBeInTheDocument();
    expect(screen.getByTestId('voice-profile-preview')).toHaveTextContent('0 posts read');
    fireEvent.change(textarea, { target: { value: POSTS } });
    expect(await screen.findByText('3 posts read')).toBeInTheDocument();
    expect(screen.getByText(/^Medium:/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Signature words' })).toHaveTextContent('shipping');
    expect(screen.queryByTestId('paragraph-nudge')).not.toBeInTheDocument();
  });

  it('nudges toward --- when blank lines are splitting posts into paragraphs', async () => {
    const textarea = await openNewVoice();
    fireEvent.change(textarea, { target: { value: POSTS.split('\n---\n').join('\n\n') } });
    expect(await screen.findByText('6 posts read')).toBeInTheDocument();
    const nudge = screen.getByTestId('paragraph-nudge');
    expect(nudge).toHaveTextContent('Counting each paragraph as a post. Put --- on its own line between posts.');
    expect(nudge.querySelector('code')).toHaveTextContent(/^---$/);
    fireEvent.change(textarea, { target: { value: POSTS } });
    expect(await screen.findByText('3 posts read')).toBeInTheDocument();
    expect(screen.queryByTestId('paragraph-nudge')).not.toBeInTheDocument();
  });

  it('saves without voiceAnalysis and shows up to 3 signature words on the card', async () => {
    const { addDoc } = await import('firebase/firestore');
    vi.mocked(addDoc).mockClear();
    const textarea = await openNewVoice();
    fireEvent.change(screen.getByPlaceholderText(/Whose voice is this/), { target: { value: 'QA Voice' } });
    fireEvent.change(textarea, { target: { value: POSTS } });
    // After the save the list reloads with the stored profile (the server wrote it on compile).
    owned.brands = [{ id: 'new1', brandName: 'QA Voice', sampleContent: POSTS, voiceProfile: { sampleCount: 3, confidence: 'medium' } }];
    fireEvent.click(screen.getByRole('button', { name: /Save voice/ }));
    await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(addDoc).mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('voiceAnalysis');
    expect(payload.sampleContent).toBe(POSTS);
    const words = await screen.findByTestId('card-signature-words');
    expect(words).toHaveTextContent('Signature words: shipping, honest, notes');
    expect(words).not.toHaveTextContent('fourth');
    expect(screen.getByText(/Voice profile: 3 samples, medium confidence/)).toBeInTheDocument();
  });

  it('shows signature words stored on a loaded voice', async () => {
    owned.brands = [{ id: 'b1', brandName: 'Roastery', sampleContent: 'x', voiceProfile: { sampleCount: 4, confidence: 'medium', signatureWords: ['roast', 'farm'] } }];
    renderForm();
    expect(await screen.findByTestId('card-signature-words')).toHaveTextContent('Signature words: roast, farm');
  });
});

describe('BrandVoiceForm with firstRun off (default)', () => {
  it('renders no preview, keeps the old hint and shows no card signature words', async () => {
    owned.brands = [{ id: 'b1', brandName: 'Roastery', sampleContent: 'x', voiceProfile: { sampleCount: 4, confidence: 'medium', signatureWords: ['roast', 'farm'] } }];
    renderForm();
    await screen.findByText('Roastery');
    expect(screen.queryByTestId('card-signature-words')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add a voice/ }));
    const textarea = await screen.findByPlaceholderText(OLD_HINT);
    fireEvent.change(textarea, { target: { value: POSTS } });
    expect(screen.getAllByText(OLD_HINT).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('voice-profile-preview')).not.toBeInTheDocument();
    expect(screen.queryByText(/posts read/)).not.toBeInTheDocument();
  });

  it('also saves without voiceAnalysis', async () => {
    const { addDoc } = await import('firebase/firestore');
    vi.mocked(addDoc).mockClear();
    await openNewVoice();
    fireEvent.change(screen.getByPlaceholderText(/Whose voice is this/), { target: { value: 'QA Voice' } });
    fireEvent.click(screen.getByRole('button', { name: /Save voice/ }));
    await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
    expect(vi.mocked(addDoc).mock.calls[0][1]).not.toHaveProperty('voiceAnalysis');
  });
});
