# PGM-005-A — Standalone programming workflow

Acceptance contract recorded before implementation, following the Master Project
Development Plan, Revision 4.0. Baseline is main at
1749b403c8c32bf0bc5c0e8fc29cd75011dc8184 after #34.
Scope is one synthetic RL-SIM-01 session. Physical qualification remains pending.

## Acceptance criteria

1. **A1 — Isolation.** Require a separate explicit development opt-in and a
   loopback host and peer. Keep the page and its private assets off production,
   staging, the normal app, the original serial lab and public static routes.
   Use the existing simulator only. No port access, hardware commands, external
   services, uploaded files, browser persistence or changes to Builder or Atlas.
2. **A2 — Capture and backup.** Connect and read only on request. Display the
   captured identity and image information. Require downloading and reopening
   an exact copy of this session's original backup before editing. Reject missing,
   altered and unrelated files without losing the original.
3. **A3 — Edit and review.** Use supported decoded values and the existing
   encoder. Reject invalid or unchanged drafts. Show actual before and after
   values for each changed field. Keep the original immutable and distinguish
   applying an offline edit from authorizing a simulated write.
4. **A4 — Programming.** Bind review to target, candidate and scenario. Require
   explicit authorization for this transaction. Cancel or disconnect retires the
   review. Prevent overlapping submissions. Report success only after independent
   full-image readback and byte comparison by the existing programming engine.
5. **A5 — Recovery.** Offer restoration only after verified programming. Review
   the reverse changes against the original backup and require separate restore
   authorization. Verify independent full readback again. Never auto-restore.
6. **A6 — Failure and reset.** Exercise interruptions and readback failure.
   Distinguish unchanged from uncertain state, show structured evidence, retain
   the backup and stop safely. Never retry automatically or reuse an approval
   after cancellation, failure or a new session.
7. **A7 — Usability and verification.** Provide a visibly simulated, keyboard
   operable, responsive journey with status and error feedback. Include browser
   tests at both widths in all three serial CI engines, route isolation and
   packaging checks, passing repository, Atlas and serial workflows, and a
   separate reviewer decision before merge.

Rollback by disabling the opt-in and restarting the development server. There
is no persistent state migration. Software acceptance cannot qualify hardware.
