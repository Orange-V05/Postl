import assert from 'node:assert/strict';
import { compileVoice, countsParagraphsAsPosts, describeProfile, measure, normalizeApostrophes, scoreVoiceMatch, splitPosts, splitSamples, VOICE_PROFILE_VERSION } from '../src/services/voice/voiceProfile.js';
import { VOICE_MATCH_MEASURES } from '../src/services/voice/brandVoice.service.js';

// Voice A: a dry, first-person founder. Short sentences, no emoji, ends on a question.
const founder = [
  "I shipped the pricing page today. It took three rewrites.\nThe first one explained too much. The second one apologised.\nThe third one just said what it costs. Which one would you have kept?",
  "I don't do roadmaps anymore. I do a list of five things.\nWhen one is done, I add one. That's it.\nIt's boring. It works. What's on your list?",
  "We lost a customer last week. I asked why.\nThey said the export was slow. They were right.\nI fixed it on Sunday. I'd rather hear the bad news early.",
  "Hiring note: I read every cover letter. I don't read the CV first.\nTell me one thing you built and why it was hard.\nThat's the whole process.",
];
// Voice B: upbeat brand account. Emoji, exclamation marks, "we", hashtags.
const brand = [
  "🚀 Big news! We just launched our brand new dashboard and we can't wait for you to try it! Faster, smarter, better than ever! ✨ #productlaunch #saas",
  "Our team is growing! 🎉 We're thrilled to welcome three amazing new engineers to the family! Stay tuned for more exciting updates! 💪 #hiring #teamwork",
  "Happy Friday, friends! ☀️ We're celebrating 10,000 users this week and we owe it all to YOU! Thank you for being part of the journey! 🙌 #milestone #community",
];

const voiceA = compileVoice(founder, { name: 'Founder', avoid: ['synergy', 'game-changer'] });
const voiceB = compileVoice(brand, { name: 'Brand' });

const drafts = {
  inVoiceA: "I tried writing the changelog as a story. It didn't work.\nPeople skim. So I made it a list.\nShorter is kinder. What do you skim?",
  inVoiceB: "🎉 Exciting news! We just hit our biggest month ever and we couldn't have done it without our amazing community! Thank you! 🙌 #growth #community",
  genericAI: "In today's fast-paced digital landscape, leveraging innovative solutions is a game-changer for businesses seeking to unlock synergy and drive sustainable growth across every channel.",
};

for (const [name, text] of Object.entries(drafts)) {
  const a = scoreVoiceMatch(text, voiceA);
  const b = scoreVoiceMatch(text, voiceB);
  console.log(`\n${name}: founder=${a.score} (${a.label})  brand=${b.score} (${b.label})`);
  for (const n of a.notes) console.log('   vs founder:', n);
}

assert.ok(scoreVoiceMatch(drafts.inVoiceA, voiceA).score > scoreVoiceMatch(drafts.inVoiceA, voiceB).score + 20, 'founder draft should match founder voice');
assert.ok(scoreVoiceMatch(drafts.inVoiceB, voiceB).score > scoreVoiceMatch(drafts.inVoiceB, voiceA).score + 20, 'brand draft should match brand voice');
assert.ok(scoreVoiceMatch(drafts.inVoiceA, voiceA).score >= 70);
assert.ok(scoreVoiceMatch(drafts.genericAI, voiceA).score < 50, 'generic AI copy should read as off-voice');
assert.deepEqual(scoreVoiceMatch(drafts.genericAI, voiceA).avoidHits, ['synergy', 'game-changer']);
// Users see the brand as "Your Voice" (spec 021): the note and the measures line say "you", never "brand".
assert.equal(scoreVoiceMatch(drafts.genericAI, voiceA).notes[0], 'Contains words you avoid: synergy, game-changer.');
assert.ok(VOICE_MATCH_MEASURES.includes('does not predict reach or engagement'));
assert.ok(!/brand/i.test(VOICE_MATCH_MEASURES), 'VOICE_MATCH_MEASURES must not say "brand"');
assert.equal(splitSamples('first sample is long enough here\n\n---\n\nsecond sample is long enough too').length, 2);

// Spec 018: a post with paragraphs is one post when --- separates posts.
const paragraphPosts = [
  'Shipping the new invoices page took a week longer than planned.\n\nI kept it simple anyway: one table, one button, nothing hidden.',
  'Our support queue halved after shipping the search fix.\n\nNobody asked for it. Everyone noticed it.',
  'I wrote the release notes before writing the code this time.\n\nIt kept the scope honest and the shipping date real.',
];
const separated = paragraphPosts.join('\n---\n');
assert.equal(splitSamples(separated).length, 3, '--- separates posts; blank lines inside a post stay inside it');
assert.deepEqual(splitSamples(separated), paragraphPosts);
assert.equal(splitSamples(paragraphPosts.join('\n\n')).length, 6, 'without a separator line, blank lines still separate posts');
assert.equal(splitSamples(paragraphPosts.join('\r\n###\r\n')).length, 3, '### and Windows line endings also separate posts');
assert.equal(splitSamples(`---\n${paragraphPosts[0]}\n---\n${paragraphPosts[1]}\n---\n`).length, 2, 'separator lines at the start and end add no posts');
assert.equal(splitSamples('a post with a --- dash inside it is one post\n\nand this one is a second post').length, 2, 'a --- inside a line is not a separator');
assert.deepEqual(splitPosts(`${paragraphPosts[0]}\n---\ntoo short\n---\n`), [paragraphPosts[0], 'too short'], 'splitPosts keeps short posts, drops empty ones');
const paragraphProfile = compileVoice(separated);
assert.equal(paragraphProfile.sampleCount, 3);
assert.equal(paragraphProfile.confidence, 'medium');
assert.equal(VOICE_PROFILE_VERSION, 'voice-v1');
assert.equal(paragraphProfile.version, 'voice-v1');

const traits = describeProfile(paragraphProfile);
assert.deepEqual(traits.map((t) => t.key), ['sentenceWords', 'readingEase', 'chars', 'lineBreaks', 'emoji', 'questions', 'firstPersonSingular', 'firstPersonPlural', 'secondPerson', 'contractions', 'hashtags']);
for (const t of traits) {
  assert.equal(t.value, Math.round(paragraphProfile.features[t.key].mean * 10) / 10, `${t.key} is the rounded mean`);
  assert.ok(t.label && t.unit, `${t.key} has a label and unit`);
}
assert.deepEqual(traits[0], { key: 'sentenceWords', label: 'sentence length', value: traits[0].value, unit: 'words per sentence' });
assert.deepEqual(describeProfile(null), []);

// Curly apostrophes (U+2019, U+02BC) inside words measure exactly like straight ones.
const straightDraft = "I didn't plan it. It wasn't easy, and it's not done.\nWe're close. I'm sure you'll see why.";
for (const cp of [0x2019, 0x02bc]) {
  const curlyDraft = straightDraft.replaceAll("'", String.fromCodePoint(cp));
  assert.notEqual(curlyDraft, straightDraft);
  assert.deepEqual(measure(curlyDraft), measure(straightDraft), `U+${cp.toString(16)} measures like '`);
  assert.deepEqual(scoreVoiceMatch(curlyDraft, voiceA), scoreVoiceMatch(straightDraft, voiceA), `U+${cp.toString(16)} gets the same Voice Match and notes`);
  const curlyFounder = founder.map((s) => s.replaceAll("'", String.fromCodePoint(cp)));
  assert.deepEqual(compileVoice(curlyFounder, { avoid: [`don${String.fromCodePoint(cp)}t`] }), compileVoice(founder, { avoid: ["don't"] }), 'curly samples compile the same profile');
}
assert.ok(measure(straightDraft.replaceAll("'", String.fromCodePoint(0x2019))).contractions > 0, 'curly contractions are counted');
assert.ok(!scoreVoiceMatch(straightDraft.replaceAll("'", String.fromCodePoint(0x2019)), voiceA).notes.some((n) => /fewer contractions/.test(n)), 'no "fewer contractions" note for a draft full of curly contractions');
assert.equal(normalizeApostrophes(`it${String.fromCodePoint(0x2019)}s`), "it's");

// Signature words are content words: no contractions (curly or straight) and no very common words.
const curlyVoice = [
  "It's going well. We're roasting every Monday and it wasn't easy. I didn't expect the farm to call.",
  "It's really simple: we're roasting small lots, and we didn't change the farm price. It wasn't going to work otherwise.",
  "We're still roasting every week. It's the farm that matters. We didn't skip a single roast date.",
].map((s) => s.replaceAll("'", String.fromCodePoint(0x2019)));
const curlySignature = compileVoice(curlyVoice).signatureWords;
assert.deepEqual(curlySignature.filter((w) => w.includes("'")), [], 'no contractions as signature words');
for (const common of ['going', 'every', 'really', 'still', 'just']) assert.ok(!curlySignature.includes(common), `"${common}" is not a signature word`);
assert.ok(curlySignature.includes('roasting') && curlySignature.includes('farm'), `content words stay: ${curlySignature.join(', ')}`);
assert.deepEqual(compileVoice(curlyVoice.map((s) => s.replaceAll(String.fromCodePoint(0x2019), "'"))).signatureWords, curlySignature, 'straight apostrophes give the same signature words');

// Curly quote marks around a word are not apostrophes (reviewer repro, spec 018).
const LQ = String.fromCodePoint(0x2018);
const RQ = String.fromCodePoint(0x2019);
const plainQuote = 'We call it the best price in town for shipping today.';
const curlyQuote = `We call it the ${LQ}best${RQ} price in town for ${LQ}shipping${RQ} today.`;
assert.equal(measure(curlyQuote).contractions, 0, 'quoted words add no contractions');
assert.equal(measure(curlyQuote).contractions, measure(plainQuote).contractions);
assert.equal(normalizeApostrophes(curlyQuote), curlyQuote, 'quote marks are left as they are');
assert.equal(measure(`He said ${LQ}I${RQ} not you.`).firstPersonSingular, measure('He said I not you.').firstPersonSingular, 'a quoted "I" still counts');
assert.ok(measure(`He said ${LQ}I${RQ} not you.`).firstPersonSingular > 0);
assert.ok(compileVoice([`I love ${LQ}shipping${RQ} fast, every single week.`, 'We keep shipping small fixes every day.']).signatureWords.includes('shipping'), 'a quoted word keeps its signature word');
assert.equal(normalizeApostrophes(`rock${RQ}n${RQ}roll, the 90${RQ}s, don${RQ}t, ${LQ}ok${RQ}.`), `rock'n'roll, the 90's, don't, ${LQ}ok${RQ}.`, 'only letter/digit + apostrophe + letter is normalised');

// The preview's nudge: blank lines without --- mean each paragraph is counted as a post.
assert.equal(countsParagraphsAsPosts(paragraphPosts.join('\n\n')), true);
assert.equal(countsParagraphsAsPosts(separated), false);
assert.equal(countsParagraphsAsPosts(paragraphPosts[1].split('\n\n')[0]), false);
console.log('\nall assertions passed');
