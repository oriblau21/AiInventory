/**
 * Every risk knob in one place. Weights are the maximum points each signal
 * can add; they sum to 100 so the score reads as 0-100.
 */
export const RISK_WEIGHTS = {
  /** Unknown vendors are the core shadow-AI risk: no contract, unknown data handling. */
  vendorTrust: 35,
  /** Domain looks like a throwaway or bait site. */
  domainHeuristics: 20,
  /** Share of events that upload files (documents leave the company). */
  fileUploads: 15,
  /** Share of events sending data in (prompts) rather than reading output. */
  dataInput: 10,
  /** Share of the tenant's people using it: wider use = bigger blast radius. */
  reach: 10,
  /** Recently active apps matter more than abandoned ones. */
  recency: 10,
} as const;

export type RiskFactorKey = keyof typeof RISK_WEIGHTS;

/** Vendor trust signal (0..1) per tier. */
export const VENDOR_TIER_SIGNAL = { enterprise: 0.1, established: 0.45, unknown: 1 } as const;

/** File share at which the file signal saturates (30% of events are uploads = max). */
export const FILE_SHARE_SATURATION = 0.3;
/** Input share below this is normal chat back-and-forth and adds nothing. */
export const INPUT_SHARE_BASELINE = 0.5;
/** Share of the tenant's users at which reach saturates. */
export const REACH_SATURATION = 0.5;

/** Recency: full signal if seen within the first window, half within the second. */
export const RECENCY_WINDOWS_DAYS = { full: 7, half: 30 } as const;

/** Domain heuristics. Each hit adds its points; the signal is capped at 1. */
export const RISKY_TLDS = ['xyz', 'top', 'click', 'site', 'online', 'live', 'icu', 'buzz', 'tk', 'ml', 'gq', 'cf'];
export const BAIT_KEYWORDS = ['free', 'unlimited', 'cheap', 'crack', 'unblocked', 'nolimit', 'jailbreak'];
export const HEURISTIC_POINTS = { riskyTld: 0.5, baitKeyword: 0.5, manyHyphens: 0.25, digits: 0.25 } as const;

/** Score → level. A score at or above a threshold gets that level. */
export const RISK_THRESHOLDS = { medium: 35, high: 55 } as const;
