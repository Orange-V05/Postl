import { render, screen, act } from '@testing-library/react';
import PostResultView, { type ResultVariant } from './PostResultView';
import type { VoiceMatch } from '../../api/client';

const match: VoiceMatch = {
  score: 84,
  label: 'sounds-like-you',
  notes: ['Sentences run longer than yours (14 vs 8 words per sentence).'],
  revisionHints: [],
  avoidHits: [],
  signatureHits: ['farm'],
  confidence: 'medium',
  profileVersion: 'voice-v0',
  measures: "How closely this draft's style matches your writing samples. It does not predict reach or engagement.",
};

const baseProps = {
  result: 'Short draft.',
  imagePrompt: '',
  category: 'single',
  platform: 'linkedin',
  seed: 1,
  fontSize: 28,
  copied: false,
  handleCopy: vi.fn(),
  feedbackStatus: null,
  handleFeedback: vi.fn(),
};

// The draft types itself out first; extra panels appear once it has finished.
function renderFinished(props: Partial<React.ComponentProps<typeof PostResultView>> = {}) {
  vi.useFakeTimers();
  render(<PostResultView {...baseProps} {...props} />);
  // 12 ms per character; 20 s covers every draft used here (the longest is 1,100 characters).
  act(() => { vi.advanceTimersByTime(20_000); });
  vi.useRealTimers();
}

// One server variant carrying the given per-variant values.
function one(extra: Partial<ResultVariant>, content = baseProps.result) {
  return { result: content, variants: [{ content, ...extra }] };
}

const draft349 =`${'Fresh roast, honest price. '.repeat(12)}${'x'.repeat(25)}`;

describe('PostResultView Platform Fit and stats', () => {
  it('shows Platform Fit with its label, what it checks and what it is not', () => {
    renderFinished(one({ platformFit: { score: 72, label: 'usable' } }));
    const panel = screen.getByRole('region', { name: 'Platform Fit' });
    expect(panel).toHaveTextContent('72');
    expect(panel).toHaveTextContent('Usable');
    expect(panel).toHaveTextContent('Checks length, opening line, readability, call to action, tone and fit with your goal.');
    expect(panel).toHaveTextContent(/not a prediction of reach or engagement/i);
  });

  it('uses the backend thresholds for its label', () => {
    renderFinished(one({ platformFit: { score: 85, label: 'strong' } }));
    expect(screen.getByRole('region', { name: 'Platform Fit' })).toHaveTextContent('Strong fit');
  });

  it('shows a score of 0 instead of hiding it', () => {
    renderFinished(one({ platformFit: { score: 0, label: 'needs-work' } }));
    const panel = screen.getByRole('region', { name: 'Platform Fit' });
    expect(panel).toHaveTextContent('0');
    expect(panel).toHaveTextContent('Needs work');
  });

  it.each([
    ['unbranded', {}],
    ['branded', { voiceMatch: match }],
  ])('makes no engagement, momentum or "excellent" claims (%s)', (_name, extra) => {
    renderFinished(one({ platformFit: { score: 90, label: 'strong' }, ...extra }, draft349));
    // Make sure the finished view (with its score panels) is what we are checking.
    expect(screen.getByRole('region', { name: 'Platform Fit' })).toBeInTheDocument();
    const text = document.body.textContent || '';
    // Disclaimers that deny an engagement prediction are allowed (Platform Fit and Voice Match each have one).
    const withoutDisclaimers = text.replace(/(not a prediction of|does not predict) reach or engagement/gi, '');
    expect(withoutDisclaimers).not.toMatch(/engagement/i);
    expect(text).not.toMatch(/momentum/i);
    expect(text).not.toMatch(/excellent/i);
  });

  it('shows Words, Sentences, Hashtags in draft and Read stat tiles', () => {
    renderFinished({ result: draft349 });
    for (const label of ['Words', 'Sentences', 'Hashtags in draft', 'Read']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('names the suggested tags apart from the tags in the draft, and stacks strategy cards on phones (spec 017)', () => {
    renderFinished(one({ hashtags: '#coffee #roast', framework: 'AIDA' }));
    expect(screen.getByText('Suggested hashtags')).toBeInTheDocument();
    expect(screen.getByText('Hashtags in draft')).toBeInTheDocument();
    expect(screen.queryByText('Hashtags')).not.toBeInTheDocument();
    const grid = screen.getByTestId('strategy-grid');
    expect(grid).toHaveClass('grid-cols-1');
    expect(grid).toHaveClass('sm:grid-cols-2');
  });

  it('starts a long draft at the top of its scroll box instead of centring it out of reach (spec 017)', () => {
    const long = `Opening words of a long draft. ${'More roasting notes follow here. '.repeat(33)}`;
    expect(long.length).toBeGreaterThan(1100);
    renderFinished({ result: long });
    const box = screen.getByTestId('draft-scroll');
    expect(box).toHaveClass('overflow-y-auto');
    // justify-center with overflow pushes the start of tall content above the scrollable area.
    expect(box).not.toHaveClass('justify-center');
    expect(box.firstElementChild).toHaveClass('my-auto');
    expect(box.firstElementChild!.textContent).toMatch(/^"?Opening words of a long draft\./);
  });

  it('lets the result header wrap so the actions drop below the chips at 375 px (spec 017)', () => {
    renderFinished(one({ local: false }));
    expect(screen.getByTestId('result-header')).toHaveClass('flex-wrap');
  });

  it('shows one character count, against the platform limit', () => {
    expect(draft349).toHaveLength(349);
    renderFinished({ ...one({ platformFit: { score: 90, label: 'strong' }, charLimit: { max: 3000, kind: 'platform' } }, draft349), platform: 'linkedin' });
    expect(screen.getAllByText(/\b349 \/ \d+/)).toHaveLength(1);
    expect(screen.getByText('349 / 3000')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('/ 25');
  });
});

describe('PostResultView character bar (analysis.charLimit)', () => {
  it('words a suggested length as a suggestion, not a limit', () => {
    renderFinished({ ...one({ charLimit: { max: 1000, kind: 'guide' } }, 'x'.repeat(1100)), platform: 'tiktok', category: 'script' });
    expect(screen.getByText('1100 / 1000')).toBeInTheDocument();
    expect(screen.getByText('100 characters over the suggested length for TikTok')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/limit/i);
  });

  it('says "Within the suggested length" when a guide length is met', () => {
    renderFinished({ ...one({ charLimit: { max: 500, kind: 'guide' } }, 'Short ad.'), platform: 'ad' });
    expect(screen.getByText('9 / 500')).toBeInTheDocument();
    expect(screen.getByText('Within the suggested length for Ad Copy')).toBeInTheDocument();
  });

  it('behaves as before for a platform limit', () => {
    renderFinished({ ...one({ charLimit: { max: 280, kind: 'platform' } }, draft349), platform: 'twitter' });
    expect(screen.getByText('349 / 280')).toBeInTheDocument();
    expect(screen.getByText('69 characters over the Twitter / X limit')).toBeInTheDocument();
    renderFinished({ ...one({ charLimit: { max: 280, kind: 'platform' } }, 'Short.'), platform: 'twitter' });
    expect(screen.getByText('Fits Twitter / X')).toBeInTheDocument();
  });

  it.each(['tiktok', 'ad', 'twitter'])('shows no bar without a charLimit (%s)', (platform) => {
    renderFinished({ ...one({ platformFit: { score: 70, label: 'usable' } }, draft349), platform });
    const text = document.body.textContent || '';
    expect(text).not.toMatch(/\d+ \/ \d+/);
    expect(text).not.toContain('/ 2200');
    expect(text).not.toContain('/ 600');
    expect(text).not.toMatch(/Fits |over the/);
  });
});

describe('PostResultView Voice Match', () => {
  it('shows the score, label, notes and what it measures for a branded draft', () => {
    renderFinished(one({ voiceMatch: match }));
    const panel = screen.getByRole('region', { name: 'Voice Match' });
    expect(panel).toHaveTextContent('84');
    expect(panel).toHaveTextContent('Sounds like you');
    expect(panel).not.toHaveTextContent(/\bbrand/i);
    expect(panel).toHaveTextContent('Sentences run longer than yours');
    expect(panel).toHaveTextContent('does not predict reach or engagement');
    expect(panel).toHaveTextContent('Profile confidence: medium');
  });

  it('shows nothing extra for a draft generated without a brand', () => {
    renderFinished();
    expect(screen.queryByRole('region', { name: 'Voice Match' })).not.toBeInTheDocument();
    renderFinished(one({ voiceMatch: null }));
    expect(screen.queryByRole('region', { name: 'Voice Match' })).not.toBeInTheDocument();
  });
});

describe('PostResultView per-variant details', () => {
  const variantSet: ResultVariant[] = [
    { content: 'First draft about the roast.', label: 'Your draft', framework: 'Framework Alpha', tip: 'Tip alpha only', hashtags: '#alphaTag', platformFit: { score: 61, label: 'usable' }, voiceMatch: { ...match, score: 44 }, local: false },
    { content: 'Second draft, a story.', label: 'Personal Story / Emotional', framework: 'Framework Beta', tip: 'Tip beta only', hashtags: '#betaTag', platformFit: { score: 77, label: 'usable' }, voiceMatch: { ...match, score: 58 }, local: true },
    { content: 'Third draft, contrarian.', label: 'Contrarian / High-Conversion', framework: 'Framework Gamma', tip: 'Tip gamma only', hashtags: '#gammaTag', platformFit: { score: 93, label: 'strong' }, voiceMatch: { ...match, score: 86 } },
  ];
  const finish = () => act(() => { vi.advanceTimersByTime(10_000); });
  const pick = (n: number) => { act(() => { screen.getByRole('button', { name: `Show variant ${n}` }).click(); }); finish(); };

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function expectOnly(index: number) {
    const v = variantSet[index];
    const text = document.body.textContent || '';
    expect(text).toContain(v.content);
    expect(text).toContain(`Variant ${index + 1} of 3`);
    expect(screen.getByRole('region', { name: 'Platform Fit' })).toHaveTextContent(String(v.platformFit!.score));
    expect(screen.getByRole('region', { name: 'Voice Match' })).toHaveTextContent(String(v.voiceMatch!.score));
    variantSet.forEach((other, i) => {
      const shown = i === index;
      for (const value of [other.framework!, other.tip!, other.hashtags!, other.content]) {
        if (shown) expect(text).toContain(value); else expect(text).not.toContain(value);
      }
      if (!shown) {
        expect(screen.getByRole('region', { name: 'Platform Fit' })).not.toHaveTextContent(String(other.platformFit!.score));
        expect(screen.getByRole('region', { name: 'Voice Match' })).not.toHaveTextContent(String(other.voiceMatch!.score));
      }
    });
  }

  it('shows only the selected variant\'s framework, tip, hashtags, Platform Fit and Voice Match', () => {
    render(<PostResultView {...baseProps} result={variantSet[0].content} variants={variantSet} setId={1} />);
    finish();
    expectOnly(0);
    pick(2);
    expectOnly(1);
    pick(3);
    expectOnly(2);
  });

  it('the engine chip says Local only for a local variant and follows the switch', () => {
    render(<PostResultView {...baseProps} result={variantSet[0].content} variants={variantSet} setId={1} />);
    finish();
    expect(screen.getByTestId('engine-chip')).toHaveTextContent('Cloud');
    pick(2);
    expect(screen.getByTestId('engine-chip')).toHaveTextContent('Local');
    pick(3); // no `local` field at all
    expect(screen.getByTestId('engine-chip')).toHaveTextContent('Cloud');
  });

  const panelsOnScreen = () => {
    expect(screen.getByText('Words')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Voice Match' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Platform Fit' })).toBeInTheDocument();
  };

  it('switching variants shows the full text at once and keeps the stats and panels', () => {
    render(<PostResultView {...baseProps} result={variantSet[0].content} variants={variantSet} setId={1} />);
    finish();
    panelsOnScreen();
    for (const n of [2, 3, 1]) {
      act(() => { screen.getByRole('button', { name: `Show variant ${n}` }).click(); });
      // No partial text and no hidden panels, right after the switch or a tick later.
      expect(document.body.textContent).toContain(variantSet[n - 1].content);
      panelsOnScreen();
      act(() => { vi.advanceTimersByTime(12); });
      expect(document.body.textContent).toContain(variantSet[n - 1].content);
      panelsOnScreen();
    }
  });

  it('a new set with new first text types itself out', () => {
    const { rerender } = render(<PostResultView {...baseProps} result={variantSet[0].content} variants={variantSet} setId={1} />);
    finish();
    const fresh = { ...variantSet[1], content: 'A brand new regenerated draft.' };
    rerender(<PostResultView {...baseProps} result={fresh.content} variants={[fresh]} setId={2} />);
    act(() => { vi.advanceTimersByTime(12 * 5); });
    expect(document.body.textContent).not.toContain(fresh.content);
    expect(document.body.textContent).toContain('A bra');
    expect(screen.queryByText('Words')).not.toBeInTheDocument();
    finish();
    expect(document.body.textContent).toContain(fresh.content);
    panelsOnScreen();
  });

  it('a new set whose first text is the draft on screen does not retype it', () => {
    const { rerender } = render(<PostResultView {...baseProps} result={variantSet[0].content} variants={[variantSet[0]]} setId={1} />);
    finish();
    rerender(<PostResultView {...baseProps} result={variantSet[0].content} variants={variantSet} setId={2} />);
    expect(document.body.textContent).toContain(variantSet[0].content);
    panelsOnScreen();
    act(() => { vi.advanceTimersByTime(12); });
    expect(document.body.textContent).toContain(variantSet[0].content);
    panelsOnScreen();
  });

  it('a new set goes back to variant 1 even when its first text is unchanged', () => {
    const { rerender } = render(<PostResultView {...baseProps} result={variantSet[0].content} variants={variantSet} setId={1} />);
    finish();
    pick(3);
    expect(document.body.textContent).toContain('Variant 3 of 3');
    rerender(<PostResultView {...baseProps} result={variantSet[0].content} variants={[...variantSet]} setId={2} />);
    finish();
    expectOnly(0);
  });
});
