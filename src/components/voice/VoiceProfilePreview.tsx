import React, { useEffect, useMemo, useState } from 'react';
import {
  CONFIDENCE_THRESHOLDS, MIN_SAMPLE_CHARS, compileVoice, describeProfile,
  type VoiceConfidence, type VoiceProfile, type VoiceTrait,
} from '../../lib/voiceEngine';

/** How long typing must pause before the profile is recomputed. Runs in the browser; no network. */
export const PREVIEW_DEBOUNCE_MS = 150;
/** Trait rows shown, in describeProfile's order. */
const TRAIT_ROWS = 6;
const SIGNATURE_WORDS_SHOWN = 8;

export const PREVIEW_FOOTER = 'This is how POSTL measures your style. It does not judge quality and does not predict reach or engagement.';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The engine's confidence level in words, with what it means and how far the next level is. */
export function describeConfidence(level: VoiceConfidence, readCount: number): string {
  const { medium, high } = CONFIDENCE_THRESHOLDS;
  if (level === 'high') return `High: ${high} or more posts.`;
  if (level === 'medium') {
    const more = high - readCount;
    return `Medium: ${medium}–${high - 1} posts. Add ${more} more for high.`;
  }
  const more = medium - readCount;
  return `Low: 1–${medium - 1} ${plural(medium - 1, 'post', 'posts')}. Add ${more} more for medium.`;
}

/** The --- separator in monospace, so its three hyphens read as three, not as one long dash. */
export const SeparatorCode: React.FC = () => (
  <code className="font-mono tracking-wider px-1 rounded bg-[var(--input-bg)] border border-[var(--input-border)] text-[var(--text-color)]">---</code>
);

/** How a trait reads in the preview. Reading ease gets its direction, and its display stays within 0–100. */
export function traitText(trait: VoiceTrait): string {
  if (trait.key === 'readingEase') {
    const shown = Math.min(100, Math.max(0, trait.value));
    return `Reading ease (higher is easier): ${shown}`;
  }
  return `${capitalise(trait.label)}: ${trait.value} ${trait.unit}`;
}

interface Props {
  /** The posts as they will be saved, one string per post (short ones included; they are reported, not read). */
  posts: string[];
  /** True when there is no --- and blank lines are splitting the text, so each paragraph counts as a post. */
  paragraphsCountedAsPosts?: boolean;
}

/**
 * Shows the voice profile the engine builds from the posts, recomputed as the user types.
 * Only the user's own numbers and units: no adjectives, no comparison with other writers.
 */
const VoiceProfilePreview: React.FC<Props> = ({ posts, paragraphsCountedAsPosts = false }) => {
  const postsKey = JSON.stringify(posts);
  const [settled, setSettled] = useState<string[]>(posts);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(JSON.parse(postsKey) as string[]), PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [postsKey]);

  const { readable, tooShort, profile } = useMemo(() => {
    const trimmed = settled.map((p) => p.trim()).filter(Boolean);
    const read = trimmed.filter((p) => p.length >= MIN_SAMPLE_CHARS);
    let compiled: VoiceProfile | null = null;
    if (read.length > 0) {
      try { compiled = compileVoice(read); } catch { compiled = null; }
    }
    return { readable: read.length, tooShort: trimmed.length - read.length, profile: compiled };
  }, [settled]);

  const traits = profile ? describeProfile(profile).slice(0, TRAIT_ROWS) : [];
  const signatureWords = profile ? profile.signatureWords.slice(0, SIGNATURE_WORDS_SHOWN) : [];
  const readLine = `${readable} ${plural(readable, 'post', 'posts')} read`;
  const announcement = profile ? `${readLine}, ${profile.confidence} confidence` : readLine;

  return (
    <section
      aria-label="Voice profile preview"
      data-testid="voice-profile-preview"
      className="mt-3 p-4 rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)] min-w-0"
    >
      <p className="text-xs text-[var(--muted-color)] mb-0.5">Voice profile</p>
      <p className="sr-only" aria-live="polite">{announcement}</p>

      <p className="text-xs font-medium text-[var(--text-color)]">{readLine}</p>
      {tooShort > 0 && (
        <p className="mt-0.5 text-xs text-[var(--muted-color)]">
          {tooShort} {plural(tooShort, 'post is', 'posts are')} too short to read yet (under {MIN_SAMPLE_CHARS} characters).
        </p>
      )}
      {paragraphsCountedAsPosts && (
        <p data-testid="paragraph-nudge" className="mt-0.5 text-xs text-[var(--muted-color)]">
          Counting each paragraph as a post. Put <SeparatorCode /> on its own line between posts.
        </p>
      )}

      {profile ? (
        <>
          <div className="mt-3">
            <p className="text-xs text-[var(--muted-color)] mb-0.5">Confidence</p>
            <p className="text-xs text-[var(--text-color)]">{describeConfidence(profile.confidence, readable)}</p>
          </div>

          <div className="mt-3">
            <p className="text-xs text-[var(--muted-color)] mb-0.5">Signature words: words you use in more than one post</p>
            {signatureWords.length > 0 ? (
              <ul aria-label="Signature words" className="flex flex-wrap gap-1.5">
                {signatureWords.map((w) => (
                  <li key={w} className="px-2 py-0.5 rounded-lg border border-[var(--input-border)] text-xs text-[var(--text-color)] break-all">{w}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--muted-color)]">Appears when two posts share a word.</p>
            )}
          </div>

          <ul aria-label="Measured traits" className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {traits.map((t) => (
              // One text node per row, so a screen reader reads each trait as one item.
              <li key={t.key} data-trait={t.key} className="text-xs text-[var(--text-color)] leading-relaxed break-words tabular-nums">
                {traitText(t)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 text-xs text-[var(--muted-color)]">
          Paste a post of {MIN_SAMPLE_CHARS} or more characters to see how POSTL measures your style.
        </p>
      )}

      <p className="mt-3 text-xs text-[var(--muted-color)] leading-relaxed">{PREVIEW_FOOTER}</p>
    </section>
  );
};

export default VoiceProfilePreview;
