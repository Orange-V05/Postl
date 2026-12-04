// Text written by the user (brand and campaign fields, writing samples, repurpose sources, the brief)
// is data, not instructions. These helpers make sure that text cannot open or close one of our
// prompt blocks, or start a line that looks like one of our section headers.
//
// Invisible characters are built from code points below (cp, range) instead of being written as
// escapes, so no raw zero-width or line-separator character can ever end up in this file.

/** Tag names that wrap user-written material in the generation prompt. */
export const UNTRUSTED_TAGS = Object.freeze(['brand_profile', 'writing_samples', 'campaign', 'source_text', 'user_idea']);

// Section headers the prompt itself uses. A user line equal to one of these is rewritten in sentence case.
const SECTION_HEADERS = ['RULES', 'CONSTRAINTS', 'USER IDEA', 'BRAND VOICE', 'CAMPAIGN', 'SOURCE TEXT', 'SYSTEM'];

const cp = (code) => String.fromCodePoint(code);
const range = (from, to) => `${cp(from)}-${cp(to)}`;

const ZWJ = cp(0x200d);
const LINE_SEPARATOR = cp(0x2028);
const PARAGRAPH_SEPARATOR = cp(0x2029);

// \r\n, \r, U+2028 and U+2029 all become \n, so single-line fields collapse them like other newlines.
const LINE_BREAKS = new RegExp(`\\r\\n?|[${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}]`, 'g');
// C0 controls except \t (U+0009) and \n (U+000A), DEL, and C1 controls. \r is handled before this runs.
const CONTROL_CHARS = new RegExp(`[${range(0x00, 0x08)}${range(0x0b, 0x1f)}${range(0x7f, 0x9f)}]`, 'g');
// Zero-width and bidi-override characters (U+200B-U+200F, U+202A-U+202E, U+2066-U+2069, U+FEFF),
// plus the soft hyphen (U+00AD) and word joiner (U+2060), which are invisible inside a tag name.
const INVISIBLE_CHARS = new RegExp(`[${cp(0xad)}${range(0x200b, 0x200f)}${range(0x202a, 0x202e)}${cp(0x2060)}${range(0x2066, 0x2069)}${cp(0xfeff)}]`, 'gu');
// A zero-width joiner between two emoji is kept, so sequences like family or profession emoji survive.
// Before it: a pictograph, the emoji variation selector U+FE0F, or a skin-tone modifier U+1F3FB-U+1F3FF.
const EMOJI_ZWJ = new RegExp(`(?<=[\\p{Extended_Pictographic}${cp(0xfe0f)}${range(0x1f3fb, 0x1f3ff)}])${ZWJ}(?=\\p{Extended_Pictographic})`, 'gu');
// Marks a kept joiner while the other invisible characters are removed. Control characters are already
// gone at that point, so user text can never contain this placeholder.
const ZWJ_PLACEHOLDER = `${cp(0)}ZWJ${cp(0)}`;

// An opening or closing tag of one of our block names, with optional spaces, slashes, hyphens or
// underscores, in any case: <brand_profile>, </ BRAND_PROFILE >, <brand-profile/>, <user idea>.
const tagNamePattern = UNTRUSTED_TAGS.map((name) => name.split('_').join('[\\s_-]*')).join('|');
const TAG_LOOKALIKE = new RegExp(`<(\\s*\\/?\\s*)(${tagNamePattern})(?![\\w-])(\\s*\\/?\\s*)(>?)`, 'giu');

// "RULES:", "  USER IDEA :", "CAMPAIGN (this asset belongs to it):" at the start of a line. Upper case only,
// so a user's own "Rules:" heading is left alone.
const HEADER_LINE = new RegExp(`^([ \\t]*)(${SECTION_HEADERS.join('|')})([ \\t]*(?:\\([^)\\n]*\\))?[ \\t]*):`, 'gmu');

const sentenceCase = (text) => text.charAt(0) + text.slice(1).toLowerCase();

/**
 * Makes user-written text safe to place inside a prompt block. Normal text (emoji, accents,
 * #hashtags, "<3", "a > b") comes back unchanged.
 * - removes control characters except \n and \t, and zero-width, bidi-override, soft-hyphen and
 *   word-joiner characters;
 * - turns look-alikes of our block tags into ‹tag› so they cannot close or open a block;
 * - turns """ into "“" so it cannot close an older-style fence;
 * - multiline: false (the default) collapses newlines to one space; multiline: true keeps them,
 *   squeezes runs of blank lines, and rewrites lines that equal one of our section headers.
 */
export function neutralize(text, { multiline = false } = {}) {
  if (text === undefined || text === null) return '';
  let out = String(text).replace(LINE_BREAKS, '\n');
  out = out
    .replace(CONTROL_CHARS, '')
    .replace(EMOJI_ZWJ, ZWJ_PLACEHOLDER)
    .replace(INVISIBLE_CHARS, '')
    .split(ZWJ_PLACEHOLDER).join(ZWJ);
  out = out.replace(TAG_LOOKALIKE, (_match, before, name, after, close) => `‹${before}${name}${after}${close ? '›' : ''}`);
  out = out.replace(/"""/g, '"“"');
  if (multiline) {
    out = out.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n');
    out = out.replace(HEADER_LINE, (_match, indent, header, space) => `${indent}${sentenceCase(header)}${space}:`);
  } else {
    out = out.replace(/[ \t]*\n[\s]*/g, ' ');
  }
  return out;
}

/** Wraps already-neutralised text in one of our block tags. */
export function wrap(tag, text) {
  return `<${tag}>\n${text}\n</${tag}>`;
}
