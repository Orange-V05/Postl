import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useMeridian } from './useMeridian';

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
});
