# BROS CONTENT: keep account access through the Neon move

**Proposal, not a live change.** Move the CONTENT application data first. Keep the current Supabase sign-in provider and its existing Google/email sign-in paths during the data move. Do not move passwords, password hashes, provider tokens or active sessions into Neon. A provider move would be a separate decision and test.

The live read-only inventory found four accounts with CONTENT records or wallets. Three have confirmed addresses and a linked Google sign-in (two also have email sign-in). One is email-only and unconfirmed. Isolated Neon does not have the Managed Auth user store required by the old materializer. Existing isolated CONTENT memberships are not evidence of real-account access.

## Decision update: BOLEHEJAS only

Dan clarified that BOLEHEJAS is the only account in use and requested no multi-account migration. The earlier database-wide inventory counts are records, not customers, and are outside this workstream. Leave all other accounts, balances and content untouched.

Read-only verification for the exact verified BOLEHEJAS Google identity: no campaigns, items, scenes, projects or open generation jobs; seven core business profile fields empty. There is no content dataset to carry over. The live account's wallet shows five credits and internal unmetered handling; leave it as-is. Do not duplicate a live wallet or import the global ledger. Start a clean private Neon workspace with the same existing Google sign-in and leave Supabase live. Keep preview credits and any provider-usage controls separate. The protected preview roles have expired; opening a fresh production-data route, making temporary access persistent, or starting metered generation is not part of this test.

Critical acceptance remaining is a **fresh, end-to-end no-added-spend generation** through the candidate, not replay of the previously captured synthetic output. If fresh no-spend generation is unavailable, retain the Supabase live service and report that exact blocker. Do not build a multi-customer import or request unrelated customer information.

## Bind by identity, not email

At a future approved cutover, use network-backed server verification with the pinned CONTENT Auth issuer. Match the immutable issuer + account subject to exactly one reviewed destination binding. Check independent active CONTENT membership in the same tenant on read and write, with deny-by-default behavior. Never auto-provision a mapping or merge accounts based on the same email. Keep unauthenticated, anonymous, unconfirmed, revoked and ambiguous identities outside the candidate. Preserve an unconfirmed account's data and wallet for normal verification/recovery; do not delete or silently activate it.

The same authenticated account must see the same workspace, campaigns and opening balance regardless of whether it uses an existing linked Google or email method. Another identity must not see any of them. Rollback should leave the existing sign-in provider and Supabase app available.

## Tests and limits

    node --test tests/neon-content-identity-continuity-rehearsal.test.mjs

The helper is unmounted and synthetic-only. Its callback inputs represent server verification and an authoritative database read; they are not a live account migration or browser acceptance. Before release, separately verify real server integration, membership grants, both supported login paths, revocation, data/credit readback, and normal account recovery. Request explicit approval for any actual access grant or release; the two-job credit refund authorization is already spent and unrelated.
