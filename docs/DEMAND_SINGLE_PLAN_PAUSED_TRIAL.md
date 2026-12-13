# DEMAND: single-plan PAUSED trial handoff

**Status: offline rehearsal only. Do not enable the live Preview execution route or activate a campaign based on this document.**

- The bounded adapter uses DEMAND's own Meta application and the dedicated append-only DEMAND journal. It accepts one frozen owner, workspace, plan hash and append window of at most 24 hours. It requires the normal separate owner execution approval and authoritative creative proof.
- A provider timeout or failed readback leaves an intent in the journal. Reconcile against the exact provider object instead of submitting again. If no exact creative is visible, stay on hold. This adapter cannot use the separate creative retry namespace and exposes no activation, budget update, or delete.
- Live Preview is deliberately unchanged: the adapter is not connected to the hosted route, no writer credentials or roles have been enabled, and the owner-signed JPG v01 review receipt is not execution evidence.

## To rehearse offline

Point `PGLITE_QA_MODULE` to the file URL of the installed local PGlite module. Run:

```sh
node --test tests/meta-paused-campaign.test.mjs
```

The single-plan test uses a disposable on-disk PostgreSQL database, the real campaign service, fixture creative approval and an in-memory Meta transport. It interrupts readback after a simulated creative submit, closes/reopens PostgreSQL, refuses duplicate submission, holds while the creative is not visible, then reconciles through reads and finishes the paused ad. Check that the single-plan test is not reported skipped.

## Before any real test

Obtain independent execution-grade creative evidence for the same JPG/copy/Meta image and exact plan; provision and verify the short-lived writer for that plan only; use the DEMAND credential rather than BCI's; obtain explicit owner approval for creating one PAUSED campaign with its ad set, creative and ad in BOLEHEJAS SOLUTIONS Ads. No publishing or spend. If the reviewed dates or window have expired, prepare a newly dated draft without silently reusing the old proof or approval.

## Separate JPG creative approval verifier (preparation only)

The v01 browser review receipt is intentionally rejected by the new verifier, even with its original valid review key. Future creative evidence needs a distinctly signed payload from a separately trusted approval key. It is valid only for the pinned Preview host, reviewer, workspace, exact plan, Meta account, and original/Meta JPG pair, within its short expiry. The verifier checks exact ICC-only readback again and returns creative eligibility only. It cannot approve campaign creation, activation, or spend. No real issuer/key, hosted route, or writer permission is installed by this change. The existing PNG/exact-byte path remains unchanged.

## Fresh plan registration (engineering only)

The historical JPG review remains expired. A future server-owned creative eligibility registration must contain the exact new plan digest, tenant, reviewer, registration time and expiry (maximum 24 hours); it must not be sourced from client input or a receipt. The distinct receipt must be issued within that registration window, expire within one hour and before the registration expires, and bind the unchanged original/Meta JPG pair. The previous plan digest is explicitly rejected for renewal. This change does not install a registration, issuer, key, writer or hosted execution connection, and does not authorize any action.


## Hosted eligibility readback (not execution)

The standalone Preview action `verify_paused_jpg_eligibility` accepts only a fresh draft; authority comes from the server's `BROS_DEMAND_JPG_FRESH_PLAN_REGISTRATION`, `BROS_DEMAND_JPG_ELIGIBILITY_RECEIPT` and `BROS_DEMAND_JPG_ELIGIBILITY_PUBLIC_KEY`. No values are installed by this change. The eligibility key must differ from the registered review key. After signed same-owner CONTENT/DEMAND admission, the verifier reads one exact Meta JPEG via credential-free bounded CDN GET and reconstructs the original by removing the single ICC marker, requiring both independently pinned SHA-256 digests. This is cryptographic equality to the previously verified original, not a new independent download of the original file. The response is eligibility only; the existing write lock, journal probe-only mode, PNG creative proof, and owner action approval remain unchanged. No issuer or UI button is installed by this change.


## Dedicated writer preflight (read-only)

The standalone `verify_durable_journal_preflight` action accepts only a new exact draft and recomputes its owner-bound hash. The separately gated runtime uses `BROS_DEMAND_DURABLE_JOURNAL_PREFLIGHT`, `BROS_DEMAND_PAUSED_PLAN_WRITER_DATABASE_URL` and `BROS_DEMAND_DURABLE_JOURNAL_REGISTRATION`. No values are installed. The registration pins tenant, principal, planSha256, registeredAt, appendUntil (maximum 24h) and three independently captured policy fingerprints, sorted by policyname. Fingerprints include relation, policy name, permissive mode, roles, command, qual and with_check via the catalog expression in hosted-durable-journal-preflight.ts. Capture them only after separately authorized exact-scope DEV provisioning; do not derive authority from unreviewed live catalog values. The preflight uses the dedicated physical login in BEGIN READ ONLY, checks role/grants/forced RLS/membership, policy fingerprints and unexpected visible rows. It cannot establish durable append/restart acceptance or enable any write. Existing probe, BCI credential and all Meta write locks stay unchanged.


## Offline creative eligibility issuance

The separate issuer is an offline, human-confirmed tool; never import it into a hosted route. Use a private local directory outside the repo with independently approved `registration.json`, `draft.json`, `eligibility-private.pem`, `eligibility-public.pem`, the existing `review-public.pem`, independently retained `original.jpg` and `meta-rendition.jpg`. Do not generate or enroll the real approval key or registration without the authorized owner's decision. Protect the key (0600 on POSIX, private ACL on Windows). Run `node scripts/issue-demand-jpg-eligibility.mjs <private-local-directory>` interactively with Node's TypeScript stripping support. Inspect the complete displayed draft and both actual images; explicitly confirm each review check and type the exact new plan hash. The confirmation expires after five minutes; the receipt expires no later than one hour or the registration expiry. Output is a new, local `eligibility-receipt.json` only, never overwritten or automatically uploaded. The issuer verifies both independent pinned bytes, rejects review-key reuse, recomputes the owner-bound plan, and self-verifies its signature before returning the receipt. This is creative eligibility only; no issuance has been performed with real keys, no approval or deployment configuration is installed, no campaign or journal write is authorized.


## Integrated read-only review and bounded JPG execution contract

The standalone action `review_single_plan_acceptance` recomputes one fresh plan and performs both the hosted JPG eligibility and dedicated journal preflight checks, including reauthorization and final creative expiry verification. Even a pass returns the durable append, owner approval and live lock blockers; it is not an execution token. The offline bounded adapter can now consume the distinct JPG eligibility proof through `verifyJpgEligibilityForPlan` only with DEMAND and single-plan mode. The service rechecks exact account/image/plan, short expiry and all three false authority flags before obtaining provider access and again immediately before the provider callback after durable intent. The existing PNG verifier remains unchanged. Mock provider tests exercise the four PAUSED objects, rejection paths, expiry, and no retry. The hosted standalone route still uses the probe-only service and no physical writer is provisioned. Neither the combined review nor a synthetic test provides live provider or append acceptance.


## Required persistent regression on ordinary CI

The existing Marketing Operator Dry-Run job now installs the pinned public PGlite test package 0.3.14 into its disposable runner temp directory (no application runtime dependency or install script) and sets PGLITE_QA_MODULE before tests. Both PNG and JPG bounded adapters must execute the persistent journal interruption/restart test instead of skipping it. The JPG case uses an explicit synthetic trusted eligibility proof at the service boundary and an offline Meta transport. This establishes adapter behavior against an on-disk PostgreSQL test engine, not a physical Neon login or genuine JPG receipt. The separate original/rendition tests still require the exact independently retained private fixture files; never commit the real images or private signing material to make a test green.

### Managed PostgreSQL admin-only membership for read-only Preview

The server-owned durable-journal registration may optionally pin `previewAdminGrant` as a pair of independently verified grantee and grantor names. Without the pin, any membership still fails. With it, preflight requires exactly one catalog edge: it grants the dedicated writer role to the pinned administrator with ADMIN true, INHERIT false and SET false. An edge granted to the writer, a different administrator or grantor, a usable or additional edge, or a missing edge fails closed. The administrator retains existing grant-management authority; this is not evidence the administrator lacks the ability to change grants in the future. Never install a pin from caller input or use this as execution evidence. No grant/policy changes, new role login, production settings, or write unlock are part of this code change. The existing policy fingerprints, role attributes, scope and forced-RLS checks still apply.

### Dormant protected Preview routing

The standalone route can dispatch stage and reconcile to the bounded JPG adapter, but the new routing is off by default and leaves both the legacy create UI and the read-only verification disabled for writes by default. It requires the exact protected Preview hostname and signed operator session, the existing owner-approved plan digest and creator mode, a separate server-side execution registration for the same plan/tenant/operator (maximum 30 minutes with journal evidence fingerprint), current matching durable-journal registration, and passing live read-only preflight. New stage requests require current, signed JPG eligibility; the adapter rechecks it before provider creation. The journal uses the dedicated writer, never the older probe. There is no creative resubmit or activation/budget mutation in this route. The legacy BCI/Production paths and current deployed access posture are unchanged. No execution environment values, credentials or Meta actions are part of this change. The evidence fingerprint is an operator-controlled registration field, not a claim that the server independently proves a prior append from the hash alone.

Once independent scoped configuration and both read-only gates are valid, the separate review can show an exact-plan PAUSED action. It still returns no creation grant from the review itself. The operator must deliberately confirm one step, and any uncertain outcome holds for reconciliation rather than retrying.
