import { render, screen, within } from '@testing-library/react';
import VoiceProfilePreview, { PREVIEW_FOOTER, describeConfidence, traitText } from './VoiceProfilePreview';
import { compileVoice, describeProfile, splitPosts } from '../../lib/voiceEngine';

// Spec 018: the live voice profile preview. Every number comes from the engine the backend runs.
const PARAGRAPH_POSTS = [
  'Shipping the new invoices page took a week longer than planned.\n\nI kept it simple anyway: one table, one button, nothing hidden.',
  'Our support queue halved after shipping the search fix.\n\nNobody asked for it. Everyone noticed it.',
  'I wrote the release notes before writing the code this time.\n\nIt kept the scope honest and the shipping date real.',
];

describe('VoiceProfilePreview', () => {
  it('reads three 2-paragraph posts as 3 posts, medium confidence', async () => {
    render(<VoiceProfilePreview posts={splitPosts(PARAGRAPH_POSTS.join('\n---\n'))} />);
    expect(await screen.findByText('3 posts read')).toBeInTheDocument();
    expect(screen.getByText('Medium: 3–7 posts. Add 5 more for high.')).toBeInTheDocument();
    expect(screen.getByText(PREVIEW_FOOTER)).toBeInTheDocument();
  });

  it('says a 10-character post is too short to read yet, and shows no traits', () => {
    render(<VoiceProfilePreview posts={['0123456789']} />);
    expect(screen.getByText('0 posts read', { ignore: 'script, style, [aria-live]' })).toBeInTheDocument();
    expect(screen.getByText(/1 post is too short to read yet/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Measured traits' })).not.toBeInTheDocument();
  });

  it('lists a word two posts share as a signature word', () => {
    render(<VoiceProfilePreview posts={[
      'Shipping on Fridays used to scare the whole team.',
      'We stopped worrying about shipping once tests got fast.',
    ]} />);
    const list = screen.getByRole('list', { name: 'Signature words' });
    expect(within(list).getByText('shipping')).toBeInTheDocument();
    expect(screen.getByText(/words you use in more than one post/)).toBeInTheDocument();
  });

  it('explains signature words before any two posts share one', () => {
    render(<VoiceProfilePreview posts={['A single post that is long enough to be read.']} />);
    expect(screen.getByText('Appears when two posts share a word.')).toBeInTheDocument();
    expect(screen.getByText('Low: 1–2 posts. Add 2 more for medium.')).toBeInTheDocument();
  });

  it('shows trait values equal to the engine\'s rounded means for the same input', () => {
    render(<VoiceProfilePreview posts={PARAGRAPH_POSTS} />);
    const profile = compileVoice(PARAGRAPH_POSTS);
    const expected = describeProfile(profile).slice(0, 6);
    const rows = within(screen.getByRole('list', { name: 'Measured traits' })).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    expected.forEach((trait, i) => {
      expect(trait.value).toBe(Math.round(profile.features[trait.key].mean * 10) / 10);
      const shown = trait.key === 'readingEase' ? Math.min(100, Math.max(0, trait.value)) : trait.value;
      expect(rows[i]).toHaveTextContent(trait.key === 'readingEase' ? `Reading ease (higher is easier): ${shown}` : `: ${shown} ${trait.unit}`);
      // Each row is one text node, so a screen reader reads it as one item.
      expect(rows[i].childNodes).toHaveLength(1);
      expect(rows[i].firstChild!.nodeType).toBe(Node.TEXT_NODE);
    });
    expect(rows[0]).toHaveTextContent(/^Sentence length: [\d.]+ words per sentence$/);
  });

  it('labels reading ease with its direction and keeps the shown value within 0–100', () => {
    const trait = (value: number) => ({ key: 'readingEase' as const, label: 'reading ease', value, unit: 'Flesch score' });
    expect(traitText(trait(107.8))).toBe('Reading ease (higher is easier): 100');
    expect(traitText(trait(-12.4))).toBe('Reading ease (higher is easier): 0');
    expect(traitText(trait(78.2))).toBe('Reading ease (higher is easier): 78.2');
    expect(traitText({ key: 'emoji', label: 'emoji', value: 1.5, unit: 'per 100 words' })).toBe('Emoji: 1.5 per 100 words');
    // Very short, simple posts measure above 100; only the display is clamped, not the profile.
    const simple = ['I ran. It was fun. I sat down.', 'We ate. It was good. We left.'];
    render(<VoiceProfilePreview posts={simple} />);
    expect(compileVoice(simple).features.readingEase.mean).toBeGreaterThan(100);
    expect(screen.getByText('Reading ease (higher is easier): 100')).toBeInTheDocument();
  });

  it('shows the paragraph nudge only when asked', () => {
    const { rerender } = render(<VoiceProfilePreview posts={PARAGRAPH_POSTS} />);
    expect(screen.queryByTestId('paragraph-nudge')).not.toBeInTheDocument();
    rerender(<VoiceProfilePreview posts={PARAGRAPH_POSTS} paragraphsCountedAsPosts />);
    expect(screen.getByTestId('paragraph-nudge')).toHaveTextContent('Counting each paragraph as a post. Put --- on its own line between posts.');
  });

  it('recomputes after typing pauses, and announces only the count and confidence', async () => {
    const { rerender } = render(<VoiceProfilePreview posts={PARAGRAPH_POSTS.slice(0, 1)} />);
    const live = document.querySelector('[aria-live="polite"]')!;
    expect(live).toHaveTextContent(/^1 post read, low confidence$/);
    rerender(<VoiceProfilePreview posts={PARAGRAPH_POSTS} />);
    // Debounced: nothing changes on the keystroke itself.
    expect(screen.getByText('1 post read')).toBeInTheDocument();
    expect(await screen.findByText('3 posts read')).toBeInTheDocument();
    expect(live).toHaveTextContent(/^3 posts read, medium confidence$/);
  });

  it('describes each confidence level with its thresholds', () => {
    expect(describeConfidence('low', 1)).toBe('Low: 1–2 posts. Add 2 more for medium.');
    expect(describeConfidence('medium', 7)).toBe('Medium: 3–7 posts. Add 1 more for high.');
    expect(describeConfidence('high', 9)).toBe('High: 8 or more posts.');
  });
});
