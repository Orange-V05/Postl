import { render, screen, fireEvent } from '@testing-library/react';
import BrandVoiceForm from './BrandVoiceForm';
import CampaignForm from './CampaignForm';
import { AuthContext } from '../context/AuthContext';
import { BRAND_LIMITS, CAMPAIGN_LIMITS } from '../lib/fieldLimits';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), doc: vi.fn(), deleteDoc: vi.fn(), updateDoc: vi.fn(async () => {}),
  addDoc: vi.fn(async () => ({ id: 'new1' })), serverTimestamp: vi.fn(() => new Date()),
}));
vi.mock('../lib/ownedDocs', () => ({ loadOwnedDocs: vi.fn(async () => []) }));
vi.mock('../api/client', () => ({ compileBrandVoice: vi.fn(async () => ({})) }));

const auth = { user: { uid: 'u1', email: 'a@example.com' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') };
const renderWithAuth = (ui: JSX.Element) => render(<AuthContext.Provider value={auth}>{ui}</AuthContext.Provider>);

describe('BrandVoiceForm field limits', () => {
  it('caps every field at its firestore.rules limit and counts sample characters', async () => {
    renderWithAuth(<BrandVoiceForm />);
    fireEvent.click(await screen.findByRole('button', { name: /Create First Profile/ }));
    await screen.findByPlaceholderText('The name of this brand voice profile');

    expect(screen.getByPlaceholderText('The name of this brand voice profile')).toHaveAttribute('maxLength', String(BRAND_LIMITS.brandName));
    expect(screen.getByPlaceholderText('e.g. SaaS, fitness, fintech, lifestyle')).toHaveAttribute('maxLength', String(BRAND_LIMITS.industry));
    const sample = screen.getByPlaceholderText(/Paste 3–10 representative posts/);
    expect(sample).toHaveAttribute('maxLength', String(BRAND_LIMITS.sampleContent));
    // Every brand text field carries a cap.
    const inputs = [...document.querySelectorAll('form input, form textarea')];
    expect(inputs).toHaveLength(Object.keys(BRAND_LIMITS).length);
    inputs.forEach(el => expect(el).toHaveAttribute('maxLength'));

    expect(screen.getByText('0 / 12,000')).toBeInTheDocument();
    fireEvent.change(sample, { target: { value: 'x'.repeat(1234) } });
    expect(screen.getByText('1,234 / 12,000')).toBeInTheDocument();
  });
});

describe('CampaignForm field limits', () => {
  it('caps text fields at their firestore.rules limits', async () => {
    renderWithAuth(<CampaignForm />);
    fireEvent.click(await screen.findByRole('button', { name: /Create First Campaign/ }));
    await screen.findByPlaceholderText('A clear, memorable name for this campaign');

    expect(screen.getByPlaceholderText('A clear, memorable name for this campaign')).toHaveAttribute('maxLength', String(CAMPAIGN_LIMITS.name));
    expect(screen.getByPlaceholderText('Who is this campaign for?')).toHaveAttribute('maxLength', String(CAMPAIGN_LIMITS.audience));
    expect(screen.getByPlaceholderText(/What value proposition/)).toHaveAttribute('maxLength', String(CAMPAIGN_LIMITS.offer));
    expect(screen.getByPlaceholderText(/single most important thing/)).toHaveAttribute('maxLength', String(CAMPAIGN_LIMITS.keyMessage));
    expect(screen.getByPlaceholderText(/Sign up free/)).toHaveAttribute('maxLength', String(CAMPAIGN_LIMITS.CTA));
    expect(screen.getByPlaceholderText(/Strategy notes/)).toHaveAttribute('maxLength', String(CAMPAIGN_LIMITS.notes));
  });

  it('refuses to save more than 20 tags and says how many to remove', async () => {
    const { addDoc } = await import('firebase/firestore');
    vi.mocked(addDoc).mockClear();
    renderWithAuth(<CampaignForm />);
    fireEvent.click(await screen.findByRole('button', { name: /Create First Campaign/ }));
    await screen.findByPlaceholderText('A clear, memorable name for this campaign');

    fireEvent.change(screen.getByPlaceholderText('A clear, memorable name for this campaign'), { target: { value: 'Launch' } });
    fireEvent.change(screen.getByPlaceholderText(/Internal labels/), { target: { value: Array.from({ length: 23 }, (_, i) => `t${i}`).join(', ') } });
    fireEvent.click(screen.getByRole('button', { name: /Save Campaign/ }));

    expect(await screen.findByText('Tags can hold up to 20 items; you have 23. Remove 3 and save again.')).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
  });
});
