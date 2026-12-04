# BROS DEMAND standalone staging

Deploy this directory as its own Next.js root, including source outside the
root so it can reuse the scoped read/report code from this repository. The
project is staging only: no production credentials, domain or cron. Use
standard Vercel Authentication on previews. Build with root dependencies:

- Root directory: apps/demand; include files outside root.
- Install command: cd ../.. && npm install --no-package-lock
- Build command: ../../node_modules/.bin/next build --webpack

Without live settings the Preview only displays its logo and disabled state;
the GET endpoint returns 404 and all write verbs return 405. No users can sign
in before the read configuration is complete. The only data surface accepts
the existing server-pinned ACQ-V3 and ACQ-V4 campaigns in one account, requires a verified operator JWT
and the original active DEMAND membership, and allows only GET to Meta.
Historical pilot/diagnostics, CONTENT, BCI evidence writers, campaign
actions, and payment features are not routed here.

To verify signed-in staging, add only the exact staging host as a Neon Auth
trusted origin and set these Preview variables via approved secret delivery:

- DEMAND_STANDALONE_HOST (exact Vercel staging host, no scheme or path)
- DEMAND_STANDALONE_READS (enabled only after all others are verified)
- BROS_DEMAND_META_TENANT_ID and BROS_DEMAND_META_API_VERSION
- BCI_NEON_DEV_MEMBERSHIP_DATABASE_URL (restricted membership reader only)
- BROS_DEMAND_META_ADS_READ_TOKEN (business-owned Meta ads_read credential)

Never copy generic BCI secrets, a database admin connection, or any Meta
write credential. Do not change the existing domain. After authorized
sign-in, repeat the December 2 and no-data November 30 checks against
Meta before proposing the brief, reversible domain move. For ACQ-V4 compare Dec 4 MYT against the campaign-level Meta report and verify the six pinned ads. Meta purchases are not paid orders.
