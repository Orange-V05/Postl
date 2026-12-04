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
});
