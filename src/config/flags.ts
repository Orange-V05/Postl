/**
 * Frontend feature flags (COMPANY.md "Feature flags"). Each flag reads VITE_FLAG_<NAME> and is off
 * unless the value is exactly "true". A flag is switched on in code once qa-user and the reviewer
 * pass the feature, and removed once the feature has been on in production for a milestone.
 *
 * Components read `flags.<name>` while rendering (not at import), so tests can set it directly.
 */
export const flags = {
  /** Spec 012: the "Your data" page (export and delete my account). */
  dataControls: import.meta.env.VITE_FLAG_DATA_CONTROLS === 'true',
};

export type FlagName = keyof typeof flags;
