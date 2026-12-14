import { isUnavailable } from '../api/client';
import { useHealth } from '../api/queries';

/** Small header badge showing whether the API is reachable. */
export function ServerStatus() {
  const { data, error, isPending } = useHealth();

  if (isPending) return <span className="status status-pending">Connecting…</span>;
  if (error) {
    const label = isUnavailable(error) ? 'Server unreachable' : 'Server error';
    return (
      <span className="status status-down" title={error.message}>
        {label}
      </span>
    );
  }
  return (
    <span className="status status-up" title={`Up ${data.uptimeSeconds}s`}>
      Server online
    </span>
  );
}
