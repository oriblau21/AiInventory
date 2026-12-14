import { useQuery } from '@tanstack/react-query';
import { isUnavailable } from '../api/client';
import { getHealth } from '../api/health';

/** Small header badge showing whether the API is reachable. */
export function ServerStatus() {
  const { data, error, isPending } = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => getHealth(signal),
    refetchInterval: 30_000,
    retry: false,
  });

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
