import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home from './home';

// framer-motion's whileInView needs IntersectionObserver, which jsdom lacks.
class NoopObserver { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }

// Spec 017: the landing page must not promise Campaigns while they are hidden behind their flag.
describe('Landing page feature cards', () => {
  beforeAll(() => vi.stubGlobal('IntersectionObserver', NoopObserver));
  afterAll(() => vi.unstubAllGlobals());

  it('does not promise campaigns, and offers a voice card instead', () => {
    render(<MemoryRouter><Home /></MemoryRouter>);
    expect(document.body.textContent).not.toMatch(/campaign/i);
    expect(screen.getByText('See how close it sounds')).toBeInTheDocument();
  });

  // The hero's Idea card is centred with left-1/2 plus a -50% x shift. Framer Motion writes its own
  // inline transform, so the shift must go through Motion; a Tailwind -translate-x-1/2 would be
  // cancelled and push the card off a phone screen, making the whole page scroll sideways.
  it('keeps the hero Idea card centred through its entrance animation', () => {
    render(<MemoryRouter><Home /></MemoryRouter>);
    const card = screen
      .getAllByText(/^We cut our onboarding/)
      .map((el) => el.closest('.glass-panel.absolute'))
      .find(Boolean) as HTMLElement;
    expect(card).toHaveClass('left-1/2');
    expect(card.style.transform).toMatch(/translateX\(-50%\)/);
  });
});
