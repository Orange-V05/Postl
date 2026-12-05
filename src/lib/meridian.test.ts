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
let mq: { matches: boolean; addEventListener: unknown; removeEventListener: unknown; fire: () => void; listenerCount: () => number };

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

let ioSilent = false;

function stubBrowser({ reduced = false, silentObserver = false } = {}) {
  ioSilent = silentObserver;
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
  // one shared, controllable (prefers-reduced-motion) query: tests flip `matches` and call `fire()`
  const listeners = new Set<() => void>();
  mq = {
    matches: reduced,
    addEventListener: (_t: string, fn: () => void) => { listeners.add(fn); },
    removeEventListener: (_t: string, fn: () => void) => { listeners.delete(fn); },
    fire: () => { Array.from(listeners).forEach((fn) => fn()); },
    listenerCount: () => listeners.size,
  };
  vi.stubGlobal('matchMedia', vi.fn(() => mq));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafQueue.push(cb); return rafQueue.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  // jsdom has no IntersectionObserver: report every observed element as near the viewport.
  class FakeIntersectionObserver {
    constructor(private cb: IntersectionObserverCallback) {}
    observe(target: Element) {
      if (ioSilent) return; // a real observer reports asynchronously, a frame or more later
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
    // Meridian's HUD canvas is position: fixed, 100vw x 100vh
    if (this.classList.contains('mrd-cv')) return new DOMRect(0, 0, window.innerWidth, window.innerHeight);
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

  it('1.6 the reticle draws no text while it is locked (ruler off here, so any text would be the reticle\'s)', async () => {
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

    // the arrival played (the card is fully shown); with no room next to the button, nothing is drawn on it
    expect(opacitiesOf(root.children[1]).at(-1)).toBeGreaterThan(0.9); // (depth fades the top edge slightly)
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

    expect(opacitiesOf(root.children[1]).at(-1)).toBeGreaterThan(0.9); // the arrival played
    expect(drawsInside({ left: 0, top: 50, right: 400, bottom: 86 })).toEqual([]);
    instance.destroy();
  });

  // Step 2.3 follow-up: nothing drawn on text that is legible, or nearly, or not yet known to Meridian.
  it('stops drawing scanlines and beam inside an arriving element before it reads as legible', async () => {
    const Meridian = await loadMeridian();
    const root = page(`<p data-y="40">Top</p>${card(20, 900, 'Arriving card')}`);
    const instance = Meridian.init({ root, ruler: false, reticle: false })!;
    const el = root.children[1];
    runFrames(100);
    el.setAttribute('data-y', '300'); // into view with no scroll speed: the reveal plays at full length
    document.dispatchEvent(new Event('scroll'));
    const box = { left: 20, top: 300, right: 320, bottom: 500 };
    let sawInBox = false;
    for (let i = 0; i < 25; i++) {
      draws = [];
      const before = keyframes.length;
      runFrames(16);
      const op = keyframes.slice(before).filter((k) => k.el === el && 'opacity' in k.frame).map((k) => 1 + Number(k.frame.opacity)).at(-1);
      const inBox = drawsInside(box).length > 0;
      sawInBox ||= inBox;
      if (op !== undefined && op >= 0.6) expect(inBox).toBe(false); // from 0.6 opacity on, nothing inside it
    }
    expect(sawInBox).toBe(true); // the scan look is still there early in the reveal
    instance.destroy();
  });

  it('keeps 4 px of room: the reticle does not lock when text sits just outside its frame', async () => {
    const Meridian = await loadMeridian();
    // the reticle frame is 9 px out (+1 px stroke); a button 12 px below the card is within 4 px of it
    const root = page(card(20, 300, 'Card') + `<button data-x="20" data-y="512" data-h="30" data-w="120">Next</button>`);
    const instance = Meridian.init({ root, ruler: false, exclude: 'button' })!;
    runFrames(1200);
    expect(draws.filter((d) => d.fn === 'stroke')).toEqual([]);
    instance.destroy();
  });

  it('rescans by itself when the page adds content (MutationObserver), no refresh() needed', async () => {
    const Meridian = await loadMeridian();
    const root = page(card(20, 300, 'Card'));
    const instance = Meridian.init({ root, ruler: false })!;
    const late = document.createElement('p');
    late.textContent = 'Loaded later';
    for (const [k, v] of [['data-x', '20'], ['data-y', '600'], ['data-w', '300'], ['data-h', '20']]) late.setAttribute(k, v);
    root.appendChild(late);
    await Promise.resolve(); // MutationObserver callbacks run as microtasks
    vi.advanceTimersByTime(1500); // the rescan is scheduled 300 ms out for added nodes
    expect(late.hasAttribute('data-mrd-live')).toBe(true);
    instance.destroy();
  });

  it('a rescan makes new atoms neighbours at once, before the IntersectionObserver reports them', async () => {
    restoreBrowser();
    stubBrowser({ silentObserver: true });
    const Meridian = await loadMeridian();
    const root = page(card(20, 300, 'Card'));
    const instance = Meridian.init({ root, ruler: false })!;
    // data loads: a paragraph appears 4 px under the card and is rescanned, then frames run
    const late = document.createElement('p');
    late.textContent = 'Loaded later';
    for (const [k, v] of [['data-x', '20'], ['data-y', '504'], ['data-w', '300'], ['data-h', '20']]) late.setAttribute(k, v);
    root.appendChild(late);
    instance.refresh();
    runFrames(1200);

    expect(late.hasAttribute('data-mrd-live')).toBe(true);
    expect(draws.filter((d) => d.fn === 'stroke')).toEqual([]); // the reticle found no room around the card
    instance.destroy();
  });

  it('treats content that is still fading in (not yet registered) as text to keep clear of', async () => {
    const Meridian = await loadMeridian();
    // a section at opacity 0 (e.g. Framer Motion whileInView): Meridian skips it until a rescan
    const root = page(
      `<p data-y="40">Top</p>${card(20, 900, 'Arriving card')}` +
      // 2 px under the card: the card's brackets (6 px out) would land on it
      `<section style="opacity: 0" data-x="20" data-y="1102" data-h="80" data-w="300"><h2>Fading in</h2></section>`,
    );
    const instance = Meridian.init({ root, ruler: false, reticle: false })!;
    runFrames(100);
    // scroll both into view (card at 300, section at 502); the section fades in before any rescan
    scrollTo(600);
    runFrames(400);

    expect(opacitiesOf(root.children[1]).at(-1)).toBeGreaterThan(0.9); // the card arrived
    expect(drawsInside({ left: 20, top: 502, right: 320, bottom: 582 })).toEqual([]);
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

describe('Meridian, spec 023 step 4: the ruler returns where there is room', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    stubBrowser();
    // a scrollable page, so the ruler has a position to show
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 6000 });
  });
  afterEach(() => {
    vi.useRealTimers();
    restoreBrowser();
    delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight;
    delete (document.documentElement as unknown as Record<string, unknown>).clientWidth;
  });

  it('1.5 rulerMode: off on narrow screens or a thin gutter, ticks in a medium gutter, full with a capped caret', async () => {
    const { rulerMode } = await import('./meridian');
    expect(rulerMode(375, 500).mode).toBe('off');
    expect(rulerMode(620, 500).mode).toBe('off');
    expect(rulerMode(1280, 64)).toEqual({ mode: 'ticks', cap: 0 });
    expect(rulerMode(1440, 144)).toEqual({ mode: 'full', cap: 40 });
    expect(rulerMode(1440, 110)).toEqual({ mode: 'full', cap: 6 });
    expect(rulerMode(1280, 30).mode).toBe('off');
    // the boundaries
    expect(rulerMode(640, 104).mode).toBe('full');
    expect(rulerMode(1280, 103).mode).toBe('ticks');
    expect(rulerMode(1280, 40).mode).toBe('ticks');
    expect(rulerMode(639, 400).mode).toBe('off');
  });

  /** Scrolls down at about 1200 px/s for 200 ms, which shows the ruler. */
  function scrollSome() {
    for (let i = 0; i < 12; i++) { scrollY += 20; document.dispatchEvent(new Event('scroll')); runFrames(16); }
  }
  const content = (right: number) =>
    `<p data-x="20" data-w="${right - 20}" data-y="200" data-h="40">Text</p><p data-x="20" data-w="${right - 20}" data-y="420" data-h="40">More</p>`;

  function setWidth(w: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, value: w }); }

  it('draws the full ruler, readout included, in a wide gutter, and never on the content', async () => {
    setWidth(1440);
    const Meridian = await loadMeridian();
    const root = page(content(1200)); // gutter 240
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    scrollSome();

    const texts = draws.filter((d) => d.fn === 'fillText');
    expect(texts.length).toBeGreaterThan(0);
    // right-aligned readout: its right edge is at VW - 40 - caret growth (at most 40)
    for (const { args } of texts) expect(args[1]).toBeGreaterThanOrEqual(1440 - 40 - 40);
    for (const { fn, args: [x, , w] } of draws) {
      if (fn === 'fillRect') expect(x + (w ?? 0)).toBeGreaterThan(1200);
    }
    instance.destroy();
  });

  it('draws ticks only, no numbers, in a medium gutter', async () => {
    setWidth(1280);
    const Meridian = await loadMeridian();
    const root = page(content(1216)); // gutter 64
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    scrollSome();

    expect(draws.some((d) => d.fn === 'fillRect' && d.args[0] >= 1216)).toBe(true);
    expect(draws.filter((d) => d.fn === 'fillText')).toEqual([]);
    instance.destroy();
  });

  it.each([[375, 355], [620, 400], [1280, 1260]])('draws no ruler at %i px wide (content to %i px)', async (vw, right) => {
    setWidth(vw);
    const Meridian = await loadMeridian();
    const root = page(content(right));
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    scrollSome();

    expect(draws.filter((d) => d.fn === 'fillText' || d.fn === 'fillRect')).toEqual([]);
    instance.destroy();
  });

  // A classic scrollbar: innerWidth 1280 includes it, the page's client width (1265) does not.
  it.each([1201, 1170])('measures against the client width, not under the scrollbar (content to %i px → ticks)', async (right) => {
    setWidth(1280);
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1265 });
    const Meridian = await loadMeridian();
    const root = page(content(right)); // gutter 64 / 95 against 1265 (79 / 110 against 1280: 1170 would be "full")
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    scrollSome();

    const rects = draws.filter((d) => d.fn === 'fillRect');
    expect(rects.length).toBeGreaterThan(0);
    for (const { args: [x, , w] } of rects) {
      expect(x + w).toBeLessThanOrEqual(1265 - 16); // anchored 16 px inside the client width, clear of the scrollbar
      expect(x).toBeGreaterThanOrEqual(right); // nothing on the content
    }
    expect(draws.filter((d) => d.fn === 'fillText')).toEqual([]); // ticks only
    instance.destroy();
  });

  it('keeps the ruler off a full-width ignored strip (a marquee) without switching the ruler off', async () => {
    setWidth(1440);
    const Meridian = await loadMeridian();
    const root = page(
      content(1200) +
      `<div data-meridian-ignore data-x="0" data-w="1440" data-y="640" data-h="60">` +
      `<span data-x="1300" data-y="660" data-w="120" data-h="20">LinkedIn</span></div>`,
    );
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    scrollSome();
    // one frame, compared with where the strip is in that frame (inside the ruler's band, 232-568)
    draws = [];
    scrollY += 20; document.dispatchEvent(new Event('scroll')); runFrames(16);

    const strip = root.children[2].getBoundingClientRect();
    expect(strip.top).toBeLessThan(568);
    expect(strip.bottom).toBeGreaterThan(232);
    const inside = draws.filter(({ fn, args: [x, y, w, h] }) =>
      (fn === 'fillRect' && x < strip.right && x + w > strip.left && y < strip.bottom && y + h > strip.top) ||
      ((fn === 'moveTo' || fn === 'lineTo') && x > strip.left && x < strip.right && y > strip.top && y < strip.bottom) ||
      (fn === 'fillText' && x - 60 < strip.right && x > strip.left && y - 12 < strip.bottom && y + 4 > strip.top));
    expect(inside).toEqual([]);
    // the strip did not count as content: the ruler is still on and draws above and below it
    expect(draws.some((d) => d.fn === 'fillRect' && (d.args[1] < strip.top || d.args[1] >= strip.bottom))).toBe(true);
    instance.destroy();
  });

  it('does not treat its own canvas as an obstacle when the root is <body>', async () => {
    setWidth(1440);
    const Meridian = await loadMeridian();
    page(content(1200));
    const instance = Meridian.init({ root: document.body, reticle: false })!;
    expect(document.querySelector('canvas.mrd-cv')?.parentElement).toBe(document.body);
    runFrames(100);
    scrollSome();

    expect(draws.some((d) => d.fn === 'fillRect' && d.args[0] >= 1200)).toBe(true); // ticks
    expect(draws.some((d) => d.fn === 'fillText')).toBe(true); // full mode readout
    instance.destroy();
  });

  it('treats a jump of most of a screen in one frame (tab switch, route change) as a jump, not motion', async () => {
    setWidth(1440);
    scrollY = 3000; // the page starts scrolled down
    const Meridian = await loadMeridian();
    const root = page(content(1200));
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(1500); // idle: the ruler is asleep
    draws = [];

    scrollTo(0); // e.g. a tab switch puts the page back at the top in one frame
    let peak = 0;
    for (let i = 0; i < 20; i++) { runFrames(16); peak = Math.max(peak, Math.abs(instance.velocity)); }

    expect(peak).toBe(0); // no huge PX/S
    expect(draws.filter((d) => d.fn === 'fillText' || d.fn === 'fillRect')).toEqual([]); // the ruler stays asleep

    // a real scroll afterwards still wakes it
    scrollSome();
    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true);
    instance.destroy();
  });

  it('keeps the ruler clear of text by one frame of scroll travel (the canvas lags the scrolled page by a frame)', async () => {
    setWidth(1440);
    const Meridian = await loadMeridian();
    const root = page(content(1200) + `<div data-meridian-ignore data-x="0" data-w="1440" data-y="700" data-h="48"><span>LinkedIn</span></div>`);
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    // scroll at 30 px per frame (about 1900 px/s)
    for (let i = 0; i < 10; i++) { scrollY += 30; document.dispatchEvent(new Event('scroll')); runFrames(16); }
    draws = [];
    scrollY += 30; document.dispatchEvent(new Event('scroll')); runFrames(16);

    // the strip as it may be painted one frame later: 30 px further up the screen, or where it is now
    const s = root.children[2].getBoundingClientRect();
    const zone = { left: s.left, right: s.right, top: s.top - 30, bottom: s.bottom };
    expect(zone.top).toBeLessThan(568); // inside the ruler's band
    const near = draws.filter(({ fn, args: [x, y, w, h] }) =>
      (fn === 'fillRect' && x < zone.right && x + w > zone.left && y < zone.bottom && y + h > zone.top) ||
      (fn === 'fillText' && y - 12 < zone.bottom && y + 4 > zone.top));
    expect(near).toEqual([]);
    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true); // the rest of the tape still draws
    instance.destroy();
  });

  it('skips any tick, caret or readout that would land on content the gutter estimate missed', async () => {
    setWidth(1440);
    const Meridian = await loadMeridian();
    const root = page(content(1200));
    const instance = Meridian.init({ root, reticle: false })!;
    runFrames(100);
    // a panel widens into the gutter after the last measurement (no resize or rescan yet)
    const wide = root.children[1];
    wide.setAttribute('data-w', String(1430 - 20));
    wide.setAttribute('data-h', '200'); // overlaps part of the ruler's band (232-568) after the scroll
    scrollSome();
    // compare one frame's drawing with where the panel is in that frame
    draws = [];
    scrollY += 20; document.dispatchEvent(new Event('scroll')); runFrames(16);

    const r = wide.getBoundingClientRect();
    const inside = draws.filter(({ fn, args: [x, y, w, h] }) =>
      (fn === 'fillRect' && x < r.right && x + w > r.left && y < r.bottom && y + h > r.top) ||
      ((fn === 'moveTo' || fn === 'lineTo') && x > r.left && x < r.right && y > r.top && y < r.bottom) ||
      (fn === 'fillText' && x - 60 < r.right && x > r.left && y - 12 < r.bottom && y + 4 > r.top));
    expect(inside).toEqual([]);
    expect(draws.some((d) => d.fn === 'fillRect')).toBe(true); // the rest of the tape still draws
    instance.destroy();
  });
});

describe('Meridian, spec 023 step 5: prefers-reduced-motion turns the motion off', () => {
  afterEach(() => {
    vi.useRealTimers();
    restoreBrowser();
  });

  const pageHtml = `
    <h2 data-y="100">On screen heading</h2>
    <p data-y="900">Below the fold</p>
    <div data-y="1000" data-h="200" style="background-color: rgb(200, 30, 40)"><p>A card</p></div>`;

  it('1.4 with reduced motion: no animate calls, no canvas, reveal and smooth off', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    stubBrowser({ reduced: true });
    const Meridian = await loadMeridian();
    const root = page(pageHtml);
    const instance = Meridian.init({ root })!;
    runFrames(200);
    scrollTo(600);
    runFrames(500);
    vi.advanceTimersByTime(2000);

    expect(keyframes).toEqual([]); // nothing hidden, faded, moved or decoded
    expect(document.querySelector('canvas.mrd-cv')).toBeNull();
    expect(instance.options).toMatchObject({ reveal: false, smooth: false, silk: 0, warp: 0, chroma: 0, depth: 0 });
    expect(root.querySelector('.mrd-c')).toBeNull();
    expect(root.querySelector('h2')!.textContent).toBe('On screen heading');
    instance.destroy();
    expect(mq.listenerCount()).toBe(0);
  });

  it('switching the setting live restarts Meridian, both ways', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    stubBrowser({ reduced: false });
    const Meridian = await loadMeridian();
    const root = page(pageHtml);
    Meridian.init({ root });
    expect(Meridian.instance!.options.reveal).toBe(true);
    expect(document.querySelectorAll('canvas.mrd-cv').length).toBe(1);

    // the user turns reduced motion on
    mq.matches = true;
    mq.fire();
    expect(Meridian.instance).not.toBeNull();
    expect(Meridian.instance!.options).toMatchObject({ reveal: false, smooth: false });
    expect(document.querySelector('canvas.mrd-cv')).toBeNull();
    // the page is left as it was: content that was hidden below the fold is shown again
    expect(root.querySelector('.mrd-c')).toBeNull();
    expect(mq.listenerCount()).toBe(1);

    // and off again
    mq.matches = false;
    mq.fire();
    expect(Meridian.instance!.options.reveal).toBe(true);
    expect(document.querySelectorAll('canvas.mrd-cv').length).toBe(1);
    expect(mq.listenerCount()).toBe(1);
    Meridian.instance!.destroy();
    expect(mq.listenerCount()).toBe(0);
  });
});
