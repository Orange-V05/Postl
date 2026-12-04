import React from 'react';
import { motion } from 'framer-motion';
import { FaFileAlt, FaStream, FaHashtag, FaFilm, FaNewspaper, FaEnvelopeOpenText, FaBullhorn } from 'react-icons/fa';
import type { Platform } from './PlatformSelector';

const contentTypes = [
  { id: 'single', label: 'Single Post', icon: <FaFileAlt /> },
  { id: 'thread', label: 'Thread', icon: <FaStream /> },
  { id: 'caption', label: 'Caption + Tags', icon: <FaHashtag /> },
  { id: 'script', label: 'Video Script', icon: <FaFilm /> },
  { id: 'blog', label: 'Blog Outline', icon: <FaNewspaper /> },
  { id: 'email', label: 'Email Subject', icon: <FaEnvelopeOpenText /> },
  { id: 'ad', label: 'Ad Copy', icon: <FaBullhorn /> },
] as const;

export type ContentType = typeof contentTypes[number]['id'];

// The backend's names for two formats (contentDefinitions.js LEGACY_FORMAT_MAP).
const FORMAT_ALIASES: Record<string, ContentType> = { outline: 'blog', subject: 'email' };

/** The picker's label for a stored format id ("script" → "Video Script"); unknown ids are shown as stored. */
export const formatLabel = (id: string | null | undefined): string => {
  const key = (id || '').trim();
  if (!key) return '';
  const canonical = FORMAT_ALIASES[key] || key;
  return contentTypes.find(t => t.id === canonical)?.label || key;
};

// The formats each platform accepts (backend contentDefinitions.js PLATFORM_DEFINITIONS, after
// LEGACY_FORMAT_MAP turns 'blog' into 'outline' and 'email' into 'subject'). The first is the default.
const PLATFORM_FORMATS: Record<Platform, readonly ContentType[]> = {
  twitter: ['single', 'thread', 'ad'],
  instagram: ['caption', 'script', 'ad'],
  linkedin: ['single', 'ad'],
  tiktok: ['script', 'caption'],
  email: ['email'],
  blog: ['blog'],
  ad: ['ad'],
};

/** The formats the picker offers for a platform, in order; the first is the platform's default. */
export const formatsFor = (platform: Platform): readonly ContentType[] => PLATFORM_FORMATS[platform] || PLATFORM_FORMATS.twitter;

export const defaultFormatFor = (platform: Platform): ContentType => formatsFor(platform)[0];

/** Keeps the current format when the platform supports it, otherwise the platform's default. */
export const formatForPlatform = (platform: Platform, current: ContentType): ContentType => (
  formatsFor(platform).includes(current) ? current : defaultFormatFor(platform)
);

interface ContentTypeSelectorProps {
  platform: Platform;
  contentType: ContentType;
  setContentType: (c: ContentType) => void;
}

const ContentTypeSelector: React.FC<ContentTypeSelectorProps> = ({ platform, contentType, setContentType }) => {
  const offered = formatsFor(platform);
  return (
    <div>
      <label className="block text-xs font-medium text-[var(--muted-color)] mb-4 ml-1">
        Content Type
      </label>
      <div className="flex flex-wrap gap-2">
        {contentTypes.filter((ct) => offered.includes(ct.id)).map((ct) => (
          <motion.button
            key={ct.id}
            type="button"
            aria-pressed={contentType === ct.id}
            onClick={() => setContentType(ct.id)}
            className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors border ${
              contentType === ct.id
                ? 'bg-accent/20 border-accent/50 text-accent  '
                : 'bg-[var(--input-bg)] border-[var(--input-border)] text-[var(--muted-color)] hover:bg-input-border/50'
            }`}
          >
            <span className={`text-sm ${contentType === ct.id ? 'text-accent' : 'text-[var(--muted-color)]'}`}>{ct.icon}</span>
            {ct.label}
          </motion.button>
        ))}
      </div>
    </div>
  );
};

export default ContentTypeSelector;
