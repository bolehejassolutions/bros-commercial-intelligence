# CONTENT session-renewal release gate
Status: HOLD. This branch is a CI-only review branch; Git deployment is disabled.
The owner release branch and current deployments are not updated by this change.

## Protected rehearsal
- Use an isolated target with synthetic data and isolated credentials. Use a single
  exact origin and callback per target. Do not use the production credentials,
  callback allowlist or custom-domain alias for the rehearsal.
- Exercise workspace, OAuth callback and workspace API through the deployment
  entry point. Reload after expiry, confirm the owner remains signed in and the
  server reports no cookie-write errors, then test sign-out and an excluded identity.
- Record release commit, runtime version, test origin and test results. A green
  build alone is not hosted acceptance.

## Recovery gate
- Capture the current deployment and custom-domain mapping before any cutover.
  A READY artifact alone does not prove that workspace, callback and API work
  at the intended origin.
- Establish a known-good fallback compatible with the exact supported routes
  and origin. Rehearse restoring its alias in a protected isolated project.
  Test workspace, sign-in, API and export round-trip after the restore.
- Confirm rollout and fallback IDs, ownership, permissions and domain mapping
  before changing any live alias. Do not assume Instant Rollback eligibility,
  switch to a stale DNS address, or use the standalone-mode artifact as fallback.
- Deployment owner approval of the exact candidate is required before promotion.
