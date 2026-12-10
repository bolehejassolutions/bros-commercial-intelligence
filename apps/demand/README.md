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

### Optional direct Google Analytics 4 (Preview only)

This adapter is off by default. It calls only GA4 Data API property
`554239455`, for sessions and engaged sessions, filtered by exact
`utm_campaign=bros-sell-acq-v3` or `bros-sell-acq-v4` and
`utm_medium=paid_social`. No account, property, metric, or UTM is caller-selectable
beyond the two named campaign views. No user/event-level or revenue data is read.

In the existing BOLEHEJAS Google Cloud project, enable Analytics Data API, IAM
Credentials API and Security Token Service. Enable Vercel's team OIDC on
`bros-demand` if not already enabled. In a dedicated Google Workload Identity
pool, create an OIDC provider with issuer
`https://oidc.vercel.com/bolehejassolutions-8492`, allowed audience
`https://vercel.com/bolehejassolutions-8492`, and subject mapping
`google.subject=assertion.sub`. Set the provider condition to:
`assertion.sub == 'owner:bolehejassolutions-8492:project:bros-demand:environment:preview'`.
Bind only that exact pool principal subject to `roles/iam.workloadIdentityUser`
on the dedicated `demand-ga4-reader` service account, not to the project. Grant
the same service account **Viewer on property 554239455 only** in GA4.
No project role is needed for the service account, and no JSON key is created.

Set three non-secret values in the standalone Vercel **Preview** environment only:
- `DEMAND_GA4_WIF_AUDIENCE`: canonical resource
  `//iam.googleapis.com/projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>`
- `DEMAND_GA4_SERVICE_ACCOUNT`: `demand-ga4-reader@<project-id>.iam.gserviceaccount.com`
- `DEMAND_GA4_READS=enabled` only once the above scope is verified.

Redeploy Preview. Compare BROS SELL GA4 Traffic acquisition for Dec 4,
same property, manual campaign and medium, against the dashboard. Do not use
Meta landing-page views as a substitute; keep GA4 privacy-thresholded data,
missing rows, reporting timezone mismatch, and a true zero distinct. To turn
off GA4 reads, unset the feature flag and redeploy. Meta reporting is unaffected.

An optional custom-domain release is separately gated and off by default.
See [custom-domain release checklist](operations/custom-domain-release.md).

### PAUSED campaign creator integration

The existing operator creator is available only on the exact configured
standalone Preview host when `DEMAND_STANDALONE_PAUSED_PREVIEW=enabled`.
Set neither that flag nor write approval for a build-only Preview. Production
and other hosts return 404 for this route. No existing BCI route changes scope.

A real acceptance run also needs a reviewed restricted development ledger,
verified creative-to-plan binding, a dedicated Meta management connection, and
the existing exact-plan approval. Do not repurpose the reporting token. The
standalone write flag and existing live-acceptance flag must both be explicitly
enabled for the approved account and plan. Readiness and a successful build do
not establish permission to create a real object. Activation is not implemented.

Standalone creator proof: leave the write flags off until the approved CONTENT
source is available and the exact Meta account image and ad copy are verified.
The trusted reviewer must sign one short-lived binding with the separate
Ed25519 review key. Only the public key and signed receipt belong in the
protected Preview configuration, never the signing key or the original files in
Git. The signature binds tenant, account, exact plan digest (including copy),
image hash, immutable asset/version, original SHA-256, approval evidence and
expiry. Every protected action re-admits the original against current CONTENT
membership and approval. A valid review receipt alone cannot create anything.
