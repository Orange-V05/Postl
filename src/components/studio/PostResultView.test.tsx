import { render, screen, act } from '@testing-library/react';
import PostResultView from './PostResultView';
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
  measures: "How closely this draft's style matches the brand's writing samples. It does not predict reach or engagement.",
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
  // 12 ms per character; 10 s covers every draft used here.
  act(() => { vi.advanceTimersByTime(10_000); });
  vi.useRealTimers();
}

const draft349 = `${'Fresh roast, honest price. '.repeat(12)}${'x'.repeat(25)}`;

describe('PostResultView Platform Fit and stats', () => {
  it('shows Platform Fit with its label, what it checks and what it is not', () => {
    renderFinished({ strategyBrief: { platformFit: { score: 72, label: 'usable' } } });
    const panel = screen.getByRole('region', { name: 'Platform Fit' });
    expect(panel).toHaveTextContent('72');
    expect(panel).toHaveTextContent('Usable');
    expect(panel).toHaveTextContent('Checks length, opening line, readability, call to action, tone and fit with your goal.');
    expect(panel).toHaveTextContent(/not a prediction of reach or engagement/i);
  });

  it('uses the backend thresholds for its label', () => {
    renderFinished({ strategyBrief: { platformFit: { score: 85, label: 'strong' } } });
    expect(screen.getByRole('region', { name: 'Platform Fit' })).toHaveTextContent('Strong fit');
  });

  it('shows a score of 0 instead of hiding it', () => {
    renderFinished({ strategyBrief: { platformFit: { score: 0, label: 'needs-work' } } });
    const panel = screen.getByRole('region', { name: 'Platform Fit' });
    expect(panel).toHaveTextContent('0');
    expect(panel).toHaveTextContent('Needs work');
  });

  it.each([
    ['unbranded', {}],
    ['branded', { voiceMatches: [match] }],
  ])('makes no engagement, momentum or "excellent" claims (%s)', (_name, extra) => {
    renderFinished({ result: draft349, strategyBrief: { platformFit: { score: 90, label: 'strong' } }, ...extra });
    // Make sure the finished view (with its score panels) is what we are checking.
    expect(screen.getByRole('region', { name: 'Platform Fit' })).toBeInTheDocument();
    const text = document.body.textContent || '';
    // Disclaimers that deny an engagement prediction are allowed (Platform Fit and Voice Match each have one).
    const withoutDisclaimers = text.replace(/(not a prediction of|does not predict) reach or engagement/gi, '');
    expect(withoutDisclaimers).not.toMatch(/engagement/i);
    expect(text).not.toMatch(/momentum/i);
    expect(text).not.toMatch(/excellent/i);
  });

  it('shows Words, Sentences, Hashtags and Read stat tiles', () => {
    renderFinished({ result: draft349 });
    for (const label of ['Words', 'Sentences', 'Hashtags', 'Read']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('shows one character count, against the platform limit', () => {
    expect(draft349).toHaveLength(349);
    renderFinished({ result: draft349, platform: 'linkedin', strategyBrief: { platformFit: { score: 90, label: 'strong' } } });
    expect(screen.getAllByText(/\b349 \/ \d+/)).toHaveLength(1);
    expect(screen.getByText('349 / 3000')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('/ 25');
  });
});

describe('PostResultView Voice Match', () => {
  it('shows the score, label, notes and what it measures for a branded draft', () => {
    renderFinished({ voiceMatches: [match] });
    const panel = screen.getByRole('region', { name: 'Voice Match' });
    expect(panel).toHaveTextContent('84');
    expect(panel).toHaveTextContent('Sounds like your brand');
    expect(panel).toHaveTextContent('Sentences run longer than yours');
    expect(panel).toHaveTextContent('does not predict reach or engagement');
    expect(panel).toHaveTextContent('Profile confidence: medium');
  });

  it('shows nothing extra for a draft generated without a brand', () => {
    renderFinished();
    expect(screen.queryByRole('region', { name: 'Voice Match' })).not.toBeInTheDocument();
    renderFinished({ voiceMatches: [null] });
    expect(screen.queryByRole('region', { name: 'Voice Match' })).not.toBeInTheDocument();
  });
});
