import React from 'react';
import { PLATFORM_FIT_EXPLANATION, platformFitTone, type PlatformFitTone } from '../lib/platformFit';

// Same badge colours History and Repurpose used before; only the thresholds (80 / 60) changed.
const toneClasses: Record<PlatformFitTone, string> = {
  success: 'text-success bg-success/10',
  warm: 'text-warm bg-warm/10',
  danger: 'text-danger bg-danger/10',
};

const borderClasses: Record<PlatformFitTone, string> = {
  success: 'border border-success/20',
  warm: 'border border-warm/20',
  danger: 'border border-danger/20',
};

interface PlatformFitBadgeProps {
  score: number;
  /** Repurpose cards draw the badge with a border and rounder corners, as before. */
  bordered?: boolean;
  className?: string;
}

/** "Platform Fit 72", with the explanation for screen readers and as a tooltip. */
const PlatformFitBadge: React.FC<PlatformFitBadgeProps> = ({ score, bordered = false, className = '' }) => {
  const tone = platformFitTone(score);
  return (
    <span
      data-testid="platform-fit-badge"
      data-tone={tone}
      title={PLATFORM_FIT_EXPLANATION}
      className={`whitespace-nowrap text-xs font-mono font-medium px-2 py-0.5 ${toneClasses[tone]} ${bordered ? `rounded-lg ${borderClasses[tone]}` : 'rounded-md'} ${className}`}
    >
      <span aria-hidden="true">Platform Fit {score}</span>
      <span className="sr-only">Platform Fit {score} of 100. {PLATFORM_FIT_EXPLANATION}</span>
    </span>
  );
};

export default PlatformFitBadge;
