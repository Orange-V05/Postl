// Brands are shown to users as "Your Voice"; identifiers and the `brands` collection keep the old name.
import React, { useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '../../context/AuthContext';
import { db } from '../../firebase';
import { loadOwnedDocs } from '../../lib/ownedDocs';
import { flags } from '../../config/flags';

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

/**
 * Turns the chosen brand voice and campaign into the optional fields the generation API accepts.
 * Only the ids identify the brand and campaign; the server loads their voice and details itself.
 */
export function buildGenerationContext(brand: BrandOption | null, campaign: CampaignOption | null): GenerationContext {
  const audience = clip(campaign?.audience || brand?.audience, 500);
  const callToAction = clip(campaign?.CTA || brand?.ctaStyle, 300);
  return {
    brandProfileId: brand?.id || null,
    campaignId: campaign?.id || null,
    objective: (campaign?.objective && objectiveMap[campaign.objective]) || 'engagement',
    ...(audience ? { audience } : {}),
    ...(callToAction ? { callToAction } : {}),
  };
}

interface ContextSelectorProps {
  brandId: string;
  campaignId: string;
  onChange: (next: { brand: BrandOption | null; campaign: CampaignOption | null; brandId: string; campaignId: string }) => void;
  /** Changing it reloads the brand and campaign lists (e.g. when the studio is shown again). */
  reloadKey?: number;
  /** Opens Your Voice; the "Add your voice" line links to it when there are no voices (spec 015). */
  onAddVoice?: () => void;
}

export const ADD_VOICE_LINE = 'Add your voice from 3 of your posts to see how close each draft sounds to you.';

const selectClass = 'w-full rounded-lg border border-[var(--hairline-strong)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-color)] focus:border-accent/50 focus:outline-none';

const ContextSelector: React.FC<ContextSelectorProps> = ({ brandId, campaignId, onChange, reloadKey = 0, onAddVoice }) => {
  const auth = useContext(AuthContext);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  // True once the voices were read and there are none: a failed read is not "no voices".
  const [noVoices, setNoVoices] = useState(false);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  // The selection as it is when a reload finishes, without making the reload depend on it.
  const selection = useRef({ brandId, campaignId, onChange });
  selection.current = { brandId, campaignId, onChange };

  useEffect(() => {
    const uid = auth?.user?.uid;
    if (!uid || !db) return;
    let cancelled = false;
    // Spec 022: with the `campaigns` flag off there is no Campaign picker, so campaigns are not loaded
    // and a campaign that was selected is cleared below.
    const firestore = db;
    Promise.all([
      loadOwnedDocs<BrandOption>(firestore, 'brands', uid).catch(() => null),
      flags.campaigns ? loadOwnedDocs<CampaignOption>(firestore, 'campaigns', uid).catch(() => []) : Promise.resolve([] as CampaignOption[]),
    ]).then(([loaded, c]) => {
      if (cancelled) return;
      const b = loaded || [];
      const active = c.filter((item) => item.status !== 'archived' && item.status !== 'completed');
      setNoVoices(loaded !== null && loaded.length === 0);
      setBrands(b);
      setCampaigns(active);
      // Audience and CTA are read from these objects, so a selected brand or campaign takes its
      // reloaded version, and one that was deleted (or is no longer offered) is cleared.
      const { brandId: currentBrandId, campaignId: currentCampaignId, onChange: emitChange } = selection.current;
      if (!currentBrandId && !currentCampaignId) return;
      const brand = b.find((item) => item.id === currentBrandId) || null;
      const campaign = active.find((item) => item.id === currentCampaignId) || null;
      emitChange({ brandId: brand ? currentBrandId : '', campaignId: campaign ? currentCampaignId : '', brand, campaign });
    });
    return () => { cancelled = true; };
  }, [auth?.user?.uid, reloadKey]);

  // Spec 015: with no voices the picker is hidden, so one line says what Voice Match needs.
  const addVoiceLine = noVoices ? (
    <p data-testid="add-voice-line" className="ml-1 text-xs leading-relaxed text-[var(--muted-color)]">
      {onAddVoice ? (
        <button type="button" onClick={onAddVoice} className="text-left font-medium text-accent hover:underline">
          {ADD_VOICE_LINE}
        </button>
      ) : ADD_VOICE_LINE}
    </p>
  ) : null;

  if (brands.length === 0 && campaigns.length === 0) return addVoiceLine;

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
          <span className="mb-2 ml-1 block text-xs text-[var(--muted-color)]">Voice</span>
          <select aria-label="Voice" className={selectClass} value={brandId} onChange={(e) => emit(e.target.value, campaignId)}>
            <option value="">None (no Voice Match)</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.brandName || 'Untitled voice'}</option>)}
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
      {addVoiceLine && <div className="sm:col-span-2">{addVoiceLine}</div>}
    </div>
  );
};

export default ContextSelector;
