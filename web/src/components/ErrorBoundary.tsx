import { Component, type ErrorInfo, type ReactNode } from 'react';
import { log } from '../logger';

interface Props {
  children: ReactNode;
  /** Rendered instead of the crashed subtree. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Catches render errors below it, reports them through the logger and shows
 * a recoverable fallback instead of a blank page. (React only supports error
 * boundaries as class components.)
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    log.error('ui render crashed', error, { componentStack: info.componentStack ?? undefined });
  }

  private readonly reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    return (
      <div role="alert" className="crash">
        <h2>Something went wrong</h2>
        <p>The error was reported. You can try again, or reload the page.</p>
        <div className="crash-actions">
          <button type="button" onClick={this.reset}>
            Try again
          </button>
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
