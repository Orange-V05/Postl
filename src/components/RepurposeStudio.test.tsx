import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RepurposeStudio, { REPURPOSE_EMPTY_TEXT } from './RepurposeStudio';
import { AuthContext } from '../context/AuthContext';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(() => 'posts'), addDoc: vi.fn(async () => ({ id: 'saved' })), serverTimestamp: vi.fn(() => 'now') }));
// The real error mapping (spec 015); only the request is mocked.
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  repurposeContent: vi.fn(),
}));
vi.mock('../store/useStore', () => ({
  useStore: () => ({ prefs: { selectedModel: 'free-cloud', tone: 'professional' }, incrementUsage: vi.fn() }),
}));

const SOURCE = 'Our roastery now ships single-origin beans every Wednesday to every city.';

const asset = (output: string, score: number | null) => ({
  output, content: `Draft for ${output}.`,
  ...(score === null ? {} : { analysis: { score, label: 'x' } }),
});

async function renderAndRepurpose(assets: Array<Record<string, unknown>>, objectiveLabel?: string) {
  const client = await import('../api/client');
  const repurpose = vi.mocked(client.repurposeContent);
  repurpose.mockReset();
  repurpose.mockResolvedValue({ requestId: 'r', assets, failed: [] } as any);
  render(
    <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
      <RepurposeStudio />
    </AuthContext.Provider>,
  );
  fireEvent.change(screen.getByPlaceholderText(/Paste your blog post/), { target: { value: SOURCE } });
  if (objectiveLabel) {
    const option = screen.getByRole('option', { name: objectiveLabel }) as HTMLOptionElement;
    fireEvent.change(screen.getByRole('combobox'), { target: { value: option.value } });
  }
  fireEvent.click(screen.getByText('Repurpose content'));
  await waitFor(() => expect(repurpose).toHaveBeenCalled());
  if (assets.length) await screen.findByText(`Draft for ${assets[0].output}.`);
  return repurpose;
}

describe('RepurposeStudio Platform Fit', () => {
  beforeEach(async () => {
    const { addDoc } = await import('firebase/firestore');
    vi.mocked(addDoc).mockClear();
  });

  it('labels each card, explains the score once and saves platformFitScore', async () => {
    await renderAndRepurpose([asset('linkedin-single', 85), asset('twitter-single', 40)]);
    expect(screen.getByText('Platform Fit 85')).toBeInTheDocument();
    expect(screen.getByText('Platform Fit 40')).toBeInTheDocument();
    expect(screen.getByText('Strong fit')).toBeInTheDocument();
    expect(screen.getByText('Needs work')).toBeInTheDocument();
    expect(screen.getByText(/^Platform Fit 85 of 100\..*Not a prediction of reach or engagement/)).toHaveClass('sr-only');
    // The explanation is on screen (not only in a tooltip or for screen readers), once.
    const visible = screen.getAllByText(/Checks length, opening line, readability/).filter((el) => !el.classList.contains('sr-only'));
    expect(visible).toHaveLength(1);

    const { addDoc } = await import('firebase/firestore');
    fireEvent.click(screen.getAllByTitle('Save to library')[0]);
    await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
    const saved = vi.mocked(addDoc).mock.calls[0][1] as Record<string, unknown>;
    expect(saved).toMatchObject({ platformFitScore: 85, content: 'Draft for linkedin-single.', platform: 'linkedin', category: 'single', tone: 'professional', repurposedFrom: 'notes', status: 'draft', userId: 'u1' });
    expect(saved).not.toHaveProperty('engagementScore');
  });

  it('saves platformFitScore: null when the asset has no analysis', async () => {
    await renderAndRepurpose([asset('linkedin-single', null)]);
    expect(screen.queryByTestId('platform-fit-badge')).not.toBeInTheDocument();
    const { addDoc } = await import('firebase/firestore');
    fireEvent.click(screen.getByTitle('Save to library'));
    await waitFor(() => expect(addDoc).toHaveBeenCalledTimes(1));
    const saved = vi.mocked(addDoc).mock.calls[0][1] as Record<string, unknown>;
    expect(saved.platformFitScore).toBeNull();
    expect(saved).not.toHaveProperty('engagementScore');
  });

  it.each([[80, 'text-success'], [79, 'text-warm'], [60, 'text-warm'], [59, 'text-danger']])('colours %i with %s', async (score, cls) => {
    await renderAndRepurpose([asset('linkedin-single', score)]);
    expect(screen.getByTestId('platform-fit-badge')).toHaveClass(cls);
  });

  it.each([['Generate Leads', 'lead-generation'], ['Build Awareness', 'awareness']])('"%s" sends objective %s', async (label, id) => {
    const repurpose = await renderAndRepurpose([asset('linkedin-single', 70)], label);
    expect(repurpose.mock.calls[0][1]).toMatchObject({ objective: id });
  });

  it('sends the default targets and never asks for a fresh draft', async () => {
    const repurpose = await renderAndRepurpose([asset('linkedin-single', 70)]);
    const body = repurpose.mock.calls[0][1] as Record<string, unknown>;
    expect(body.outputs).toEqual(expect.arrayContaining(['linkedin-single', 'twitter-single']));
    expect(body).not.toHaveProperty('fresh');
  });

  it('caps the source at 8,000 characters and shows the characters left near the limit', async () => {
    render(
      <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
        <RepurposeStudio />
      </AuthContext.Provider>,
    );
    const textarea = screen.getByPlaceholderText(/Paste your blog post/);
    expect(textarea).toHaveAttribute('maxLength', '8000');
    fireEvent.change(textarea, { target: { value: SOURCE } });
    expect(screen.queryByText(/characters left/)).not.toBeInTheDocument();
    fireEvent.change(textarea, { target: { value: 'word '.repeat(1520) } });
    expect(screen.getByText(/400 characters left/)).toHaveClass('text-warm');
  });

  it('sends at most 5 targets, the server limit', async () => {
    const client = await import('../api/client');
    const repurpose = vi.mocked(client.repurposeContent);
    repurpose.mockReset();
    repurpose.mockResolvedValue({ requestId: 'r', assets: [asset('linkedin-single', 70)], failed: [] } as any);
    render(
      <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
        <RepurposeStudio />
      </AuthContext.Provider>,
    );
    for (const label of ['Instagram caption', 'TikTok script', 'Email newsletter', 'Blog outline']) fireEvent.click(screen.getByText(label));
    expect(screen.getByText('(5 selected)')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Paste your blog post/), { target: { value: SOURCE } });
    fireEvent.click(screen.getByText('Repurpose content'));
    await waitFor(() => expect(repurpose).toHaveBeenCalled());
    expect((repurpose.mock.calls[0][1] as { outputs: string[] }).outputs).toHaveLength(5);
  });

  it('never says "engagement score"; engagement appears only in the disclaimer and the objective option', async () => {
    await renderAndRepurpose([asset('linkedin-single', 85), asset('twitter-single', 40)]);
    const text = document.body.textContent || '';
    expect(text).not.toMatch(/engagement score/i);
    const rest = text.replaceAll('Not a prediction of reach or engagement', '').replaceAll('Drive engagement', '');
    expect(rest).not.toMatch(/engagement/i);
  });
});

describe('RepurposeStudio empty state and errors (spec 015)', () => {
  const renderStudio = () => render(
    <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
      <RepurposeStudio />
    </AuthContext.Provider>,
  );

  it('the empty state says the 20-word minimum, does not spin, and says nothing about brands', () => {
    const { container } = renderStudio();
    expect(screen.getByText(REPURPOSE_EMPTY_TEXT)).toBeInTheDocument();
    expect(REPURPOSE_EMPTY_TEXT).toContain('20 words');
    const icon = screen.getByText(REPURPOSE_EMPTY_TEXT).parentElement!.firstElementChild as HTMLElement;
    expect(icon.getAttribute('style') || '').not.toMatch(/rotate/);
    expect(container.textContent).not.toMatch(/brand/i);
  });

  it('an error is announced and "Try again" repeats the request', async () => {
    const client = await import('../api/client');
    const repurpose = vi.mocked(client.repurposeContent);
    repurpose.mockReset();
    repurpose.mockRejectedValueOnce(new client.ApiClientError(0, { code: 'network_unavailable', message: 'raw', retryable: true }));
    renderStudio();
    fireEvent.change(screen.getByPlaceholderText(/Paste your blog post/), { target: { value: SOURCE } });
    fireEvent.click(screen.getByText('Repurpose content'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("POSTL can't reach its server");
    expect(alert.textContent).not.toMatch(/brand/i);
    repurpose.mockResolvedValueOnce({ requestId: 'r', assets: [asset('linkedin-single', 70)], failed: [] } as any);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Draft for linkedin-single.')).toBeInTheDocument();
    expect(repurpose).toHaveBeenCalledTimes(2);
  });

  it('the 8,000-character limit says what to do', async () => {
    const client = await import('../api/client');
    const repurpose = vi.mocked(client.repurposeContent);
    repurpose.mockReset();
    const tooLong = 'Your source text is over 8,000 characters. Shorten it and try again.';
    repurpose.mockRejectedValueOnce(new client.ApiClientError(400, { code: 'validation_error', message: tooLong }));
    renderStudio();
    fireEvent.change(screen.getByPlaceholderText(/Paste your blog post/), { target: { value: SOURCE } });
    fireEvent.click(screen.getByText('Repurpose content'));
    expect(await screen.findByRole('alert')).toHaveTextContent(tooLong);
  });

  it('a skipped output gives its reason from the code, not the provider text', async () => {
    const client = await import('../api/client');
    const repurpose = vi.mocked(client.repurposeContent);
    repurpose.mockReset();
    repurpose.mockResolvedValueOnce({ requestId: 'r', assets: [asset('linkedin-single', 70)], failed: [{ output: 'x-single', code: 'ai_timeout', message: 'upstream 504 from provider' }] } as any);
    renderStudio();
    fireEvent.change(screen.getByPlaceholderText(/Paste your blog post/), { target: { value: SOURCE } });
    fireEvent.click(screen.getByText('Repurpose content'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('1 of 2 outputs were skipped. The AI took too long to answer.');
    expect(alert).not.toHaveTextContent('upstream');
  });
});
