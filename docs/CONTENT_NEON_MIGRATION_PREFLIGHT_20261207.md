# CONTENT Neon migration checkpoint, 7 Dec 2026

## Status: HOLD for live cutover; continue synthetic development

The branded private Preview passed hosted desktop/phone and a synthetic generation/readback. The independent browser suite downloaded and verified JSON on PostgreSQL 16 and 18. These are not a real-account migration or a live-release approval.

The read-only live inventory is four profiles and workspaces, two campaigns, 16 content items, 12 scenes, four wallets and 17 credit entries. There are no projects or payment orders in this snapshot. The two open generation jobs are both older than 24 hours. All four wallet balances differ from the corresponding sum of recorded signed movements. This is a reconciliation gap, not evidence of customer-credit loss. The current signup trigger records its initial grant for a newly inserted wallet; do not infer or apply a blanket opening balance to existing wallets. The isolated target contains zero legacy content and has no confirmed production identity links.

## Run the offline check

    node --test tests/neon-content-migration-dry-run.test.mjs

The dry-run helper uses synthetic inputs only, never connects or writes, and returns only counts and issue codes. It does not grant membership or accept raw identity evidence as authentication. It holds missing or ambiguous owner bindings, cross-owner and orphaned content, unreconciled credits, repeat ledger events, and unfinished work. Zero-amount consume events remain history rather than a second charge.

## Acceptance before proposing live migration

1. Use a consistent read-only snapshot and an independently verified source-subject to already provisioned destination membership mapping. No email-only assignment, auto-enrollment, passwords, tokens or public registration.
2. Rehearse the exact tree (workspace, campaign, item, scene), stable legacy IDs, readback, tenant separation and retry/rollback on synthetic data. Confirm relation and row counts before any separately approved live-copy run.
3. Keep ledger history non-spendable. Reconcile the opening credit position per owner, preserve the live balance as evidence, and require approval for any accounting adjustment. Confirm each old job's disposition; never requeue it merely because its row was copied.
4. Compare production login/credits/content functionality with the candidate. Switch routing only after acceptance and an explicit release decision. Keep live Supabase unchanged and available for fallback.
