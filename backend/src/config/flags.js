import { env } from './env.js';

/**
 * Backend feature flags (COMPANY.md "Feature flags"). Each flag is read from FLAG_<NAME> in the
 * environment and has its default in env.js (off while built). A flag is switched on in code once qa-user and the
 * reviewer pass the feature, and removed once the feature has been on for a milestone.
 *
 * Routes read the flag on every request (not at import), so tests can switch it with setFlag().
 */
export const flags = {
  // Spec 012: GET /api/account/export and POST /api/account/delete.
  dataControls: Boolean(env.FLAG_DATA_CONTROLS),
};

export function isFlagEnabled(name) {
  return flags[name] === true;
}

/** Tests only: force a flag on or off for this process. */
export function setFlag(name, value) {
  if (!(name in flags)) throw new Error(`Unknown feature flag: ${name}`);
  flags[name] = Boolean(value);
}
