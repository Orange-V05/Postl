import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BRAND_LIMITS, BRAND_LIST_LIMITS, CAMPAIGN_LIMITS, CAMPAIGN_LIST_LIMITS,
  formatCharCount, splitCommaList, describeListOverLimit,
} from './fieldLimits';

const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

/** The caps inside one rules function, e.g. validBrand(): { strings: { brandName: 120, ... }, lists: { ... } }. */
function capsIn(fnName: string) {
  const body = rules.match(new RegExp(`function ${fnName}\\(\\)\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
  if (!body) throw new Error(`firestore.rules has no function ${fnName}()`);
  const strings: Record<string, number> = {};
  const lists: Record<string, number> = {};
  for (const [, kind, field, max] of body[1].matchAll(/(validStringOrNull|validString|validList)\('(\w+)',\s*(\d+)\)/g)) {
    (kind === 'validList' ? lists : strings)[field] = Number(max);
  }
  return { strings, lists };
}

describe('field limits match firestore.rules', () => {
  it('brand caps equal validBrand()', () => {
    const { strings, lists } = capsIn('validBrand');
    expect(Object.keys(strings).length).toBeGreaterThan(0);
    expect(strings).toEqual(BRAND_LIMITS);
    expect(lists).toEqual(BRAND_LIST_LIMITS);
  });

  it('campaign caps equal validCampaign()', () => {
    const { strings, lists } = capsIn('validCampaign');
    expect(Object.keys(strings).length).toBeGreaterThan(0);
    expect(strings).toEqual(CAMPAIGN_LIMITS);
    expect(lists).toEqual(CAMPAIGN_LIST_LIMITS);
  });
});

describe('formatCharCount', () => {
  it('groups thousands', () => {
    expect(formatCharCount(1234, 12000)).toBe('1,234 / 12,000');
    expect(formatCharCount(0, 12000)).toBe('0 / 12,000');
  });
});

describe('campaign list limits', () => {
  it('splits a comma list into trimmed, non-empty items', () => {
    expect(splitCommaList(' LinkedIn, ,Instagram ,')).toEqual(['LinkedIn', 'Instagram']);
    expect(splitCommaList(undefined)).toEqual([]);
  });

  it('allows up to the cap and explains anything over it', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(describeListOverLimit('Tags', twenty, CAMPAIGN_LIST_LIMITS.tags)).toBeNull();
    expect(describeListOverLimit('Tags', [...twenty, 'a', 'b'], CAMPAIGN_LIST_LIMITS.tags))
      .toBe('Tags can hold up to 20 items; you have 22. Remove 2 and save again.');
  });
});
