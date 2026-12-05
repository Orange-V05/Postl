// Brands are shown to users as "Your Voice"; identifiers and the `brands` collection keep the old name.
import React, { useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  addDoc, collection, serverTimestamp,
  updateDoc, deleteDoc, doc
} from 'firebase/firestore';
import { AuthContext } from '../context/AuthContext';
import { db } from '../firebase';
import { loadOwnedDocs } from '../lib/ownedDocs';
import { withFirestoreTimeout, describeSaveError } from '../lib/firestoreTimeout';
import { BRAND_LIMITS, formatCharCount } from '../lib/fieldLimits';
import { focusIntoView } from '../lib/focusIntoView';
import { compileBrandVoice } from '../api/client';
import { flags } from '../config/flags';
import { countsParagraphsAsPosts, splitPosts } from '../lib/voiceEngine';
import VoiceProfilePreview, { SeparatorCode } from './voice/VoiceProfilePreview';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FaFingerprint, FaPlus, FaEdit, FaTrash, FaSave, FaTimes,
  FaCheck, FaExclamationTriangle
} from 'react-icons/fa';

interface BrandProfile {
  id?: string;
  brandName: string;
  description: string;
  audience: string;
  industry: string;
  vocabularyUse: string;
  vocabularyAvoid: string;
  ctaStyle: string;
  sampleContent: string;
  complianceNotes: string;
  // Written by the server when the brand is saved; read-only here.
  voiceProfile?: { sampleCount: number; confidence: string; signatureWords?: string[] } | null;
}

/** Signature words shown on a voice card (spec 018). */
const CARD_SIGNATURE_WORDS = 3;

const empty: BrandProfile = {
  brandName: '', description: '', audience: '', industry: '',
  vocabularyUse: '', vocabularyAvoid: '', ctaStyle: '',
  sampleContent: '', complianceNotes: '',
};

const fields: { key: keyof typeof BRAND_LIMITS; label: string; hint: string; textarea?: boolean }[] = [
  { key: 'brandName', label: 'Voice name', hint: "Whose voice is this? For example 'Me' or a client's name" },
  { key: 'description', label: 'About this voice', hint: 'What do you (or this client) do and stand for?' },
  { key: 'audience', label: 'Target Audience', hint: 'Who are you speaking to? Age, interests, role' },
  { key: 'industry', label: 'Industry / Niche', hint: 'e.g. SaaS, fitness, fintech, lifestyle' },
  { key: 'vocabularyUse', label: 'Vocabulary to Use', hint: 'Preferred words, phrases, power words' },
  { key: 'vocabularyAvoid', label: 'Words to avoid', hint: 'Words or phrases this voice never uses' },
  { key: 'ctaStyle', label: 'CTA Style', hint: 'e.g. "Start free", "Join the movement", "Book a demo"' },
  { key: 'complianceNotes', label: 'Compliance Notes', hint: 'Legal / regulatory disclaimers or restrictions' },
  { key: 'sampleContent', label: 'Sample Content', hint: 'Paste 3–10 representative posts, separated by a blank line', textarea: true },
];

// With the live preview (flag firstRun), posts are separated by --- so a post can keep its paragraphs.
// Used as the placeholder; the hint above the field shows the same words with --- in monospace.
const SAMPLE_HINT_FIRST_RUN = 'Paste 3–10 of your posts. Put a line with --- between posts.';
const hintFor = (key: keyof typeof BRAND_LIMITS, hint: string) =>
  (key === 'sampleContent' && flags.firstRun ? SAMPLE_HINT_FIRST_RUN : hint);

// Spec 015: load and delete failures say so; the empty state says what a voice is for.
export const VOICES_LOAD_FAILED = "Couldn't load your voices. Check your connection and try again.";
const VOICE_DELETE_FAILED = "Couldn't delete that voice. Check your connection and try again.";
export const VOICE_EMPTY_TEXT = 'Teach POSTL how you write. Paste 3 of your posts and every draft gets a Voice Match score.';

export default function BrandVoiceForm() {
  const auth = useContext(AuthContext);
  const [profiles, setProfiles] = useState<BrandProfile[]>([]);
  const [selected, setSelected] = useState<BrandProfile | null>(null);
  const [form, setForm] = useState<BrandProfile>(empty);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  // "Voice X saved." shown on the list after the form closes; cleared by the next action.
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  // A failed delete, shown on the list; cleared by the next action.
  const [listError, setListError] = useState<string | null>(null);
  // The field to focus when the form opens: the name from "Add a voice", the posts from the empty state.
  const pendingFocus = useRef<'brandName' | 'sampleContent' | null>(null);
  const fieldRef = (key: string) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (el && pendingFocus.current === key) {
      pendingFocus.current = null;
      focusIntoView(el);
    }
  };
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Signature words from the last compile response, by brand id, until the stored profile loads.
  const [compiledWords, setCompiledWords] = useState<Record<string, string[]>>({});
  const cardSignatureWords = (profile: BrandProfile) =>
    (compiledWords[profile.id ?? ''] ?? profile.voiceProfile?.signatureWords ?? []).slice(0, CARD_SIGNATURE_WORDS);

  const fetchProfiles = useCallback(async () => {
    if (!auth?.user || !db) { setLoading(false); return; }
    try {
      const result = await loadOwnedDocs<BrandProfile>(db, 'brands', auth.user.uid);
      setProfiles(result);
      setLoadFailed(false);
    } catch (err) {
      console.error('Failed to load brand profiles:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [auth?.user]);

  useEffect(() => { fetchProfiles(); }, [fetchProfiles]);

  const update = (key: keyof BrandProfile, value: string) =>
    setForm(cur => ({ ...cur, [key]: value }));

  const startNew = (focusField: 'brandName' | 'sampleContent' = 'brandName') => {
    pendingFocus.current = focusField;
    setSelected(null);
    setForm(empty);
    setIsEditing(true);
    setStatus(null);
    setSavedNotice(null);
    setListError(null);
  };

  const retryLoad = () => {
    setLoading(true);
    fetchProfiles();
  };

  const startEdit = (profile: BrandProfile) => {
    setSelected(profile);
    setForm(profile);
    setIsEditing(true);
    setStatus(null);
    setSavedNotice(null);
  };

  const cancel = () => {
    setIsEditing(false);
    setSelected(null);
    setForm(empty);
    setStatus(null);
    setSavedNotice(null);
  };

  // The brand is already saved; a missing voice profile only means it is compiled at generation time instead.
  const compileVoiceProfile = async (brandId: string) => {
    try {
      const result = await compileBrandVoice(await auth!.getToken(), brandId);
      const words = result?.voiceProfile?.signatureWords;
      if (Array.isArray(words)) setCompiledWords(cur => ({ ...cur, [brandId]: words }));
    } catch (err) {
      console.warn('Voice profile compile failed; it will be built when you generate:', err);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth?.user || !db) {
      setStatus({ type: 'error', message: "POSTL can't save voices right now: Firebase is not configured." });
      return;
    }
    if (!form.brandName.trim()) {
      setStatus({ type: 'error', message: 'Give this voice a name.' });
      return;
    }

    setSaving(true);
    setStatus(null);
    try {
      const payload = {
        userId: auth.user.uid,
        brandName: form.brandName.trim(),
        description: form.description,
        audience: form.audience,
        industry: form.industry,
        vocabularyUse: form.vocabularyUse,
        vocabularyAvoid: form.vocabularyAvoid,
        ctaStyle: form.ctaStyle,
        sampleContent: form.sampleContent,
        complianceNotes: form.complianceNotes,
        preferredToneDimensions: ['clear', 'credible', 'useful'],
        formattingPreferences: { paragraphLength: 'short', emojiPreference: 'moderate', sentenceLength: 'mixed' },
        // No `voiceAnalysis` any more (spec 018): the server compiles the real voice profile.
        updatedAt: serverTimestamp(),
      };

      let brandId = selected?.id;
      if (brandId) {
        await withFirestoreTimeout(updateDoc(doc(db, 'brands', brandId), payload));
      } else {
        const ref = await withFirestoreTimeout(addDoc(collection(db, 'brands'), { ...payload, createdAt: serverTimestamp() }));
        brandId = ref.id;
      }
      await compileVoiceProfile(brandId);
      await fetchProfiles();
      cancel();
      // The form closes, so the confirmation goes above the list, where the user is looking (spec 017).
      setSavedNotice(`Voice "${payload.brandName}" saved.`);
    } catch (err) {
      console.error('Brand save failed:', err);
      setStatus({ type: 'error', message: describeSaveError(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!db) return;
    setSavedNotice(null);
    setListError(null);
    setDeletingId(id);
    try {
      await withFirestoreTimeout(deleteDoc(doc(db, 'brands', id)));
      setProfiles(ps => ps.filter(p => p.id !== id));
      if (selected?.id === id) cancel();
    } catch (err) {
      console.error('Delete failed:', err);
      // The card was never removed, so it is still in the list; say why it is.
      setListError(VOICE_DELETE_FAILED);
    } finally {
      setDeletingId(null);
      setConfirmDelete(null);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* Sidebar — Profile List */}
      <div className="w-full lg:w-80 flex-shrink-0 space-y-3">
        <div className="glass-panel rounded-2xl p-5">
          <div className="flex items-center justify-between mb-5">
            <div>
              <p className="text-xs font-medium text-accent mb-1">Your Voice</p>
              <h3 className="font-display text-lg font-medium text-[var(--text-color)]">Your voices</h3>
            </div>
            <motion.button
              onClick={() => startNew('brandName')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-accent text-on-accent text-xs font-medium "
            >
              <FaPlus size={9} />
              Add a voice
            </motion.button>
          </div>

          {savedNotice && (
            <div
              role="status"
              data-testid="voice-saved-notice"
              className="mb-4 flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium border bg-accent/10 border-accent/25 text-accent"
            >
              <FaCheck size={12} />
              {savedNotice}
            </div>
          )}

          {listError && (
            <p role="alert" className="mb-4 rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-4 py-3 text-xs text-[var(--muted-color)]">
              {listError}
            </p>
          )}

          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => <div key={i} className="shimmer-loading h-16 rounded-xl" />)}
            </div>
          ) : loadFailed ? (
            <div role="alert" className="text-center py-8">
              <p className="text-xs font-medium text-[var(--muted-color)] mb-3">{VOICES_LOAD_FAILED}</p>
              <button
                type="button"
                onClick={retryLoad}
                className="px-4 py-2 rounded-xl bg-accent/10 border border-accent/20 text-accent text-xs font-medium hover:bg-accent hover:text-on-accent transition-colors"
              >
                Try again
              </button>
            </div>
          ) : profiles.length === 0 ? (
            <div className="text-center py-8">
              <div className="w-12 h-12 rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)] flex items-center justify-center mx-auto mb-3">
                <FaFingerprint className="text-[var(--muted-color)] text-lg" />
              </div>
              <p className="text-xs font-medium text-[var(--muted-color)]">No voices yet</p>
              <p className="text-xs text-[var(--muted-color)] mt-1 opacity-70">Add your own voice, or one for a client</p>
            </div>
          ) : (
            <div className="space-y-2">
              <AnimatePresence>
                {profiles.map(profile => (
                  <motion.div
                    key={profile.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className={`group relative rounded-xl border p-3.5 cursor-pointer transition-colors ${
                      selected?.id === profile.id
                        ? 'bg-accent/10 border-accent/30'
                        : 'border-[var(--input-border)] bg-[var(--input-bg)] hover:border-accent/20'
                    }`}
                    onClick={() => !isEditing && startEdit(profile)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-color)] truncate">
                          {profile.brandName || 'Untitled voice'}
                        </p>
                        {profile.industry && (
                          <p className="text-xs text-[var(--muted-color)] mt-0.5 truncate">
                            {profile.industry}
                          </p>
                        )}
                        {profile.audience && (
                          <p className="text-xs text-[var(--muted-color)] mt-1 line-clamp-1 opacity-80">
                            {profile.audience}
                          </p>
                        )}
                        {profile.voiceProfile ? (
                          <p className="text-xs text-[var(--muted-color)] mt-1">
                            Voice profile: {profile.voiceProfile.sampleCount} sample{profile.voiceProfile.sampleCount === 1 ? '' : 's'}, {profile.voiceProfile.confidence} confidence
                            {flags.firstRun && cardSignatureWords(profile).length > 0 && (
                              <span data-testid="card-signature-words">. Signature words: {cardSignatureWords(profile).join(', ')}</span>
                            )}
                          </p>
                        ) : !profile.sampleContent?.trim() && (
                          <p className="text-xs text-[var(--muted-color)] mt-1">Add writing samples to get a Voice Match score</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                        <button
                          onClick={e => { e.stopPropagation(); startEdit(profile); }}
                          className="p-1.5 rounded-lg hover:bg-accent/10 text-[var(--muted-color)] hover:text-accent transition-colors"
                        >
                          <FaEdit size={10} />
                        </button>
                        <button
                          onClick={e => { e.stopPropagation(); setConfirmDelete(profile.id!); }}
                          className="p-1.5 rounded-lg hover:bg-danger/10 text-[var(--muted-color)] hover:text-danger transition-colors"
                        >
                          <FaTrash size={10} />
                        </button>
                      </div>
                    </div>

                    {/* Delete confirm overlay */}
                    <AnimatePresence>
                      {confirmDelete === profile.id && (
                        <motion.div
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="absolute inset-0 rounded-xl bg-surface/95 flex items-center justify-center gap-2 p-2"
                          onClick={e => e.stopPropagation()}
                        >
                          <span className="text-xs font-medium text-[var(--text-color)] mr-1">Delete?</span>
                          <button
                            onClick={() => handleDelete(profile.id!)}
                            disabled={deletingId === profile.id}
                            className="px-2.5 py-1.5 rounded-lg bg-danger text-on-danger text-xs font-medium hover:opacity-85 transition-colors"
                          >
                            {deletingId === profile.id ? '...' : 'Yes'}
                          </button>
                          <button
                            onClick={() => setConfirmDelete(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--input-bg)] border border-[var(--input-border)] text-[var(--muted-color)] text-xs font-medium hover:text-[var(--text-color)] transition-colors"
                          >
                            No
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {/* Main — Form or Empty State */}
      <div className="flex-1">
        <AnimatePresence mode="wait">
          {isEditing ? (
            <motion.form
              key="form"
              onSubmit={save}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="glass-panel rounded-2xl p-5 sm:p-7 space-y-5"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-accent mb-1">
                    {selected?.id ? 'Edit voice' : 'New voice'}
                  </p>
                  <h3 className="font-display text-2xl font-medium text-[var(--text-color)]">
                    {selected?.brandName || 'Your voice'}
                  </h3>
                  <p className="mt-1.5 text-sm text-[var(--muted-color)]">
                    Build an editable voice profile. POSTL stores structured guidance, not unquestionable truth.
                  </p>
                </div>
                <button type="button" onClick={cancel} className="p-2.5 rounded-xl hover:bg-[var(--input-bg)] text-[var(--muted-color)] hover:text-[var(--text-color)] transition-colors border border-transparent hover:border-[var(--input-border)]">
                  <FaTimes size={14} />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {fields.map(({ key, label, hint: baseHint, textarea }) => { const hint = hintFor(key, baseHint); return (
                  <div key={key} className={textarea ? 'md:col-span-2' : ''}>
                    <label className="block text-xs font-medium text-[var(--muted-color)] mb-1.5">
                      {label}
                      {key === 'brandName' && <span className="text-danger ml-0.5">*</span>}
                    </label>
                    <p data-testid={`hint-${key}`} className="text-xs text-[var(--muted-color)] opacity-70 mb-2">
                      {key === 'sampleContent' && flags.firstRun
                        ? <>Paste 3–10 of your posts. Put a line with <SeparatorCode /> between posts.</>
                        : hint}
                    </p>
                    {textarea ? (
                      <textarea
                        ref={fieldRef(key)}
                        value={form[key] as string}
                        onChange={e => update(key, e.target.value)}
                        rows={5}
                        maxLength={BRAND_LIMITS[key]}
                        placeholder={hint}
                        className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] p-3 text-sm text-[var(--text-color)] placeholder:text-muted/40 focus:outline-none focus:border-accent/50 transition-colors resize-none"
                      />
                    ) : (
                      <input
                        ref={fieldRef(key)}
                        value={form[key] as string}
                        onChange={e => update(key, e.target.value)}
                        maxLength={BRAND_LIMITS[key]}
                        placeholder={hint}
                        className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] p-3 text-sm text-[var(--text-color)] placeholder:text-muted/40 focus:outline-none focus:border-accent/50 transition-colors"
                      />
                    )}
                    {key === 'sampleContent' && (
                      <p
                        className={`mt-1 text-right text-xs ${(form.sampleContent || '').length > BRAND_LIMITS.sampleContent ? 'text-danger' : 'text-[var(--muted-color)]'}`}
                      >
                        {formatCharCount((form.sampleContent || '').length, BRAND_LIMITS.sampleContent)}
                      </p>
                    )}
                    {key === 'sampleContent' && flags.firstRun && (
                      <VoiceProfilePreview
                        posts={splitPosts(form.sampleContent)}
                        paragraphsCountedAsPosts={countsParagraphsAsPosts(form.sampleContent)}
                      />
                    )}
                  </div>
                ); })}
              </div>

              <AnimatePresence>
                {status && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className={`flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium border ${
                      status.type === 'success'
                        ? 'bg-accent/10 border-accent/25 text-accent'
                        : 'bg-danger/10 border-danger/25 text-danger dark:text-danger'
                    }`}
                    role="status"
                  >
                    {status.type === 'success' ? <FaCheck size={12} /> : <FaExclamationTriangle size={12} />}
                    {status.message}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex items-center gap-3 pt-2">
                <motion.button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-2 px-6 py-3 rounded-xl bg-accent text-on-accent text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {saving ? (
                    <div className="w-4 h-4 border-2 border-on-accent/30 border-t-on-accent rounded-full animate-spin" />
                  ) : (
                    <FaSave size={12} />
                  )}
                  {saving ? 'Saving...' : selected?.id ? 'Update voice' : 'Save voice'}
                </motion.button>
                <button type="button" onClick={cancel} className="px-4 py-3 rounded-xl border border-[var(--input-border)] text-[var(--muted-color)] text-xs font-medium hover:text-[var(--text-color)] hover:border-accent/20 transition-colors">
                  Cancel
                </button>
              </div>
            </motion.form>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="frost rounded-2xl border-2 border-dashed border-[var(--hairline)] p-6 sm:p-12 flex flex-col items-center justify-center text-center min-h-[400px]"
            >
              <motion.div
                animate={{ y: [0, -8, 0] }}
                transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                className="w-20 h-20 rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)] flex items-center justify-center mb-6"
              >
                <FaFingerprint className="text-3xl text-accent" />
              </motion.div>
              <h3 className="font-display text-xl font-medium text-[var(--text-color)] mb-3">
                {profiles.length > 0 ? 'Pick a voice' : 'Your voice'}
              </h3>
              {/* While loading or after a failed read the list says what is going on; no "add your first" here. */}
              <p className="text-[var(--muted-color)] text-sm max-w-sm leading-relaxed mb-6">
                {profiles.length > 0
                  ? 'Choose a voice from your list to view or edit it, or add a new one.'
                  : loading || loadFailed
                    ? 'Your voices appear in the list once they load.'
                    : VOICE_EMPTY_TEXT}
              </p>
              {profiles.length === 0 && !loading && !loadFailed && (
                <motion.button
                  data-testid="voice-empty-add"
                  onClick={() => startNew('sampleContent')}
                  className="px-6 py-3 rounded-xl bg-accent text-on-accent text-xs font-medium flex items-center gap-2"
                >
                  <FaPlus size={10} />
                  Add a voice
                </motion.button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
