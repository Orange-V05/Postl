import { render, screen, fireEvent } from '@testing-library/react';
import ErrorNotice from './ErrorNotice';

// Spec 015: "Copied" only when the clipboard write succeeded.
describe('ErrorNotice "Copy code"', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const setClipboard = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else delete (navigator as any).clipboard;
  });

  const renderNotice = () => render(<ErrorNotice message="Something went wrong on our side." action={{ type: 'contact', requestId: 'abc-123' }} />);

  it('says "Copied" after a successful write', async () => {
    const writeText = vi.fn(async () => {});
    setClipboard(writeText);
    renderNotice();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('abc-123');
    expect(screen.queryByText(/Couldn't copy/)).not.toBeInTheDocument();
  });

  it('never says "Copied" when the write fails, and asks to copy by hand', async () => {
    setClipboard(vi.fn(async () => { throw new Error('denied'); }));
    renderNotice();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(await screen.findByText("Couldn't copy. Select the code and copy it yourself.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
    expect(screen.getByText('abc-123')).toBeInTheDocument();
  });

  it('handles a browser with no clipboard API the same way', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    renderNotice();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(await screen.findByText(/Couldn't copy/)).toBeInTheDocument();
  });
});
