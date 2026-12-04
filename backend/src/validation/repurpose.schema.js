import Joi from 'joi';
import { OBJECTIVES, TONES } from '../services/generation/contentDefinitions.js';

export const REPURPOSE_SOURCE_MAX = 8000;
export const REPURPOSE_SOURCE_TOO_LONG = 'Your source text is over 8,000 characters. Shorten it and try again.';
const SOURCE_TOO_SHORT = 'sourceText must be at least 20 characters.';
const OUTPUTS_INVALID = 'outputs must contain 1 to 5 requested assets.';

// The source types offered in src/components/RepurposeStudio.tsx (sourceTypes).
export const SOURCE_TYPES = ['blog', 'tweet', 'linkedin', 'notes', 'email', 'script', 'podcast', 'interview'];

// RepurposeStudio offers four tones the generation form does not (toneOptions). They were accepted
// before this schema existed, so they stay valid; the prompt gives them the default tone instruction.
export const REPURPOSE_TONES = [...new Set([...TONES, 'inspirational', 'educational', 'empathetic', 'authoritative'])];

export const repurposeSchema = Joi.object({
  sourceText: Joi.string().trim().min(20).max(REPURPOSE_SOURCE_MAX).required().messages({
    'string.max': REPURPOSE_SOURCE_TOO_LONG,
    'string.min': SOURCE_TOO_SHORT,
    'string.empty': SOURCE_TOO_SHORT,
    'string.base': SOURCE_TOO_SHORT,
    'any.required': SOURCE_TOO_SHORT,
  }),
  sourceType: Joi.string().valid(...SOURCE_TYPES).default('notes'),
  // "<platform>-<format>", e.g. "linkedin-single". The platform and format are checked again per output
  // by assertPlatformFormat; this only keeps the value short and free of anything but letters and hyphens.
  outputs: Joi.array()
    .items(Joi.string().trim().max(40).pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i))
    .min(1).max(5)
    .default(['linkedin-single'])
    .messages({ 'array.min': OUTPUTS_INVALID, 'array.max': OUTPUTS_INVALID, 'array.base': OUTPUTS_INVALID }),
  objective: Joi.string().valid(...OBJECTIVES).default('education'),
  tone: Joi.string().valid(...REPURPOSE_TONES).default('professional'),
  audience: Joi.string().trim().max(500).allow('').default(''),
  modelId: Joi.string().trim().max(128).default('free-cloud'),
}).unknown(false);

export function validateRepurposeRequest(body) {
  return repurposeSchema.validate(body ?? {}, { abortEarly: false, stripUnknown: false, convert: true });
}

/** The message to show for a failed validation: the source or outputs problem if there is one. */
export function repurposeErrorMessage(error) {
  const details = error?.details || [];
  const preferred = details.find((d) => d.path[0] === 'sourceText') || details.find((d) => d.path[0] === 'outputs' && d.path.length === 1);
  return preferred ? preferred.message : 'Repurpose request is invalid.';
}
