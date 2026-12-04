import assert from 'node:assert/strict';
import { compileVoice, scoreVoiceMatch, splitSamples } from '../src/services/voice/voiceProfile.js';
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
console.log('\nall assertions passed');
