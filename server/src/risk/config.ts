/**
 * Risk = data exposure: how much data an app received (input events, which
 * include file uploads) compared with the tenant's other apps. A single
 * percentile, so there are no weights to tune. Only the level cut-offs live
 * here: thirds of the tenant's apps. An app missing from the catalog is
 * raised to at least `medium`.
 */
export const RISK_THRESHOLDS = { medium: 34, high: 67 } as const;
