import { render, screen, fireEvent } from '@testing-library/react';
import { AnalyticsPanel } from './Dashboard';

// Spec 015: the counts are this browser's own (useStore persists them locally), so the panel says so.
const state = vi.hoisted(() => ({
  usageStats: { totalGenerations: 0, platformCounts: {} as Record<string, number>, toneCounts: {} as Record<string, number>, lastGeneratedAt: null as number | null },
}));
vi.mock('../store/useStore', () => ({ useStore: () => state }));
vi.mock('../components/GeneratePost', () => ({ default: () => null }));
vi.mock('../components/PostHistory', () => ({ default: () => null }));
vi.mock('../components/RepurposeStudio', () => ({ default: () => null }));
vi.mock('../components/BrandVoiceForm', () => ({ default: () => null }));
vi.mock('../components/CampaignForm', () => ({ default: () => null }));

describe('Analytics (spec 015)', () => {
  it('with nothing counted, says "on this device" and "Go to Studio" opens the Studio', () => {
    state.usageStats = { totalGenerations: 0, platformCounts: {}, toneCounts: {}, lastGeneratedAt: null };
    const onOpenTab = vi.fn();
    render(<AnalyticsPanel onOpenTab={onOpenTab} />);
    expect(screen.getByText('Nothing counted on this device yet.')).toBeInTheDocument();
    expect(document.body.textContent).toMatch(/on this device/);
    expect(document.body.textContent).not.toMatch(/brand/i);
    fireEvent.click(screen.getByRole('button', { name: 'Go to Studio' }));
    expect(onOpenTab).toHaveBeenCalledWith('generate');
  });

  it('with counts, the stats are headed "On this device"', () => {
    state.usageStats = { totalGenerations: 3, platformCounts: { linkedin: 3 }, toneCounts: { professional: 3 }, lastGeneratedAt: Date.now() };
    render(<AnalyticsPanel />);
    expect(screen.getByRole('heading', { name: 'On this device' })).toBeInTheDocument();
    expect(screen.getByText('Posts generated')).toBeInTheDocument();
  });
});
