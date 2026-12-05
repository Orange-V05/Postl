import React, { useState, useContext, useEffect, useRef } from 'react';
import { FaMagic, FaBolt } from 'react-icons/fa';
import { motion, AnimatePresence } from 'framer-motion';
import { AuthContext } from '../context/AuthContext';
import { db } from '../firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { useStore } from '../store/useStore';
import { generatePost, explainApiError, isQuotaExceeded, sendFeedback, GenerationVariant, ApiErrorAction } from '../api/client';

// Sub-components
import ModelSelector from './studio/ModelSelector';
import PlatformSelector, { Platform } from './studio/PlatformSelector';
import FormatSelector, { ContentType, formatForPlatform } from './studio/FormatSelector';
import ToneSelector, { Tone } from './studio/ToneSelector';
import TopicSelector, { Topic } from './studio/TopicSelector';
import PromptInputArea from './studio/PromptInputArea';
import PostResultView, { PlatformFit, ResultVariant } from './studio/PostResultView';
import ContextSelector, { BrandOption, CampaignOption, buildGenerationContext } from './studio/ContextSelector';
import { flags } from '../config/flags';

/* ─── Smart Prompt Suggestions ────────────────────────────────────────────── */
const platformSuggestions: Record<string, string[]> = {
  twitter: [
    "Hot take on AI replacing creative jobs",
    "3 lessons from building a product no one wanted",
    "Unpopular opinion about remote work culture",
    "The biggest lie about 'hustle culture'",
  ],
  instagram: [
    "Behind the scenes of my creative process",
    "5 apps every content creator needs in 2026",
    "Morning routine that changed my productivity",
    "The real cost of chasing perfection",
  ],
  linkedin: [
    "Why I turned down a 6-figure offer",
    "The leadership skill nobody talks about",
    "How to network without being cringe",
    "What I learned from my biggest career failure",
  ],
  tiktok: [
    "POV: You discover this life hack",
    "Things I wish I knew at 20",
    "Day in the life of a solo founder",
    "3 red flags in job interviews",
  ],
  email: [
    "Product launch announcement",
    "Re-engagement campaign for inactive users",
    "Weekly newsletter about industry trends",
    "Limited-time offer promotion",
  ],
  blog: [
    "Complete guide to content marketing in 2026",
    "How to build a personal brand from zero",
    "The future of AI in creative industries",
    "10 mistakes that kill startup growth",
  ],
  ad: [
    "SaaS product free trial promotion",
    "Fitness coaching program enrollment",
    "Online course launch campaign",
    "E-commerce flash sale announcement",
  ],
};

const platformIntelligence: Record<string, { limit: string; primaryGoal: string; winningPattern: string; visualCue: string }> = {
  twitter: { limit: '280 chars', primaryGoal: 'Spark replies and shares fast', winningPattern: 'Hook → sharp insight → punchy CTA', visualCue: 'Bold quote card or creator portrait' },
  instagram: { limit: '2,200 chars', primaryGoal: 'Stop the scroll and save-worthy value', winningPattern: 'Relatable opener → mini story → hashtags', visualCue: 'High contrast lifestyle / carousel cover' },
  linkedin: { limit: '3,000 chars', primaryGoal: 'Build authority and trust', winningPattern: 'Personal tension → lesson → practical takeaway', visualCue: 'Clean editorial business visual' },
  tiktok: { limit: '60 sec script', primaryGoal: 'Win the first 3 seconds', winningPattern: 'POV hook → pattern interrupt → payoff', visualCue: 'Dynamic vertical video scene' },
  email: { limit: 'Inbox-ready', primaryGoal: 'Drive opens and clicks', winningPattern: 'Subject → problem → benefit → CTA', visualCue: 'Minimal product/newsletter hero' },
  blog: { limit: 'SEO structure', primaryGoal: 'Rank and educate deeply', winningPattern: 'Thesis → outline → examples → next steps', visualCue: 'Editorial feature image' },
  ad: { limit: 'Conversion copy', primaryGoal: 'Turn attention into action', winningPattern: 'Pain → promise → proof → urgency', visualCue: 'Performance ad creative' },
};

const BRIEF_DETAIL_EXPLANATION = 'Counts the words, punctuation and length of your brief. It is not a prediction of how the post will do.';

// A client-side count of how much detail the brief has (not the server's briefAnalysis). Bands per spec 017.
const getPromptReadiness = (prompt: string) => {
  const words = prompt.trim().split(/\s+/).filter(Boolean).length;
  const score = Math.min(100, Math.round((words / 18) * 70 + (/[?!.]/.test(prompt) ? 10 : 0) + (prompt.length > 80 ? 20 : 0)));
  const label = score >= 70 ? 'Detailed' : score >= 40 ? 'Some detail' : 'Add detail';
  return { words, score, label };
};

const fallbackPrefs = {
  selectedModel: 'free-cloud',
  creativity: 0.7,
  tone: 'professional' as const,
  fontSize: 28,
  darkMode: true,
};

// The backend's Platform Fit Score for a variant, for the result view.
const toPlatformFit = (variant?: GenerationVariant): PlatformFit | null => {
  const analysis = variant?.analysis;
  if (!analysis) return null;
  // Over a platform's real limit the length factor is 0 and the server says why; the panel shows that reason.
  const length = analysis.factors?.find(f => f.key === 'length');
  const overLimit = analysis.charLimit?.kind === 'platform' && length?.score === 0 && length.explanation;
  return { score: analysis.score, label: analysis.label, ...(overLimit ? { lengthNote: length!.explanation } : {}) };
};

// Everything the result view shows about one variant, so switching variants switches all of it.
const toResultVariant = (variant: GenerationVariant): ResultVariant => ({
  content: variant.content,
  label: variant.label,
  strategyId: variant.strategyId,
  framework: variant.strategy?.framework,
  tip: variant.rationale,
  hashtags: variant.hashtags ? Object.entries(variant.hashtags).flatMap(([, tags]) => (tags || []).map((tag) => `#${tag}`)).join(' ') : null,
  platformFit: toPlatformFit(variant),
  charLimit: variant.analysis?.charLimit ?? null,
  voiceMatch: variant.voiceMatch ?? null,
  local: variant.provider?.local === true,
});

// The server's variant strategies, in its order.
const STRATEGY_IDS = ['authority', 'story', 'conversion'];

const failureReason = (code: string) => (
  code === 'ai_busy' ? 'the free AI tier was busy'
    : code === 'ai_timeout' ? 'the AI took too long'
      : "the AI didn't answer"
);

// "2 of 3 drafts. One didn't finish: …" when fewer drafts came back than were asked for.
const describeMissingVariants = (received: number, asked: number, failed: Array<{ code: string }>) => {
  const missing = asked - received;
  if (missing <= 0) return null;
  const reasons = [...new Set((failed.length ? failed : [{ code: '' }]).map((f) => failureReason(f.code)))].join(' and ');
  return `${received} of ${asked} drafts. ${missing === 1 ? 'One' : missing === 2 ? 'Two' : missing} didn't finish: ${reasons}. For a new set, press Generate again in a minute.`;
};

// The studio's error notice (spec 015): the quota text stands alone; everything else says what failed first.
const noticeFor = (error: unknown, failed: string) => {
  const { message, action } = explainApiError(error);
  return { message: isQuotaExceeded(error) ? message : `${failed}: ${message}`, action };
};

interface GeneratePostProps {
  /** False while another Dashboard tab is open; the studio stays mounted so nothing on it is lost. */
  active?: boolean;
  /** Switches the Dashboard tab (spec 015): "Add your voice" and "Choose a voice" go to Your Voice. */
  onOpenTab?: (tabId: string) => void;
}

const GeneratePost: React.FC<GeneratePostProps> = ({ active = true, onOpenTab }) => {
  const auth = useContext(AuthContext);
  const rootRef = useRef<HTMLDivElement>(null);
  // What "Try again" on an error notice repeats: the last Generate (with its options) or "Generate 3 variants".
  const lastAttempt = useRef<{ kind: 'generate'; fresh: boolean } | { kind: 'more' }>({ kind: 'generate', fresh: false });
  // Bumped each time the studio is shown again, so the brand and campaign lists reload
  // (a brand created, edited or deleted in the Brand tab is reflected without a page reload).
  const [contextReloadKey, setContextReloadKey] = useState(0);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) setContextReloadKey((key) => key + 1);
    wasActive.current = active;
  }, [active]);
  const store = useStore();
  const prefs = store?.prefs || fallbackPrefs;
  const setPrefs = store?.setPrefs || (() => undefined);
  const addRecentPrompt = store?.addRecentPrompt || (() => undefined);
  const recentPrompts = store?.recentPrompts || [];
  const incrementUsage = store?.incrementUsage || (() => undefined);
  const [context, setContext] = useState<{ brandId: string; campaignId: string; brand: BrandOption | null; campaign: CampaignOption | null }>({ brandId: '', campaignId: '', brand: null, campaign: null });
  // Spec 022: with the `campaigns` flag off a campaign never shapes a draft (the picker is hidden),
  // so requests and saved posts carry campaignId null and the objective falls back to engagement.
  const generationContext = buildGenerationContext(context.brand, flags.campaigns ? context.campaign : null);

  const [prompt, setPrompt] = useState<string>(() => {
    try { return localStorage.getItem('postl:draft') || ''; } catch { return ''; }
  });

  // Keep the draft prompt across reloads
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        if (prompt) localStorage.setItem('postl:draft', prompt);
        else localStorage.removeItem('postl:draft');
      } catch { /* storage unavailable */ }
    }, 300);
    return () => clearTimeout(id);
  }, [prompt]);
  const [platform, setPlatform] = useState<Platform>('twitter');
  const [topic, setTopic] = useState<'general' | 'motivational' | 'tech' | 'travel' | 'funny' | 'educational' | 'startup'>('general');
  const [contentType, setContentType] = useState<ContentType>('single');
  const [result, setResult] = useState('');
  // The platform and format the result on screen was generated for. The controls can change
  // afterwards; the result view must keep describing the draft, not the current controls.
  const [resultFor, setResultFor] = useState<{ platform: Platform; contentType: ContentType; prompt: string; topic: typeof topic }>({ platform: 'twitter', contentType: 'single', prompt: '', topic: 'general' });
  const [variants, setVariants] = useState<ResultVariant[]>([]);
  // Changes with every new set of variants so the result view goes back to variant 1.
  const [variantSetId, setVariantSetId] = useState(0);
  const [strategyBrief, setStrategyBrief] = useState<{ bestTime?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState<'submitted' | null>(null);
  const [imagePrompt, setImagePrompt] = useState('');
  const [seed, setSeed] = useState(Math.floor(Math.random() * 1000));
  const [elapsedMs, setElapsedMs] = useState(0);
  const [variantNotice, setVariantNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<{ message: string; action: ApiErrorAction } | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [genTimer, setGenTimer] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Generation timer
  useEffect(() => {
    if (loading) {
      setGenTimer(0);
      timerRef.current = setInterval(() => {
        setGenTimer(prev => prev + 100);
      }, 100);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [loading]);

  // `fresh` (Regenerate only) asks the server for a new draft instead of its cached one.
  const handleGenerate = async ({ fresh = false }: { fresh?: boolean } = {}) => {
    if (!prompt.trim() || !auth?.user) return;
    lastAttempt.current = { kind: 'generate', fresh };
    if (!db) {
      // A notice, not a draft: nothing to copy, export or rate.
      setErrorNotice({ message: "Couldn't generate: Firebase is not configured for this site, so drafts can't be generated or saved.", action: { type: 'none' } });
      return;
    }
    const firestore = db;

    setLoading(true);
    setResult('');
    setResultFor({ platform, contentType, prompt, topic });
    setVariants([]);
    setStrategyBrief(null);
    setFeedbackStatus(null);
    setMeta(null);
    setElapsedMs(0);
    setVariantNotice(null);
    setErrorNotice(null);
    setSeed(Math.floor(Math.random() * 1000000));
    // Wall-clock wait as the user experiences it, including any queueing on the server.
    const startedAt = performance.now();

    try {
      const token = await auth.getToken();
      const data = await generatePost(token, {
        prompt,
        topic,
        platform,
        contentType,
        tone: prefs.tone,
        creativity: prefs.creativity,
        variants: 1,
        modelId: prefs.selectedModel,
        ...generationContext,
        ...(fresh ? { fresh: true } : {}),
      }, 60000);
      setElapsedMs(performance.now() - startedAt);

      const received = data.variants || [];
      const primaryVariant = received[0];
      const primaryResult = primaryVariant?.content || 'No content returned from AI Engine.';
      const imgP = prompt;

      setImagePrompt(imgP);
      setResult(primaryResult);
      setVariants(received.map(toResultVariant));
      setVariantSetId((id) => id + 1);
      setStrategyBrief({ bestTime: `${data.benchmarkTiming.recommendation} (${data.benchmarkTiming.source})` });

      setMeta(primaryVariant?.provider ? {
        model: primaryVariant.provider.model,
        engine: primaryVariant.provider.name,
      } : null);

      // Save to recent prompts and count it for Analytics
      addRecentPrompt(prompt);
      if (primaryVariant) incrementUsage(platform, prefs.tone);

      // Save to Firestore
      const postData = {
        userId: auth.user.uid,
        content: primaryResult,
        imagePrompt: imgP,
        platform,
        topic,
        contentType,
        tone: prefs.tone,
        model: prefs.selectedModel,
        platformFitScore: primaryVariant?.analysis?.score ?? null,
        brandId: generationContext.brandProfileId,
        campaignId: generationContext.campaignId,
        timestamp: serverTimestamp()
      };

      addDoc(collection(firestore, 'posts'), postData).catch(err => console.error("Firestore save failed:", err));

    } catch (error: any) {
      if (import.meta.env.DEV) console.error("[AI Generation Error]", error);
      // The error is a notice in the empty result area, never shown as if it were a draft.
      setErrorNotice(noticeFor(error, "Couldn't generate"));
    } finally {
      setLoading(false);
    }
  };

  // Keeps the draft on screen as variant 1 and asks only for the two strategies it did not use.
  const handleGenerateMore = async () => {
    if (!resultFor.prompt.trim() || !auth?.user || variants.length !== 1) return;
    lastAttempt.current = { kind: 'more' };
    const yourDraft: ResultVariant = { ...variants[0], label: 'Your draft' };
    const usedStrategy = yourDraft.strategyId || 'authority';
    const strategies = STRATEGY_IDS.filter((id) => id !== usedStrategy);
    const asked = 1 + strategies.length;

    setLoading(true);
    setVariantNotice(null);
    setErrorNotice(null);
    const startedAt = performance.now();

    try {
      const token = await auth.getToken();
      // Default client timeout: the server may queue these calls on the free tier for well over 90 s.
      // More variants of the draft on screen, so they use the draft's brief, platform and format.
      const data = await generatePost(token, {
        prompt: resultFor.prompt,
        topic: resultFor.topic,
        platform: resultFor.platform,
        contentType: resultFor.contentType,
        tone: prefs.tone,
        creativity: prefs.creativity,
        variants: strategies.length,
        strategies,
        modelId: prefs.selectedModel,
        ...generationContext,
      });
      setElapsedMs(performance.now() - startedAt);

      const received = data.variants || [];
      const nextSet = [yourDraft, ...received.map(toResultVariant)];
      setVariants(nextSet);
      setVariantSetId((id) => id + 1);
      setStrategyBrief({ bestTime: `${data.benchmarkTiming.recommendation} (${data.benchmarkTiming.source})` });
      setVariantNotice(describeMissingVariants(nextSet.length, asked, data.failedVariants || []));
    } catch (error: any) {
      if (import.meta.env.DEV) console.error("[Variants Error]:", error);
      // The draft the user already has stays; the error is a notice below it.
      setErrorNotice(noticeFor(error, "Couldn't add variants"));
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text?: string) => {
    const value = text || result;
    if (!value) return;
    navigator.clipboard.writeText(value).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleFeedback = async (type: 'helpful' | 'unhelpful') => {
    if (!auth?.user || !result) return;
    // Feedback is about the draft on screen, so it carries the draft's brief, platform and format.
    const message = `[${resultFor.platform}/${resultFor.contentType}] ${resultFor.prompt}`.slice(0, 2000);
    try {
      const token = await auth.getToken();
      await sendFeedback(token, { type: type === 'helpful' ? 'like' : 'dislike', message, rating: type === 'helpful' ? 5 : 1 });
      setFeedbackStatus('submitted');
    } catch (err) {
      if (import.meta.env.DEV) console.warn('Backend feedback failed, falling back to Firestore:', err);
      if (!db) return;
      try {
        await addDoc(collection(db, 'feedback'), {
          userId: auth.user.uid,
          prompt: resultFor.prompt,
          result,
          feedback: type,
          engine: meta?.engine || 'cloud',
          platform: resultFor.platform,
          contentType: resultFor.contentType,
          timestamp: serverTimestamp()
        });
        setFeedbackStatus('submitted');
      } catch (fallbackErr) {
        console.error('Feedback failed:', fallbackErr);
      }
    }
  };

  // "Try again" on the error notice repeats what failed.
  const retryLastAttempt = () => {
    if (loading) return;
    const last = lastAttempt.current;
    if (last.kind === 'more') handleGenerateMore();
    else handleGenerate({ fresh: last.fresh });
  };

  // "Choose a voice": focus the Voice picker, or open Your Voice when there is no picker (no voices left).
  const chooseVoice = () => {
    const picker = rootRef.current?.querySelector<HTMLSelectElement>('select[aria-label="Voice"]');
    if (picker) picker.focus();
    else onOpenTab?.('brand');
  };

  // Switching platform keeps the format when the new platform supports it, otherwise picks its default.
  const handlePlatformChange = (next: Platform) => {
    setPlatform(next);
    setContentType((current) => formatForPlatform(next, current));
  };

  const suggestions = platformSuggestions[platform] || platformSuggestions.twitter;
  const intelligence = platformIntelligence[platform];
  const readiness = getPromptReadiness(prompt);

  return (
    <div ref={rootRef} className="flex flex-col lg:flex-row gap-8">
      {/* Input Side */}
      <div className="w-full lg:w-5/12 space-y-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel p-5 sm:p-7 rounded-2xl"
        >
          <ModelSelector
            selectedModel={prefs.selectedModel}
            setSelectedModel={(m) => setPrefs({ selectedModel: m })}
          />

          <div className="flex flex-col gap-6 mb-6">
            <PlatformSelector platform={platform} setPlatform={handlePlatformChange} />
            <TopicSelector topic={topic} setTopic={setTopic} />
            <FormatSelector platform={platform} contentType={contentType} setContentType={setContentType} />
            <ToneSelector tone={prefs.tone} setTone={(t) => setPrefs({ tone: t })} />
            <ContextSelector
              brandId={context.brandId}
              campaignId={context.campaignId}
              onChange={setContext}
              reloadKey={contextReloadKey}
              onAddVoice={onOpenTab ? () => onOpenTab('brand') : undefined}
            />
          </div>

          <PromptInputArea
            prompt={prompt}
            setPrompt={setPrompt}
            creativity={prefs.creativity}
            setCreativity={(c) => setPrefs({ creativity: c })}
            fontSize={prefs.fontSize}
            setFontSize={(s) => setPrefs({ fontSize: s })}
            onSubmit={() => { if (!loading) handleGenerate(); }}
          />

          {/* Launch Brief */}
          <motion.div
            layout
            className="mb-6 overflow-hidden rounded-2xl border border-[var(--input-border)] bg-input-bg/70 p-4"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div data-testid="brief-detail">
                <p className="text-xs font-medium text-accent">Brief detail</p>
                <h4 className="mt-1 font-display text-sm font-medium text-[var(--text-color)]">
                  {readiness.label}
                </h4>
                <p className="mt-1 text-xs text-[var(--muted-color)]">{BRIEF_DETAIL_EXPLANATION}</p>
              </div>
              <div className="relative h-12 w-12 shrink-0 rounded-full p-0.5">
                <svg viewBox="0 0 42 42" className="h-full w-full -rotate-90">
                  <circle cx="21" cy="21" r="17" fill="none" stroke="var(--hairline-strong)" strokeWidth="4" />
                  <motion.circle
                    cx="21" cy="21" r="17" fill="none" stroke="var(--accent-primary)" strokeWidth="4" strokeLinecap="round"
                    strokeDasharray="106.8" animate={{ strokeDashoffset: 106.8 - (readiness.score / 100) * 106.8 }}
                  />
                </svg>
                <span className="absolute inset-0 grid place-items-center text-xs font-medium text-[var(--text-color)]">{readiness.score}</span>
              </div>
            </div>

            <div data-testid="launch-brief-tiles" className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2 text-xs">
              {[
                ['Platform rule', intelligence.limit],
                ['Goal', intelligence.primaryGoal],
                ['Pattern', intelligence.winningPattern],
                ['Visual cue', intelligence.visualCue],
              ].map(([label, value], bi) => (
                <div key={label} className={`soft-${(bi % 3) + 1} rounded-xl p-3`}>
                  <p className="mb-1 font-medium opacity-80">{label}</p>
                  <p className="font-medium leading-snug">{value}</p>
                </div>
              ))}
            </div>

            {recentPrompts.length > 0 && !prompt && (
              <button
                type="button"
                onClick={() => setPrompt(recentPrompts[0])}
                className="mt-3 w-full rounded-xl border border-accent/20 bg-accent/10 px-3 py-2 text-xs font-medium text-accent transition hover:bg-accent/15"
              >
                Reuse last winning prompt
              </button>
            )}
          </motion.div>

          {/* Smart Suggestions */}
          {!prompt && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="mb-6"
            >
              <p className="text-xs font-medium text-[var(--muted-color)] mb-3 ml-1">
                Try a prompt
              </p>
              <div className="flex flex-wrap gap-2">
                {suggestions.slice(0, 3).map((s, i) => (
                  <motion.button
                    key={i}
                    onClick={() => setPrompt(s)}
                    className="px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-xs font-medium text-[var(--muted-color)] hover:text-[var(--text-color)] hover:border-accent/30 transition-colors text-left leading-snug"
                  >
                    {s}
                  </motion.button>
                ))}
              </div>
            </motion.div>
          )}

          {/* Generate Button */}
          <button
            onClick={() => handleGenerate()}
            disabled={loading || !prompt.trim()}
            aria-busy={loading}
            className="flex h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-[var(--text-color)] text-[15px] font-medium text-[var(--bg-color)] transition-opacity duration-150 hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                <span>Generating…</span>
                <span className="font-mono text-xs tabular-nums opacity-70">{(genTimer / 1000).toFixed(1)}s</span>
              </>
            ) : (
              <>
                <FaMagic className="text-sm" />
                <span>Generate</span>
                <span className="kbd ml-1 hidden sm:inline-flex">Ctrl ↵</span>
              </>
            )}
          </button>

          {/* Generate More Variants */}
          {result && !loading && variants.length === 1 && (
            <motion.button
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={handleGenerateMore}
              className="w-full mt-3 py-3 rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] text-[var(--muted-color)] hover:text-[var(--text-color)] hover:border-accent/30 transition-colors flex items-center justify-center gap-2 text-xs font-medium "
            >
              <FaBolt className="text-accent" />
              Generate 3 variants
            </motion.button>
          )}
        </motion.div>
      </div>

      {/* Result Side */}
      <div className="w-full lg:w-7/12">
        <PostResultView
          result={result}
          variants={variants}
          setId={variantSetId}
          imagePrompt={imagePrompt}
          category={resultFor.contentType}
          platform={resultFor.platform}
          seed={seed}
          fontSize={prefs.fontSize}
          copied={copied}
          handleCopy={handleCopy}
          feedbackStatus={feedbackStatus}
          handleFeedback={handleFeedback}
          strategyBrief={strategyBrief}
          onRegenerate={() => handleGenerate({ fresh: true })}
          loading={loading}
          elapsedMs={elapsedMs}
          variantNotice={variantNotice}
          errorNotice={errorNotice?.message ?? null}
          errorAction={errorNotice?.action ?? null}
          onErrorRetry={retryLastAttempt}
          onChooseVoice={chooseVoice}
        />
      </div>
    </div>
  );
};

export default GeneratePost;
