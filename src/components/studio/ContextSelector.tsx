import React, { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../../context/AuthContext';
import { db } from '../../firebase';
import { loadOwnedDocs } from '../../lib/ownedDocs';

export interface BrandOption {
  id: string;
  brandName?: string;
  description?: string;
  audience?: string;
  industry?: string;
  vocabularyUse?: string;
  vocabularyAvoid?: string;
  ctaStyle?: string;
  sampleContent?: string;
  complianceNotes?: string;
}

export interface CampaignOption {
  id: string;
  name?: string;
  objective?: string;
  audience?: string;
  offer?: string;
  keyMessage?: string;
  CTA?: string;
  status?: string;
}

export interface GenerationContext {
  brandProfileId: string | null;
  campaignId: string | null;
  objective: string;
  audience?: string;
  callToAction?: string;
  constraints?: string;
}

// Campaign objectives are stored with their own names; map them onto the objectives the API accepts.
const objectiveMap: Record<string, string> = {
  engagement: 'engagement',
  lead_generation: 'lead-generation',
  brand_awareness: 'awareness',
  conversions: 'conversion',
  retention: 'community',
  education: 'education',
  product_launch: 'announcement',
  event_promotion: 'announcement',
};

const clip =(value: string | undefined, max: number) => (value || '').trim().slice(0, max);

/** Turns the chosen brand voice and campaign into the optional fields the generation API accepts. */
export function buildGenerationContext(brand: BrandOption | null, campaign: CampaignOption | null): GenerationContext {
  const lines: string[] = [];
  if (brand) {
    lines.push(`Write in the voice of ${clip(brand.brandName, 80) || 'this brand'}.`);
    if (brand.description) lines.push(`Brand: ${clip(brand.description, 200)}`);
    if (brand.industry) lines.push(`Industry: ${clip(brand.industry, 60)}`);
    if (brand.vocabularyUse) lines.push(`Use words like: ${clip(brand.vocabularyUse, 120)}`);
    if (brand.vocabularyAvoid) lines.push(`Avoid: ${clip(brand.vocabularyAvoid, 120)}`);
    if (brand.sampleContent) lines.push(`Match the tone of this sample: ${clip(brand.sampleContent, 220)}`);
    if (brand.complianceNotes) lines.push(`Compliance: ${clip(brand.complianceNotes, 150)}`);
  }
  if (campaign) {
    lines.push(`Part of the campaign "${clip(campaign.name, 80)}".`);
    if (campaign.keyMessage) lines.push(`Key message: ${clip(campaign.keyMessage, 200)}`);
    if (campaign.offer) lines.push(`Offer: ${clip(campaign.offer, 120)}`);
  }
  const audience = clip(campaign?.audience || brand?.audience, 500);
  const callToAction = clip(campaign?.CTA || brand?.ctaStyle, 300);
  return {
    brandProfileId: brand?.id || null,
    campaignId: campaign?.id || null,
    objective: (campaign?.objective && objectiveMap[campaign.objective]) || 'engagement',
    ...(audience ? { audience } : {}),
    ...(callToAction ? { callToAction } : {}),
    ...(lines.length ? { constraints: lines.join('\n').slice(0, 1000) } : {}),
  };
}

interface ContextSelectorProps {
  brandId: string;
  campaignId: string;
  onChange: (next: { brand: BrandOption | null; campaign: CampaignOption | null; brandId: string; campaignId: string }) => void;
}

const selectClass = 'w-full rounded-lg border border-[var(--hairline-strong)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-color)] focus:border-accent/50 focus:outline-none';

const ContextSelector: React.FC<ContextSelectorProps> = ({ brandId, campaignId, onChange }) => {
  const auth = useContext(AuthContext);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);

  useEffect(() => {
    const uid = auth?.user?.uid;
    if (!uid || !db) return;
    let cancelled = false;
    Promise.all([
      loadOwnedDocs<BrandOption>(db, 'brands', uid).catch(() => []),
      loadOwnedDocs<CampaignOption>(db, 'campaigns', uid).catch(() => []),
    ]).then(([b, c]) => {
      if (cancelled) return;
      setBrands(b);
      setCampaigns(c.filter((item) => item.status !== 'archived' && item.status !== 'completed'));
    });
    return () => { cancelled = true; };
  }, [auth?.user?.uid]);

  if (brands.length === 0 && campaigns.length === 0) return null;

  const emit = (nextBrandId: string, nextCampaignId: string) => onChange({
    brandId: nextBrandId,
    campaignId: nextCampaignId,
    brand: brands.find((b) => b.id === nextBrandId) || null,
    campaign: campaigns.find((c) => c.id === nextCampaignId) || null,
  });

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {brands.length > 0 && (
        <label className="block">
          <span className="mb-2 ml-1 block text-xs text-[var(--muted-color)]">Brand voice</span>
          <select aria-label="Brand voice" className={selectClass} value={brandId} onChange={(e) => emit(e.target.value, campaignId)}>
            <option value="">None</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.brandName || 'Untitled brand'}</option>)}
          </select>
        </label>
      )}
      {campaigns.length > 0 && (
        <label className="block">
          <span className="mb-2 ml-1 block text-xs text-[var(--muted-color)]">Campaign</span>
          <select aria-label="Campaign" className={selectClass} value={campaignId} onChange={(e) => emit(brandId, e.target.value)}>
            <option value="">None</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name || 'Untitled campaign'}</option>)}
          </select>
        </label>
      )}
    </div>
  );
};

export default ContextSelector;
