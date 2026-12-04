/**
 * Frontend feature flags (COMPANY.md "Feature flags"). Each flag reads VITE_FLAG_<NAME> and has a
 * default in code: off while the feature is built, switched on in code once qa-user and the
 * reviewer pass it, and removed once the feature has been on in production for a milestone.
 *
 * A flag that is off by default turns on only for the exact value "true"; a flag that is on by
 * default turns off only for the exact value "false".
 *
 * Components read `flags.<name>` while rendering (not at import), so tests can set it directly.
 */
export function readFlag(value: string | undefined, defaultOn: boolean): boolean {
  return defaultOn ? value !== 'false' : value === 'true';
}

export const flags = {
  /** Spec 012: the "Your data" page (export and delete my account). On by default since QA passed. */
  dataControls: readFlag(import.meta.env.VITE_FLAG_DATA_CONTROLS, true),
  /**
   * Spec 022: the Campaign tab and the studio's Campaign picker. Off by default, and off is the
   * intended state (it is not switched on after QA); removed when the weekly plan replaces campaigns.
   */
  campaigns: readFlag(import.meta.env.VITE_FLAG_CAMPAIGNS, false),
};

export type FlagName = keyof typeof flags;
