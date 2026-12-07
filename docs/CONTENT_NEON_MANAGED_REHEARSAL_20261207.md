# CONTENT isolated managed Neon checkpoint — 7 Dec 2026

- Only the approved isolated CONTENT DEV target was touched; no production, SELL, DEMAND, or BCI production resources were changed.
- Applied and independently read back the 19 existing hosted job/reader policies and the reviewed-job campaign trigger. The checked role logins remain off.
- Applied seven owner/workspace-scoped draft policies with its own NOLOGIN identity. Verified draft reservation, insertion, receipt linking and denial for an unrelated synthetic identity.
- Replayed captured synthetic Gemini content as scoped database roles: job queued, completed, all seven layers visible to its owner, and an unrelated identity denied. The fixture and temporary role switch privileges were rolled back and zero credit rows were left. This was SQL against hosted Neon, not web sign-in, browser export or a fresh provider call.
- Hosted app acceptance is pending. Managed Auth provisioning and disabling public registration are separate controls in the currently documented API. Do not enable a public enrollment window just to run a test. A private rehearsal must run end to end before the domain change or real-record import.
