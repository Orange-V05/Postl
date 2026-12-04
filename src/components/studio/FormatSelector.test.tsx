import { render, screen, within } from '@testing-library/react';
import FormatSelector, { defaultFormatFor, formatsFor } from './FormatSelector';
import type { Platform } from './PlatformSelector';
import { targetPlatforms } from '../RepurposeStudio';
import { assertPlatformFormat } from '../../../backend/src/services/generation/contentDefinitions.js';

vi.mock('../../firebase', () => ({ db: {} }));

const PLATFORMS: Platform[] = ['twitter', 'instagram', 'linkedin', 'tiktok', 'email', 'blog', 'ad'];

describe('formats offered per platform are accepted by the backend', () => {
  it.each(PLATFORMS)('every format the picker offers for %s passes assertPlatformFormat', (platform) => {
    const offered = formatsFor(platform);
    expect(offered.length).toBeGreaterThan(0);
    for (const id of offered) {
      expect(assertPlatformFormat(platform, id).ok, `${platform}/${id}`).toBe(true);
    }
    expect(assertPlatformFormat(platform, defaultFormatFor(platform)).ok).toBe(true);
  });

  it('defaults follow the spec table', () => {
    expect(PLATFORMS.map(defaultFormatFor)).toEqual(['single', 'caption', 'single', 'script', 'email', 'blog', 'ad']);
  });

  it.each(targetPlatforms.map((t) => t.value))('Repurpose target %s is accepted (split on the first hyphen)', (value) => {
    const cut = value.indexOf('-');
    const platform = cut === -1 ? value : value.slice(0, cut);
    const format = cut === -1 ? '' : value.slice(cut + 1);
    expect(assertPlatformFormat(platform, format || 'single').ok).toBe(true);
  });
});

describe('FormatSelector', () => {
  const labels = () => within(screen.getByText('Content Type').parentElement!).getAllByRole('button').map((b) => b.textContent);

  it('shows exactly one option for email, Email Subject, selected', () => {
    render(<FormatSelector platform="email" contentType="email" setContentType={vi.fn()} />);
    expect(labels()).toEqual(['Email Subject']);
    expect(screen.getByRole('button', { name: 'Email Subject' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows Single Post, Thread and Ad Copy for twitter and no others', () => {
    render(<FormatSelector platform="twitter" contentType="single" setContentType={vi.fn()} />);
    expect(labels()).toEqual(['Single Post', 'Thread', 'Ad Copy']);
    expect(document.body.textContent).not.toContain('Elevator Pitch');
  });
});
