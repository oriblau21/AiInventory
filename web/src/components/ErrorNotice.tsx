import { ApiError, isUnavailable } from '../api/client';

export interface ErrorNoticeProps {
  error: Error;
  title: string;
  onRetry?: () => void;
}

/** A failed request, in words a user can act on, with the request id for support. */
export function ErrorNotice({ error, title, onRetry }: ErrorNoticeProps) {
  const detail = isUnavailable(error) ? 'The server is unreachable. Check that it is running.' : error.message;
  const requestId = error instanceof ApiError ? error.requestId : undefined;
  return (
    <div className="notice notice-error" role="alert">
      <strong>{title}</strong>
      <p>{detail}</p>
      {requestId && <p className="muted small">Request id: {requestId}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
