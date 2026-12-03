import React from 'react';
import type { VoiceMatch } from '../../api/client';

const labels: Record<VoiceMatch['label'], string> = {
  'sounds-like-you': 'Sounds like your brand',
  close: 'Close to your voice',
  'off-voice': 'Off voice',
};

const colorFor = (score: number) => (score >= 80 ? 'var(--success)' : score >= 60 ? 'var(--accent-warm)' : 'var(--danger)');

/** Shows how closely a draft matches the selected brand's writing samples, and what to change. */
const VoiceMatchPanel: React.FC<{ match: VoiceMatch }> = ({ match }) => {
  const color = colorFor(match.score);
  return (
    <section aria-label="Voice Match" className="mb-6 p-4 rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)]">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <p className="text-xs text-[var(--muted-color)] mb-0.5">Voice Match</p>
          <p className="text-xs font-medium" style={{ color }}>{labels[match.label] || match.label}</p>
        </div>
        <p className="font-mono text-lg font-medium tabular-nums" style={{ color }}>
          {match.score}<span className="text-xs text-[var(--muted-color)]"> / 100</span>
        </p>
      </div>
      {match.notes.length > 0 && (
        <ul className="mt-3 space-y-1">
          {match.notes.map((note) => (
            <li key={note} className="text-xs text-[var(--text-color)] leading-relaxed">{note}</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-[var(--muted-color)] leading-relaxed">
        {match.measures} Profile confidence: {match.confidence}.
      </p>
    </section>
  );
};

export default VoiceMatchPanel;
