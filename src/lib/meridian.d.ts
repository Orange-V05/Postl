export interface MeridianOptions {
  root?: Element | string | null;
  themeRoot?: Element | null;
  smooth?: boolean;
  smoothness?: number;
  wheelMultiplier?: number;
  reveal?: boolean;
  threshold?: number;
  silk?: number;
  warp?: number;
  /** Kept for compatibility; no longer has any effect (no filters are animated). Defaults to 0. */
  chroma?: number;
  depth?: number;
  hud?: boolean;
  reticle?: boolean;
  ruler?: boolean;
  streaks?: boolean;
  decode?: string;
  accent?: string;
  selector?: string;
  exclude?: string;
  anchorOffset?: number;
}

export interface MeridianInstance {
  readonly version: string;
  readonly options: MeridianOptions;
  readonly velocity: number;
  scrollTo(target: Element | string | number, opts?: { offset?: number; immediate?: boolean }): void;
  refresh(): void;
  destroy(): void;
}

/** Where the tape ruler may draw; `cap` is how far (px) the caret may grow with speed in full mode. */
export interface RulerFit {
  mode: 'full' | 'ticks' | 'off';
  cap: number;
}

/**
 * `contentWidth` is the scroller's visible content width (its clientWidth, i.e. without a classic
 * scrollbar); `gutter` is the free room between the rightmost content and that edge.
 * full: gutter >= 104 (cap = min(40, gutter - 104)); ticks: 40-103; off: gutter < 40 or contentWidth < 640.
 */
export function rulerMode(contentWidth: number, gutter: number): RulerFit;

declare const Meridian: {
  readonly version: string;
  readonly defaults: MeridianOptions;
  rulerMode(contentWidth: number, gutter: number): RulerFit;
  readonly instance: MeridianInstance | null;
  init(opts?: MeridianOptions): MeridianInstance | null;
};

export default Meridian;
