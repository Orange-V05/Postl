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
  act(() => { vi.advanceTimersByTime(2000); });
  vi.useRealTimers();
}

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
