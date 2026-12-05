import { afterEach, beforeAll, describe, expect, it } from 'vitest';

// Spec 023 Step 0: the pasteable Meridian probe. Its pure helpers, and that it
// reports an invalid run (and never throws) on a hidden page without Meridian.

type Probe = {
  check: () => Promise<Record<string, unknown>>;
  all: () => Promise<Record<string, unknown>>;
  rulerOverlap: () => Promise<Record<string, unknown>>;
  result: () => Promise<Record<string, unknown>>;
  _internals: Record<string, (...args: any[]) => any>;
};

let probe: Probe;
let h: Probe['_internals'];

beforeAll(async () => {
  // @ts-expect-error plain browser script, no types; it sets window.meridianProbe
  await import('./meridian-probe.js');
  probe = (window as any).meridianProbe;
  h = probe._internals;
});

describe('meridian-probe pure helpers', () => {
  it('percentile interpolates and handles tiny inputs', () => {
    expect(h.percentile([], 0.5)).toBeNull();
    expect(h.percentile([7], 0.95)).toBe(7);
    expect(h.percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(h.percentile([0, 10], 0.95)).toBeCloseTo(9.5);
  });

  it('stats ignores non-numbers and rounds to 0.1', () => {
    const s = h.stats([16.7, 16.6, 33.4, NaN, 16.7, null]);
    expect(s).toEqual({ count: 4, median: 16.7, p95: 30.9, max: 33.4, mean: 20.9 });
    expect(h.stats([])).toEqual({ count: 0, median: null, p95: null, max: null, mean: null });
  });

  it('droppedShare counts frames over 1.5x the idle period', () => {
    expect(h.droppedShare([16, 16, 30, 16], 16.7)).toBe(25);
    expect(h.droppedShare([], 16.7)).toBeNull();
  });

  it('validity rejects hidden pages and idle rAF under 50 Hz', () => {
    expect(h.validity({ visible: 'visible', hidden: false, idleHz: 60 }).valid).toBe(true);
    expect(h.validity({ visible: 'hidden', hidden: true, idleHz: 60 }).valid).toBe(false);
    const slow = h.validity({ visible: 'visible', hidden: false, idleHz: 30 });
    expect(slow.valid).toBe(false);
    expect(slow.reasons.join(' ')).toMatch(/30 Hz < 50/);
  });

  it('clipIsOpen treats none and all-zero insets as open', () => {
    expect(h.clipIsOpen('none')).toBe(true);
    expect(h.clipIsOpen('inset(0px)')).toBe(true);
    expect(h.clipIsOpen('inset(0% 0% 0% 0%)')).toBe(true);
    expect(h.clipIsOpen('inset(0px 0px 40% 0px)')).toBe(false);
    expect(h.clipIsOpen('circle(50%)')).toBe(false);
  });

  it('settleMetrics measures wheel-to-95%, settle and overshoot', () => {
    // y glides 0 -> 100; one element trails and overshoots by 3 px, then settles.
    const ys = [0, 0, 40, 80, 96, 100, 100, 100, 100, 100, 100, 100];
    const tops = [500, 500, 470, 425, 400, 397, 401, 400, 400, 400, 400, 400];
    const samples = ys.map((y, i) => ({ t: i * 16, y, tops: [tops[i]] }));
    const m = h.settleMetrics(samples, 20);
    expect(m.moved).toBe(true);
    expect(m.distancePx).toBe(100);
    expect(m.wheelTo95Ms).toBe(64 - 20); // first frame at >= 95 px (t=64) minus input time
    expect(m.motionSettleMs).toBe(32); // y stops at t=80, last element move at t=112
    expect(m.overshootPx).toBe(3);
    expect(m.settled).toBe(true);
    expect(h.settleMetrics([{ t: 0, y: 5, tops: [] }, { t: 16, y: 5, tops: [] }]).moved).toBe(false);
  });

  it('countOverlap counts painted pixels inside padded boxes only', () => {
    // 4x2 device px at scale 2 => 2x1 CSS px region starting at CSS (10, 20).
    const data = new Uint8ClampedArray(4 * 2 * 4);
    const paint = (i: number, j: number) => { data[(j * 4 + i) * 4 + 3] = 255; };
    paint(0, 0); // CSS x 10.25
    paint(3, 1); // CSS x 11.75
    const box = { left: 0, top: 0, right: 7, bottom: 30, label: 'p "score"' };
    expect(h.countOverlap(data, 4, 2, 2, 10, 20, [box], 4)).toEqual({
      painted: 2, pixels: 1, hits: [{ element: 'p "score"', pixels: 1 }],
    });
    expect(h.countOverlap(data, 4, 2, 2, 10, 20, [], 4).pixels).toBe(0);
  });
});

describe('meridian-probe on a hidden page without Meridian', () => {
  const restore: (() => void)[] = [];
  afterEach(() => { restore.splice(0).forEach((fn) => fn()); });

  function hidePage() {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    restore.push(() => {
      delete (document as any).visibilityState;
      delete (document as any).hidden;
    });
  }

  it('reports an invalid run with reasons and no numbers', async () => {
    hidePage();
    document.body.innerHTML = '<main><h1>Studio</h1><p>Draft text</p></main>';
    const r = await probe.all();
    expect(r.valid).toBe(false);
    expect(String(r.reasons)).toMatch(/not visible/);
    expect(r.scroll).toBeUndefined();
    expect((r.check as any).meridian.hudCanvas).toBe(false);
  }, 5000);

  it('rulerOverlap without the HUD canvas says so instead of throwing', async () => {
    document.body.innerHTML = '<p>No Meridian here</p>';
    const r = await probe.rulerOverlap();
    expect(r).toMatchObject({ canvas: false, pixels: 0 });
  });

  it('scrollRun completes on a plain page and returns the documented shape or an invalid verdict', async () => {
    document.body.innerHTML = '<main><h2>Library</h2><p>Saved post</p><button>Copy</button></main>';
    const scrollTo = window.scrollTo;
    window.scrollTo = (() => {}) as typeof window.scrollTo; // jsdom does not implement it
    restore.push(() => { window.scrollTo = scrollTo; });
    // A steady synthetic 60 Hz rAF (jsdom's own runs below 50 Hz, which the probe rejects).
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame;
    let clock = 0;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
      window.setTimeout(() => cb((clock += 1000 / 60)), 0)) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => window.clearTimeout(id)) as typeof window.cancelAnimationFrame;
    restore.push(() => { window.requestAnimationFrame = raf; window.cancelAnimationFrame = caf; });

    const r: any = await probe.scrollRun({ ms: 200 } as any);
    expect(r.error).toBeUndefined();
    expect(r.valid).toBe(true);
    expect(r.check.idleHz).toBeCloseTo(60, 0);
    expect(r.frames.medianMs).toBeCloseTo(16.7, 1);
    expect(r.frames.droppedPct).toBe(0);
    expect(r.longTasks).toHaveProperty('supported');
    expect(r.arrivalToLegible).toMatchObject({ notLegibleAtEnd: 0 });
    expect(r.decode).toMatchObject({ stillSplitAt300ms: 0 });
  }, 8000);

  it('result() before any recording returns an error object', async () => {
    expect(await probe.result()).toHaveProperty('error');
  });
});
