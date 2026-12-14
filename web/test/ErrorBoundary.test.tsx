import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { log } from '../src/logger';

function Bomb({ explode }: { explode: boolean }) {
  if (explode) throw new Error('render exploded');
  return <p>all good</p>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <Bomb explode={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('all good')).toBeTruthy();
  });

  it('shows the fallback and reports the crash through the logger', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // React's own dev noise
    const logSpy = vi.spyOn(log, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Bomb explode />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.objectContaining({ message: 'render exploded' }) }),
      'ui render crashed',
    );
  });

  it('recovers with "Try again" once the cause is gone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(log, 'error').mockImplementation(() => undefined);
    function Harness() {
      const [explode, setExplode] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setExplode(false)}>
            fix
          </button>
          <ErrorBoundary>
            <Bomb explode={explode} />
          </ErrorBoundary>
        </>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByText('fix'));
    fireEvent.click(screen.getByText('Try again'));
    expect(screen.getByText('all good')).toBeTruthy();
  });
});
