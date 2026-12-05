import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useMeridian } from './useMeridian';
import Meridian from '../lib/meridian';

const init = vi.fn(() => ({ destroy: vi.fn() }));
vi.mock('../lib/meridian', () => ({ default: { init: (...args: unknown[]) => init(...(args as [])), instance: null } }));

function Probe() {
  useMeridian(false);
  return null;
}

describe('useMeridian', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    init.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  // Spec 023 step 4 (replaces spec 017 criterion 1): the ruler is no longer switched off here;
  // Meridian itself keeps it out of the content (rulerMode, tested in src/lib/meridian.test.ts).
  it.each([375, 1440])('starts Meridian without switching the tape ruler off at %ipx', (width) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    render(<MemoryRouter><Probe /></MemoryRouter>);
    vi.advanceTimersByTime(300);
    vi.runAllTimers();
    expect(init).toHaveBeenCalledTimes(1);
    expect(init.mock.calls[0][0]).not.toHaveProperty('ruler');
  });

  // Spec 023 step 3b was measured and reverted: Meridian's smooth wheel mode took 204-244 ms to cover
  // 95% of a notch (native: 73-88 ms) and takes over trackpad input on top of the OS's own momentum.
  // POSTL keeps native scrolling, so the hook must not turn it on (Meridian's default is smooth: false).
  it('keeps native scrolling: smooth mode is not switched on', () => {
    render(<MemoryRouter><Probe /></MemoryRouter>);
    vi.advanceTimersByTime(300);
    vi.runAllTimers();
    const opts = init.mock.calls[0][0];
    expect(opts.smooth ?? false).toBe(false);
    expect(opts).not.toHaveProperty('smoothness');
    expect(opts).not.toHaveProperty('wheelMultiplier');
  });

  it('on unmount also destroys an instance Meridian created itself (live reduced-motion switch)', () => {
    const { unmount } = render(<MemoryRouter><Probe /></MemoryRouter>);
    vi.advanceTimersByTime(300);
    vi.runAllTimers();
    const replacement = { destroy: vi.fn() };
    (Meridian as unknown as { instance: unknown }).instance = replacement;
    unmount();
    expect(replacement.destroy).toHaveBeenCalled();
    (Meridian as unknown as { instance: unknown }).instance = null;
  });
});
