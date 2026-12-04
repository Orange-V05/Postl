import { render, screen, fireEvent, within } from '@testing-library/react';
import PostHistory from './PostHistory';
import { AuthContext } from '../context/AuthContext';

// Stored posts for the mocked Firestore query; each test sets its own.
const store: { posts: Array<Record<string, unknown>> } = { posts: [] };

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), startAfter: vi.fn(),
  doc: vi.fn(), deleteDoc: vi.fn(async () => {}), updateDoc: vi.fn(async () => {}), serverTimestamp: vi.fn(() => new Date()),
  getDocs: vi.fn(async () => ({ docs: store.posts.map(({ id, ...data }) => ({ id, data: () => data })) })),
}));

const EXPLANATION_END = 'Not a prediction of reach or engagement';

// Newest first by default, which is not the Platform Fit order.
const post = (id: string, seconds: number, extra: Record<string, unknown> = {}) => ({
  id, content: `Content of ${id}.`, category: 'single', platform: 'linkedin', timestamp: { seconds }, ...extra,
});

async function renderHistory(posts: Array<Record<string, unknown>>) {
  store.posts = posts;
  render(
    <AuthContext.Provider value={{ user: { uid: 'u1' } as any, loading: false, login: vi.fn(), logout: vi.fn(), getToken: vi.fn(async () => 'token') }}>
      <PostHistory />
    </AuthContext.Provider>,
  );
  await screen.findByText('CONTENT LIBRARY');
}

const mixed = () => [
  post('studio72', 1, { platformFitScore: 72 }),
  post('oldRepurpose55', 2, { engagementScore: 55 }),
  post('zero', 3, { platformFitScore: 0 }),
  post('unscored', 4),
];

const order = (ids: string[]) => {
  const text = document.body.textContent || '';
  return [...ids].sort((a, b) => text.indexOf(`Content of ${a}.`) - text.indexOf(`Content of ${b}.`));
};

describe('PostHistory Platform Fit badge', () => {
  it('labels every scored post, reads either field, shows 0 and skips posts with no score', async () => {
    await renderHistory(mixed());
    for (const score of [72, 55, 0]) {
      expect(screen.getByText(`Platform Fit ${score}`)).toBeInTheDocument();
      // The accessible text (visually hidden), not the title tooltip.
      const hidden = screen.getByText(new RegExp(`^Platform Fit ${score} of 100\\.`));
      expect(hidden).toHaveClass('sr-only');
      expect(hidden).toHaveTextContent(EXPLANATION_END);
    }
    expect(screen.getAllByTestId('platform-fit-badge')).toHaveLength(3);
    const unscoredCard = screen.getByText('Content of unscored.').parentElement!;
    expect(within(unscoredCard).queryByTestId('platform-fit-badge')).not.toBeInTheDocument();
  });

  it('sorts "By Platform Fit" highest first, with unscored posts after a real 0', async () => {
    await renderHistory(mixed());
    expect(order(['studio72', 'oldRepurpose55', 'zero', 'unscored'])).toEqual(['unscored', 'zero', 'oldRepurpose55', 'studio72']);
    fireEvent.click(screen.getByText('Sort'));
    expect(screen.queryByText(/By engagement score/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('By Platform Fit'));
    expect(order(['studio72', 'oldRepurpose55', 'zero', 'unscored'])).toEqual(['studio72', 'oldRepurpose55', 'zero', 'unscored']);
  });

  it.each([[80, 'text-success'], [79, 'text-warm'], [60, 'text-warm'], [59, 'text-danger']])('colours %i with %s', async (score, cls) => {
    await renderHistory([post('one', 1, { platformFitScore: score })]);
    expect(screen.getByTestId('platform-fit-badge')).toHaveClass(cls);
  });

  it('never says "engagement score", and mentions engagement only in the disclaimer', async () => {
    await renderHistory(mixed());
    fireEvent.click(screen.getByText('Sort'));
    const text = document.body.textContent || '';
    expect(text).not.toMatch(/engagement score/i);
    expect(text.replaceAll('Not a prediction of reach or engagement', '')).not.toMatch(/engagement/i);
  });

  it('never wraps the badge onto two lines', async () => {
    await renderHistory([post('one', 1, { platformFitScore: 93 })]);
    expect(screen.getByTestId('platform-fit-badge')).toHaveClass('whitespace-nowrap');
  });
});

describe('PostHistory format pill (spec 017)', () => {
  const card = (id: string) => screen.getByText(`Content of ${id}.`).parentElement!;

  it('shows a studio post\'s contentType with the picker label', async () => {
    await renderHistory([post('studio', 1, { category: undefined, contentType: 'script' })]);
    expect(within(card('studio')).getByTestId('format-pill')).toHaveTextContent('Video Script');
  });

  it('renders no empty pill when a post has no format', async () => {
    await renderHistory([post('bare', 1, { category: undefined })]);
    expect(within(card('bare')).queryByTestId('format-pill')).not.toBeInTheDocument();
    const tagRow = within(card('bare')).getByText('LinkedIn').parentElement!;
    for (const pill of Array.from(tagRow.children)) expect(pill.textContent?.trim()).not.toBe('');
  });

  it('still shows a Repurpose post\'s category label', async () => {
    await renderHistory([post('rep', 1, { category: 'caption' })]);
    expect(within(card('rep')).getByTestId('format-pill')).toHaveTextContent('Caption + Tags');
  });
});
