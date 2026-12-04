/**
 * Field caps for the brand and campaign forms. These MUST match validBrand() and validCampaign()
 * in firestore.rules: a value past a cap is refused by the rules, and retrying cannot fix it.
 * src/lib/fieldLimits.test.ts parses firestore.rules and fails if the two drift apart.
 */

/** Maximum characters per brand field (validString in validBrand). */
export const BRAND_LIMITS = {
  brandName: 120,
  description: 2000,
  audience: 2000,
  industry: 120,
  vocabularyUse: 2000,
  vocabularyAvoid: 2000,
  ctaStyle: 500,
  sampleContent: 12000,
  complianceNotes: 3000,
} as const;

/** Maximum items per brand list field (validList in validBrand). */
export const BRAND_LIST_LIMITS = {
  preferredToneDimensions: 20,
} as const;

/** Maximum characters per campaign field (validString / validStringOrNull in validCampaign). */
export const CAMPAIGN_LIMITS = {
  name: 160,
  objective: 80,
  audience: 3000,
  offer: 3000,
  keyMessage: 3000,
  CTA: 500,
  notes: 3000,
  status: 40,
  startDate: 40,
  endDate: 40,
} as const;

/** Maximum items per campaign list field (validList in validCampaign). */
export const CAMPAIGN_LIST_LIMITS = {
  channels: 20,
  tags: 20,
} as const;

/** "1,234 / 12,000" */
export function formatCharCount(length: number, max: number): string {
  return `${length.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`;
}

/** Split a comma-separated form value into trimmed, non-empty items. */
export function splitCommaList(value: string | undefined | null): string[] {
  return (value || '').split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * The message to show when a comma-separated list has more items than the rules allow, or null.
 * The form refuses to save instead of dropping the extra items without saying so.
 */
export function describeListOverLimit(label: string, items: string[], max: number): string | null {
  if (items.length <= max) return null;
  return `${label} can hold up to ${max} items; you have ${items.length}. Remove ${items.length - max} and save again.`;
}
