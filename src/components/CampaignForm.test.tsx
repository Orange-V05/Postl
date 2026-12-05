import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CampaignForm, { CAMPAIGNS_LOAD_FAILED, CAMPAIGN_EMPTY_TEXT } from './CampaignForm';
import { AuthContext } from '../context/AuthContext';
import { flags } from '../config/flags';
import { loadOwnedDocs } from '../lib/ownedDocs';

// Spec 015. CampaignForm is reachable only with the `campaigns` flag on (spec 022), so it is on here.
const owned: { campaigns: Array<Record<string, unknown>> } = { campaigns: [] };

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), doc: vi.fn(), addDoc: vi.fn(async () => ({ id: 'c-new' })), updateDoc: vi.fn(async () => {}),
  deleteDoc: vi.fn(async () => {}), serverTimestamp: vi.fn(() => 'ts'),
}));
vi.mock('../lib/ownedDocs', () => ({ loadOwnedDocs: vi.fn(async () => owned.campaigns) }));

const renderForm = () => render(
  <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
    <CampaignForm />
  </AuthContext.Provider>,
);

beforeEach(() => {
  flags.campaigns = true;
  owned.campaigns = [];
});
afterEach(() => { flags.campaigns = false; });

describe('CampaignForm load failures, deletes and the empty state (spec 015)', () => {
  it('a failed read says it could not load, offers "Try again", and does not say "No campaigns yet"', async () => {
    vi.mocked(loadOwnedDocs).mockRejectedValueOnce(new Error('offline'));
    owned.campaigns = [{ id: 'c1', name: 'Spring', status: 'draft' }];
    renderForm();
    expect(await screen.findByText(CAMPAIGNS_LOAD_FAILED)).toBeInTheDocument();
    expect(screen.queryByText('No campaigns yet')).not.toBeInTheDocument();
    expect(screen.queryByText(CAMPAIGN_EMPTY_TEXT)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Spring')).toBeInTheDocument();
    expect(screen.queryByText(CAMPAIGNS_LOAD_FAILED)).not.toBeInTheDocument();
  });

  it('a rejected delete keeps the campaign and shows a notice', async () => {
    const { deleteDoc } = await import('firebase/firestore');
    vi.mocked(deleteDoc).mockRejectedValueOnce(new Error('permission-denied'));
    owned.campaigns = [{ id: 'c1', name: 'Spring', status: 'draft' }];
    const { container } = renderForm();
    await screen.findByText('Spring');
    // The card's icon buttons: status, edit, delete (accessible names come in spec 016).
    const cardButtons = container.querySelectorAll('.group button');
    fireEvent.click(cardButtons[cardButtons.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete that campaign");
    expect(screen.getByText('Spring')).toBeInTheDocument();
  });

  it('the empty state says what a campaign is for, with "Plan a campaign", and no brand wording', async () => {
    renderForm();
    expect(await screen.findByText(CAMPAIGN_EMPTY_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Plan a campaign' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/brand|empty/i);
  });

  it('"New" with an empty list opens the form and moves focus to the Name field', async () => {
    renderForm();
    await screen.findByText(CAMPAIGN_EMPTY_TEXT);
    fireEvent.click(screen.getByRole('button', { name: /^New$/ }));
    const name = await screen.findByPlaceholderText('A clear, memorable name for this campaign');
    await waitFor(() => expect(name).toHaveFocus());
  });

  it('"Plan a campaign" also focuses the Name field', async () => {
    renderForm();
    fireEvent.click(await screen.findByRole('button', { name: 'Plan a campaign' }));
    const name = await screen.findByPlaceholderText('A clear, memorable name for this campaign');
    await waitFor(() => expect(name).toHaveFocus());
  });
});
