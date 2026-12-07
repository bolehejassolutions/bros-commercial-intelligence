# Standalone DEMAND custom-domain release: stop/go checklist

This branch is a candidate, not a cutover. The existing domain, deployed BCI
application, and signed-in DEMAND Preview are not changed. Default release
mode fails closed. No Preview credentials may be used as a production fallback.

## Before the switch

1. Record the exact current domain alias project, deployment, redirect state
   and certificate. Retain the old deployment and working operator link.
   Verify the recorded source immediately before touching the alias; do not touch DNS,
   BCI's other domains, its auth settings, the Meta campaign, or payment routing.
2. On **bros-demand** only, set Vercel Authentication to **All Deployments**.
   Verify that anonymous preflight requests are challenged and there are no
   public exceptions or bypass links for the candidate. Do not purchase add-ons.
3. Provision a dedicated Neon release Auth branch and database
   `bros_demand_release` in Singapore. Verify the release Auth issuer and
   restricted direct-login role independently of DEV. Allow only the exact
   canonical origin for release Auth. Apply `release-membership.sql` only after
   a dry run in that dedicated database; provision one verified operator grant
   and configure the role password via the provider, never in migrations.
4. On standalone **Production** only, add the following environment variables,
   with credentials and tenant binding as Vercel Secrets. Make sure the newly
   issued Meta credential has `ads_read` only and can see the pinned account.
   Do not export, rotate or reuse the current application's sensitive keys.

   - `DEMAND_RELEASE_AUTH_BASE`: trusted Neon Auth endpoint for `bros_demand_release`.
   - `DEMAND_RELEASE_MEMBERSHIP_DATABASE_URL`: same release endpoint/database,
     direct connection as `demand_release_membership_reader`.
   - `DEMAND_RELEASE_META_TENANT_ID`: approved tenant bound to the operator grant.
   - `DEMAND_RELEASE_META_API_VERSION`: explicit, verified Graph API version.
   - `DEMAND_RELEASE_META_ADS_READ_TOKEN`: release-specific Meta read credential.
   - `DEMAND_RELEASE_READS=enabled`: only after all checks above pass.

5. For a protected pre-cutover rehearsal, use a one-deployment override of DEMAND_RELEASE_HOST_MODE=canary in an unpromoted production build, with Vercel Authentication on All Deployments. Trust only that build's unique Vercel origin in release Auth for the rehearsal. The canary rejects the canonical hostname and every other alias. Do not add a shared link, promote the canary, or use a Preview secret. Remove the temporary Auth origin before the regular release.
6. Build the exact release commit without the canary override as an unpromoted production deployment (no
   automatic domain assignment). Confirm the app denies reads on generated
   Vercel aliases. Reconfirm the current private Preview continues to load
   while preparing the switch. GA4 stays Preview-only.

## Protected operator canary after approved switch

Reassociate only `brosdemand.bolehejas.com` to the standalone project using
the supported same-team domain move. Verify the alias points to the intended
release deployment and anonymous requests are still challenged. Immediately
verify owner sign-in, active DEMAND membership, and ACQ-V3 and ACQ-V4 reports
for known non-empty and empty dates. Compare campaign totals to an independent
Meta read. No write routes or payment operations may be present.

## Rollback

If alias, access gate, sign-in, report, or campaign scope is wrong, do not
debug against the live hostname. Move the exact alias back to its recorded
source project and deployment; verify signed-in reporting there. Preserve
both deployment IDs and disable the candidate release flag before retrying.
A Vercel deployment rollback alone does not necessarily move a domain back
to its prior project. Keep Preview and production credentials separate.
