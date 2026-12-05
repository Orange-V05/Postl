import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import ContextSelector, { ADD_VOICE_LINE } from './ContextSelector';
import { AuthContext } from '../../context/AuthContext';
import { flags } from '../../config/flags';
import { loadOwnedDocs } from '../../lib/ownedDocs';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../lib/ownedDocs', () => ({ loadOwnedDocs: vi.fn(async () => []) }));

const BRAND = { id: 'b1', brandName: 'Roastery' };
const CAMPAIGN = { id: 'c1', name: 'Spring launch', status: 'active', objective: 'lead_generation' };

function renderSelector(brands: unknown[], campaigns: unknown[]) {
  const load = vi.mocked(loadOwnedDocs);
  load.mockReset();
  load.mockImplementation(async (_db, name) => (name === 'brands' ? brands : name === 'campaigns' ? campaigns : []) as any);
  const onChange = vi.fn();
  const view = render(
    <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
      <ContextSelector brandId="" campaignId="" onChange={onChange} />
    </AuthContext.Provider>,
  );
  return { load, view };
}

describe('ContextSelector and the campaigns flag (spec 022)', () => {
  afterEach(() => { flags.campaigns = false; });

  it('flag off: shows the Voice picker only and never loads campaigns', async () => {
    flags.campaigns = false;
    const { load } = renderSelector([BRAND], [CAMPAIGN]);
    expect(await screen.findByRole('combobox', { name: 'Voice' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Campaign' })).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(expect.anything(), 'brands', 'u1');
    expect(load.mock.calls.some(([, name]) => name === 'campaigns')).toBe(false);
  });

  // Spec 015 changed this: with no voices there are no pickers, but one line says what Voice Match needs.
  it('flag off: with no voices and one campaign it shows no picker, only the "Add your voice" line', async () => {
    flags.campaigns = false;
    const { load } = renderSelector([], [CAMPAIGN]);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(await screen.findByTestId('add-voice-line')).toHaveTextContent(ADD_VOICE_LINE);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(load.mock.calls.some(([, name]) => name === 'campaigns')).toBe(false);
  });

  it('flag on: the Campaign picker shows as before', async () => {
    flags.campaigns = true;
    const { load } = renderSelector([BRAND], [CAMPAIGN]);
    expect(await screen.findByRole('combobox', { name: 'Campaign' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Voice' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Spring launch' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(expect.anything(), 'campaigns', 'u1');
  });
});

describe('ContextSelector "Add your voice" line (spec 015)', () => {
  const renderWith = (load: () => Promise<unknown[]>, onAddVoice?: () => void) => {
    vi.mocked(loadOwnedDocs).mockReset();
    vi.mocked(loadOwnedDocs).mockImplementation(load as any);
    return render(
      <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
        <ContextSelector brandId="" campaignId="" onChange={vi.fn()} onAddVoice={onAddVoice} />
      </AuthContext.Provider>,
    );
  };

  it('with no voices, the line links to Your Voice and says nothing about brands', async () => {
    const onAddVoice = vi.fn();
    renderWith(async () => [], onAddVoice);
    fireEvent.click(await screen.findByRole('button', { name: ADD_VOICE_LINE }));
    expect(onAddVoice).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toMatch(/brand/i);
  });

  it('is not shown when the voices could not be read, or when there is a voice', async () => {
    const failed = renderWith(async () => { throw new Error('offline'); });
    await waitFor(() => expect(loadOwnedDocs).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId('add-voice-line')).not.toBeInTheDocument();
    failed.unmount();

    renderWith(async () => [BRAND]);
    await screen.findByRole('combobox', { name: 'Voice' });
    expect(screen.queryByTestId('add-voice-line')).not.toBeInTheDocument();
  });
});
