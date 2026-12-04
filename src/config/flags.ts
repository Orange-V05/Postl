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
  /**
   * M2 first run (specs 018, 019): the live voice profile preview in the Your Voice form and the
   * signature words on the voice card. Off by default until qa-user and the reviewer pass it.
   */
  firstRun: readFlag(import.meta.env.VITE_FLAG_FIRST_RUN, false),
};

export type FlagName = keyof typeof flags;
