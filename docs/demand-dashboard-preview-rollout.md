# BROS DEMAND internal dashboard rollout

The approved and protected DEMAND Preview branch provides the operator dashboard
at /internal/demand. The existing /internal/demand-meta-test console remains
available as Diagnostics. The existing custom-domain root, BCI and its production
deployment are unchanged. The dashboard reads only the server-pinned ACQ-V3
campaign; it is not an ACQ-V4 or arbitrary account monitor.

## Acceptance recorded on 4 December 2026 (MYT)

- Signed-in operator selected 2 December 2026 for both dates, changing the end
  date first. Meta campaign totals matched the independent snapshot: RM35.99,
  734 impressions, 560 reach, 22 clicks, 13 link clicks and 1 landing-page view.
  Meta purchase count and CPA were unknown.
- Signed-in operator selected 30 November 2026. Meta returned no campaign row.
  The dashboard displayed Unknown and explained the absence instead of showing 0.
- The dashboard is observation-only. The separate diagnostics console retains its
  old guards and is not the read-only operating surface. No campaign or payment
  actions were performed by these checks.

## Split deployment, not data duplication

1. Give DEMAND its own app entry and protected staging deployment. Use only the
   campaign dashboard, session component and bounded GET report route there.
   Do not publish the BCI app routes, historical campaign pilot, evidence writers,
   CONTENT actions, or the BCI operator cron in that deployment.
2. Keep the shared BCI library and membership/evidence store boundaries intact.
   Configure only a DEMAND read-scoped Meta credential and restricted membership
   connection using deployment-side secret configuration. Do not copy all BCI
   project variables or grant Meta write access. Do not move Neon data.
3. Register only the exact protected DEMAND staging origin with Neon Auth.
   Verify Vercel protection, authenticated membership, Dec 2 readback, empty-range
   behavior, mobile layout and rejection of unauthenticated report reads. Confirm
   the existing BCI UI and its schedule remain unaffected.
4. Once signed-in staging passes, register and test the exact canonical DEMAND
   domain and cut over in a reversible window. Record the current domain binding
   before the change; restore it if protected auth or report acceptance fails.

HitPay, live campaign controls and write privileges are outside this rollout.
