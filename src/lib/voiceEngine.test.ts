import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileVoice, describeProfile, splitSamples, VOICE_PROFILE_VERSION } from './voiceEngine';

// Spec 018 parity: the browser imports the same engine file the backend runs. This compares the
// frontend import (through Vite) with the backend module run by plain Node, the way the server runs it.
const SAMPLES = [
  'Shipping the new invoices page took a week longer than planned.\n\nI kept it simple anyway: one table, one button, nothing hidden.',
  "Our support queue halved after shipping the search fix. Nobody asked for it! Everyone noticed it. 🚀 #support",
  "I wrote the release notes before writing the code this time. It kept the scope honest and the shipping date real. Would you try it?",
  "We don't do roadmaps anymore.\nWe keep a list of five things, and you can see it.",
];

function backendCompile(samples: string[]) {
  const engine = pathToFileURL(path.resolve(__dirname, '../../backend/src/services/voice/voiceProfile.js')).href;
  const script = `const m = await import(${JSON.stringify(engine)});
const samples = JSON.parse(process.argv[1]);
const block = samples.join('\\n---\\n');
process.stdout.write(JSON.stringify({ fromArray: m.compileVoice(samples, { avoid: ['synergy'] }), fromBlock: m.compileVoice(block), split: m.splitSamples(block), traits: m.describeProfile(m.compileVoice(samples)) }));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(samples)], { encoding: 'utf8' }));
}

describe('voice engine in the browser', () => {
  it('compiles the same profile as the backend module run by Node', () => {
    const backend = backendCompile(SAMPLES);
    const block = SAMPLES.join('\n---\n');
    expect(compileVoice(SAMPLES, { avoid: ['synergy'] })).toEqual(backend.fromArray);
    expect(compileVoice(block)).toEqual(backend.fromBlock);
    expect(splitSamples(block)).toEqual(backend.split);
    expect(describeProfile(compileVoice(SAMPLES))).toEqual(backend.traits);
    expect(backend.fromBlock.sampleCount).toBe(4);
    expect(backend.fromBlock.version).toBe(VOICE_PROFILE_VERSION);
    expect(VOICE_PROFILE_VERSION).toBe('voice-v1');
  });
});
