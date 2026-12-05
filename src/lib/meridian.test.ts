// Spec 023, Step 1 ("readable on arrival"): acceptance criteria 1.1, 1.2, 1.3 and decode legibility.
// Meridian reads its feature support (WAAPI, composite, CSS.supports, matchMedia) when the module loads,
// so every test stubs the browser first and then re-imports the module.

type Frame = Record<string, unknown>;
type MeridianModule = typeof import('./meridian');

const VH = 800;
const ALLOWED = new Set(['transform', 'translate', 'scale', 'opacity']);

let keyframes: Array<{ el: Element; frame: Frame }> = [];
let rafQueue: Array<FrameRequestCallback> = [];
let scrollY = 0;
let frameT = 0;

const saved = {
  animate: Element.prototype.animate,
  rect: Element.prototype.getBoundingClientRect,
  getContext: HTMLCanvasElement.prototype.getContext,
};

function record(el: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
  (Array.isArray(frames) ? frames : [frames]).forEach((f) => keyframes.push({ el, frame: { ...(f as Frame) } }));
}

/** Draw calls on the HUD canvas: method name and its arguments. */
let draws: Array<{ fn: string; args: number[] }> = [];
const RECORDED = new Set(['fillText', 'fillRect', 'moveTo', 'lineTo', 'stroke', 'strokeText']);

function fakeContext() {
  const store: Record<string | symbol, unknown> = {};
  return new Proxy(store, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (typeof p === 'string' && RECORDED.has(p)) return (...args: number[]) => { draws.push({ fn: p, args }); };
      return () => ({});
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}

function stubBrowser({ reduced = false } = {}) {
  keyframes = [];
  draws = [];
  rafQueue = [];
  scrollY = 0;
  frameT = performance.now();

  Element.prototype.animate = function animate(this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
    const el = this;
    record(el, frames);
    return {
      currentTime: 0,
      pause() {},
      cancel() {},
      effect: { setKeyframes: (f: Keyframe[]) => record(el, f) },
    } as unknown as Animation;
  };
  // Additive composition and individual transform properties, as in current browsers.
  class FakeKeyframeEffect {}
  Object.defineProperty(FakeKeyframeEffect.prototype, 'composite', { get: () => 'replace', configurable: true });
  vi.stubGlobal('KeyframeEffect', FakeKeyframeEffect);
  vi.stubGlobal('CSS', { supports: () => true });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reduced, addEventListener() {}, removeEventListener() {} })));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  // jsdom has no IntersectionObserver: report every observed element as near the viewport.
  class FakeIntersectionObserver {
    constructor(private cb: IntersectionObserverCallback) {}
    observe(target: Element) {
      this.cb([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: VH });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  HTMLCanvasElement.prototype.getContext = (() => fakeContext()) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  // jsdom leaves filter / clip-path / backdrop-filter empty; browsers report 'none'. Without this,
  // the old clip-path and filter paths would never run here and criterion 1.1 would prove nothing.
  const realGCS = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', (el: Element, pseudo?: string | null) => {
    const cs = realGCS(el, pseudo);
    return new Proxy(cs, {
      get(t, p) {
        const v = Reflect.get(t, p, t);
        if ((p === 'filter' || p === 'clipPath' || p === 'backdropFilter') && !v) return 'none';
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  });

  // Layout: elements carry their page position in data-y / data-h; the viewport moves with `scrollY`.
  Element.prototype.getBoundingClientRect = function rect(this: Element) {
    const y = this.getAttribute('data-y');
    if (y === null) return new DOMRect(0, 0, 0, 0);
    const x = Number(this.getAttribute('data-x') ?? 20);
    const w = Number(this.getAttribute('data-w') ?? 300);
    // data-fixed: a position: fixed element stays put in the viewport while the page scrolls
    const shift = this.hasAttribute('data-fixed') ? 0 : scrollY;
    return new DOMRect(x, Number(y) - shift, w, Number(this.getAttribute('data-h') ?? 40));
  };
}

function restoreBrowser() {
  Element.prototype.animate = saved.animate;
  Element.prototype.getBoundingClientRect = saved.rect;
  HTMLCanvasElement.prototype.getContext = saved.getContext;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.documentElement.className = '';
}

async function loadMeridian(): Promise<MeridianModule['default']> {
  vi.resetModules();
  return (await import('./meridian')).default;
}

/** Runs queued animation frames, `step` ms apart (16 by default), for `ms` of frame time. */
function runFrames(ms: number, step = 16) {
  const end = frameT + ms;
  while (frameT < end) {
    frameT += step;
    const queue = rafQueue;
    rafQueue = [];
    queue.forEach((cb) => cb(frameT));
  }
}

function scrollTo(y: number) {
  scrollY = y;
  document.dispatchEvent(new Event('scroll'));
}

/** Opacity is additive (composite: 'add'), so the element's effective opacity is base + value. */
function opacitiesOf(el: Element) {
  return keyframes.filter((k) => k.el === el && 'opacity' in k.frame).map((k) => 1 + Number(k.frame.opacity));
}

function page(html: string) {
  document.body.innerHTML = `<div class="app-layer" data-x="0" data-y="0" data-w="1280" data-h="100000">${html}</div>`;
  return document.querySelector('.app-layer') as HTMLElement;
}

describe('Meridian, spec 023 step 1: readable on arrival', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    stubBrowser();
  });
  afterEach(() => {
    vi.useRealTimers();
    restoreBrowser();
  });

  it('1.1 animates only transform, translate, scale and opacity, through init, frames and destroy', async () => {
    const Meridian = await loadMeridian();
    const root = page(`
      <h2 data-y="100">On screen heading</h2>
      <p data-y="200">On screen text</p>
      <h2 data-y="860">A heading that decodes</h2>
      <p data-y="900">Text below the fold</p>
      <div data-y="940" data-h="200" style="background-color: rgb(200, 30, 40)"><p>Card body</p></div>
      <img data-y="1000" data-h="160" alt="" />
      <hr data-y="1180" data-h="2" />
    `);
    // chroma is passed on purpose: its drop-shadow path is gone, so even a non-zero value sets no filter
    const instance = Meridian.init({ root, chroma: 0.4 });
    expect(instance).not.toBeNull();
    runFrames(100);
    // scroll down quickly (velocity drives warp and silk), then stop and let everything settle
    for (let y = 0; y <= 600; y += 60) { scrollY = y; document.dispatchEvent(new Event('scroll')); runFrames(16); }
    runFrames(1500);
    instance!.destroy();

    expect(keyframes.length).toBeGreaterThan(0);
    const props = new Set(keyframes.flatMap((k) => Object.keys(k.frame)));
    for (const p of props) expect(ALLOWED.has(p)).toBe(true);
    expect(props.has('opacity')).toBe(true);
  });

  it('1.2 never lowers the opacity of content on screen at init or at a rescan', async () => {
    const Meridian = await loadMeridian();
    const root = page(`
      <h2 data-y="40">Your voice</h2>
      <p data-y="120">Readable straight away</p>
      <div data-y="200" data-h="200" style="background-color: rgb(200, 30, 40)"><p>A panel</p></div>
      <p data-y="1400">Below the fold</p>
    `);
    const instance = Meridian.init({ root })!;
    const onScreen = Array.from(root.children).slice(0, 3);
    const below = root.children[3];
    runFrames(500);

    // data loads later: a new panel appears inside the viewport and is rescanned
    const late = document.createElement('p');
    late.textContent = 'Loaded later';
    late.setAttribute('data-y', '500');
    root.appendChild(late);
    instance.refresh();
    vi.advanceTimersByTime(1500);
    runFrames(500);

    for (const el of [...onScreen, late]) {
      for (const v of opacitiesOf(el)) expect(v).toBeGreaterThanOrEqual(1);
      expect(el.querySelector('.mrd-c')).toBeNull();
    }
    expect(onScreen[0].textContent).toBe('Your voice');
    // content below the screen is still hidden, waiting for its reveal
    expect(opacitiesOf(below).at(-1)).toBe(0);
    instance.destroy();
  });

  it('1.3 a watchdog reveals what scrolls on screen even when requestAnimationFrame never fires', async () => {
    const Meridian = await loadMeridian();
    const root = page(`
      <p data-y="40">Top</p>
      <p data-y="2000">Further down</p>
      <h2 data-y="2100">A heading further down</h2>
    `);
    const instance = Meridian.init({ root })!;
    const [, text, heading] = Array.from(root.children);
    expect(opacitiesOf(text).at(-1)).toBe(0);
    expect(heading.querySelector('.mrd-c')).not.toBeNull();

    rafQueue = []; // the tab is hidden: no frame ever runs
    scrollTo(1700);
    vi.advanceTimersByTime(600);

    expect(opacitiesOf(text).at(-1)).toBe(1);
    expect(heading.querySelector('.mrd-c')).toBeNull();
    expect(heading.textContent).toBe('A heading further down');
    instance.destroy();
  });

  it('decodes a heading within 300 ms of it entering the screen', async () => {
    const Meridian = await loadMeridian();
    const root = page(`
      <p data-y="40">Top</p>
      <p data-y="860">Text above it</p>
      <h2 data-y="900">Writes like you, and shows how close it got</h2>
    `);
    const instance = Meridian.init({ root })!;
    const heading = root.children[2];
    expect(heading.querySelector('.mrd-c')).not.toBeNull();
    runFrames(200);
    expect(heading.querySelector('.mrd-c')).not.toBeNull(); // still below the screen

    scrollTo(300); // the heading's top is now inside the viewport
    runFrames(300); // frames only: the watchdog timer does not run here

    expect(heading.querySelector('.mrd-c')).toBeNull();
    expect(heading.textContent).toBe('Writes like you, and shows how close it got');
    instance.destroy();
  });

  it('finishes a text reveal within the new timings once it enters the screen', async () => {
    const Meridian = await loadMeridian();
    const root = page(`
      <p data-y="40">Top</p>
      <p data-y="900">First</p>
      <p data-y="950">Second</p>
      <p data-y="1000">Third</p>
      <p data-y="1050">Fourth</p>
    `);
    const instance = Meridian.init({ root })!;
    const items = Array.from(root.children).slice(1);
    runFrames(100);
    // The content moves 400 px up with no scroll velocity (the slow-scroll case: speed would only shorten reveals).
    items.forEach((el) => el.setAttribute('data-y', String(Number(el.getAttribute('data-y')) - 400)));
    document.dispatchEvent(new Event('scroll'));
    runFrames(16 * 22); // ~350 ms: stagger cap 75 ms + text duration 200 ms + a frame or two

    for (const el of items) expect(opacitiesOf(el).at(-1)).toBe(1);
    instance.destroy();
  });
});

describe('Meridian, spec 023 step 2: overlays keep the look and stay off text', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    stubBrowser();
  });
  afterEach(() => {
    vi.useRealTimers();
    restoreBrowser();
  });

  // A card centred in the 800 px viewport: on screen at init, so it is legible and the reticle locks onto it.
  const CARD = { left: 20, top: 300, right: 320, bottom: 500 };
  const cardHtml = `<div data-y="300" data-h="200" style="background-color: rgb(200, 30, 40)"><p>Voice Match 82</p></div>`;

  it('1.6 the reticle draws no text while it is locked (ruler off, as useMeridian starts it)', async () => {
    const Meridian = await loadMeridian();
    const root = page(cardHtml);
    const instance = Meridian.init({ root, ruler: false })!;
    runFrames(1200);

    expect(draws.some((d) => d.fn === 'stroke')).toBe(true); // the reticle's brackets were drawn: it is locked
    expect(draws.filter((d) => d.fn === 'fillText' || d.fn === 'strokeText')).toEqual([]);
    instance.destroy();
  });

  it('draws no reticle graphic inside the legible box it frames', async () => {
    const Meridian = await loadMeridian();
    const root = page(cardHtml);
    const instance = Meridian.init({ root, ruler: false })!;
    runFrames(1200);

    const inside = (x: number, y: number) => x > CARD.left && x < CARD.right && y > CARD.top && y < CARD.bottom;
    const points = draws.filter((d) => d.fn === 'moveTo' || d.fn === 'lineTo');
    expect(points.length).toBeGreaterThan(0);
    for (const { args: [x, y] } of points) expect(inside(x, y)).toBe(false);
    for (const { args: [x, y, w, h] } of draws.filter((d) => d.fn === 'fillRect')) {
      const overlaps = x < CARD.right && x + w > CARD.left && y < CARD.bottom && y + h > CARD.top;
      expect(overlaps).toBe(false);
    }
    instance.destroy();
  });

  type Box = { left: number; top: number; right: number; bottom: number };
  /** Bracket and tick points, and filled rects, that land inside `box`. */
  function drawsInside(box: Box) {
    const hits: string[] = [];
    for (const { fn, args: [x, y, w, h] } of draws) {
      if ((fn === 'moveTo' || fn === 'lineTo') && x > box.left && x < box.right && y > box.top && y < box.bottom) hits.push(`${fn}(${x},${y})`);
      if (fn === 'fillRect' && x < box.right && x + w > box.left && y < box.bottom && y + h > box.top) hits.push(`fillRect(${x},${y},${w},${h})`);
    }
    return hits;
  }
  const card = (x: number, y: number, text: string) =>
    `<div data-x="${x}" data-y="${y}" data-h="200" style="background-color: rgb(200, 30, 40)"><p>${text}</p></div>`;

  it('a lone card with room still gets the reticle brackets and ticks', async () => {
    const Meridian = await loadMeridian();
    const root = page(card(400, 300, 'Alone'));
    const instance = Meridian.init({ root, ruler: false })!;
    runFrames(1200);
    expect(draws.filter((d) => d.fn === 'stroke').length).toBeGreaterThan(0);
    expect(draws.filter((d) => d.fn === 'fillRect').length).toBeGreaterThan(0); // side ticks
    instance.destroy();
  });

  it('the reticle does not lock onto a card whose frame would land on a neighbour 8 px away', async () => {
    const Meridian = await loadMeridian();
    const root = page(card(20, 300, 'Left') + card(328, 300, 'Right'));
    const instance = Meridian.init({ root, ruler: false })!;
    runFrames(1200);
    expect(drawsInside({ left: 20, top: 300, right: 320, bottom: 500 })).toEqual([]);
    expect(drawsInside({ left: 328, top: 300, right: 628, bottom: 500 })).toEqual([]);
    instance.destroy();
  });

  it('an arriving card draws nothing on a legible card 8 px away; its beam stays in its own box', async () => {
    const Meridian = await loadMeridian();
    const root = page(card(20, 300, 'Legible') + card(328, 900, 'Arriving'));
    const instance = Meridian.init({ root, ruler: false, reticle: false })!;
    runFrames(100);
    draws = [];
    root.children[1].setAttribute('data-y', '300');
    document.dispatchEvent(new Event('scroll'));
    runFrames(400);

    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true); // the arrival still plays (beam, scanlines)
    expect(drawsInside({ left: 20, top: 300, right: 320, bottom: 500 })).toEqual([]);
    instance.destroy();
  });

  it('treats controls Meridian leaves alone (buttons) as neighbours too', async () => {
    const Meridian = await loadMeridian();
    const root = page(`${card(20, 900, 'Arriving')}<button data-x="20" data-y="508" data-h="36" data-w="120">LinkedIn</button>`);
    const instance = Meridian.init({ root, ruler: false, exclude: 'button' })!;
    runFrames(100);
    draws = [];
    root.children[0].setAttribute('data-y', '300');
    document.dispatchEvent(new Event('scroll'));
    runFrames(1200);

    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true);
    expect(drawsInside({ left: 20, top: 508, right: 140, bottom: 544 })).toEqual([]);
    instance.destroy();
  });

  it('keeps a fixed navbar control in viewport coordinates, so nothing is drawn on it after a scroll', async () => {
    const Meridian = await loadMeridian();
    const root = page(
      `<nav style="position: fixed"><button data-fixed data-x="0" data-y="10" data-h="36" data-w="400">Menu</button></nav>` +
      card(20, 1100, 'Arriving under the navbar'),
    );
    const instance = Meridian.init({ root, ruler: false, exclude: 'nav, button' })!;
    runFrames(100);
    draws = [];
    scrollTo(1052); // the card's top is now 2 px below the fixed button (viewport 10-46)
    runFrames(400);

    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true); // the arrival played
    expect(drawsInside({ left: 0, top: 10, right: 400, bottom: 46 })).toEqual([]);
    instance.destroy();
  });

  it('treats a sticky box that is not stuck as part of the page, so its ghost scrolls with it', async () => {
    const Meridian = await loadMeridian();
    const root = page(
      `<div style="position: sticky; top: 0px" data-x="0" data-y="1000" data-h="36" data-w="400"><button data-x="0" data-y="1000" data-h="36" data-w="400">Filters</button></div>` +
      card(20, 1038, 'Arriving under the sticky bar'),
    );
    const instance = Meridian.init({ root, ruler: false, exclude: 'button' })!;
    runFrames(100);
    draws = [];
    scrollTo(950); // the button is at viewport 50-86 and the card's top 2 px below it
    runFrames(400);

    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true); // the arrival played
    expect(drawsInside({ left: 0, top: 50, right: 400, bottom: 86 })).toEqual([]);
    instance.destroy();
  });

  it('prints no 000-100 counter while a card or image arrives; brackets and beam still draw', async () => {
    const Meridian = await loadMeridian();
    const root = page(`
      <p data-y="40">Top</p>
      <div data-y="900" data-h="200" style="background-color: rgb(200, 30, 40)"><p>A card arriving</p></div>
      <img data-y="900" data-x="400" data-h="200" alt="" />
    `);
    const instance = Meridian.init({ root, ruler: false })!;
    runFrames(100);
    draws = [];
    // move the content into view with no scroll velocity, so the arrival plays at full length
    Array.from(root.children).slice(1).forEach((el) => el.setAttribute('data-y', '500'));
    document.dispatchEvent(new Event('scroll'));
    runFrames(400);

    expect(draws.some((d) => d.fn === 'stroke')).toBe(true); // arrival brackets
    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true); // beam and scanlines
    expect(draws.filter((d) => d.fn === 'fillText' || d.fn === 'strokeText')).toEqual([]);
    instance.destroy();
  });
});

describe('Meridian, spec 023 step 3a: silk springs settle fast, without overshoot', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    stubBrowser();
  });
  afterEach(() => {
    vi.useRealTimers();
    restoreBrowser();
  });

  /** The silk offset (px) in each transform keyframe written for `el`, from index `from` on. */
  function offsetsOf(el: Element, from = 0) {
    return keyframes.slice(from)
      .filter((k) => k.el === el && typeof k.frame.transform === 'string')
      .map((k) => Number(/translateY\((-?[\d.]+)px\)/.exec(k.frame.transform as string)?.[1] ?? NaN));
  }

  it('after a scroll stops, offsets fall below 0.5 px within 300 ms of frames and never overshoot by more than 1 px', async () => {
    const Meridian = await loadMeridian();
    // on screen before and after the scroll (already revealed, so the offset is silk only),
    // like the elements the probe samples
    const root = page(`<p data-y="600">Trailing text</p><p data-y="760">More text</p>`);
    const instance = Meridian.init({ root, ruler: false, reticle: false })!;
    const els = Array.from(root.children);
    runFrames(100);

    // scroll down at about 2000 px/s for a quarter of a second (495 px)
    for (let i = 0; i < 15; i++) { scrollY += 33; document.dispatchEvent(new Event('scroll')); runFrames(16); }
    const duringScroll = els.flatMap((el) => offsetsOf(el));
    expect(Math.max(...duringScroll)).toBeGreaterThan(1); // silk is on: elements trail while scrolling

    const stoppedAt = keyframes.length;
    runFrames(300);
    for (const el of els) {
      const after = offsetsOf(el, stoppedAt);
      expect(after.length).toBeGreaterThan(0);
      expect(Math.abs(after.at(-1)!)).toBeLessThan(0.5);
      // trailing a downward scroll is a positive offset; overshoot is how far it swings past 0
      expect(Math.max(0, ...after.map((v) => -v))).toBeLessThanOrEqual(1);
    }
    instance.destroy();
  });

  // Long frames (a busy or throttled tab): Meridian caps dt at 50 ms. An Euler step with the 3a
  // constants diverges above ~48 ms and jitters between ~29 and 48 ms; the closed-form step does not.
  it.each([50, 40])('stays bounded and settles without overshoot with %i ms frames', async (step) => {
    const Meridian = await loadMeridian();
    const root = page(`<p data-y="600">Trailing text</p><p data-y="760">More text</p>`);
    const instance = Meridian.init({ root, ruler: false, reticle: false })!;
    const els = Array.from(root.children);
    runFrames(100, step);

    // about 2000 px/s for a quarter of a second, in long frames
    const perFrame = Math.round(2 * step);
    for (let t = 0; t < 250; t += step) { scrollY += perFrame; document.dispatchEvent(new Event('scroll')); runFrames(step, step); }
    const during = els.flatMap((el) => offsetsOf(el));
    expect(Math.max(...during.map(Math.abs))).toBeLessThan(20); // bounded: trailing is a few px

    const stoppedAt = keyframes.length;
    runFrames(800, step);
    for (const el of els) {
      const after = offsetsOf(el, stoppedAt);
      expect(after.length).toBeGreaterThan(0);
      expect(Math.max(...after.map(Math.abs))).toBeLessThan(20);
      expect(Math.abs(after.at(-1)!)).toBeLessThan(0.5);
      expect(Math.max(0, ...after.map((v) => -v))).toBeLessThanOrEqual(1);
      // no jitter: once past its peak the offset only falls (values are rounded to 0.01 px)
      const peak = after.indexOf(Math.max(...after));
      after.slice(peak).forEach((v, i, rest) => { if (i > 0) expect(v).toBeLessThanOrEqual(rest[i - 1] + 0.01); });
    }
    instance.destroy();
  });
});
