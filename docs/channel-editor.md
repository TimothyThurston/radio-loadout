# PGM-005-B — Standalone channel and configuration editor

Acceptance contract established before implementation under Master Project
Development Plan Revision 4.0 on main at a630fe741f29179f0c4b8013c4a3c65255e80f15
after #35. This extends the [local programming simulation](programming-workflow.md)
for the fictional RL-SIM-01. No hardware qualification is implied.

## Acceptance criteria

1. **B1 — Isolation and prerequisites.** Keep the separate opt-in, local host
   and peer checks, capture and same-session backup verification. No physical
   APIs, persistence, remote requests, changes to Builder, Atlas or the read-only
   lab. Keep the new development assets out of the wheel.
2. **B2 — Workspace.** Discover, inspect and edit slots 0–127 including empty
   slots. Provide search and occupancy filtering, visible pending changes and
   all six radio settings. Retain drafts across navigation and return from review.
3. **B3 — Typed edits.** Support name, FM/NFM, exact RX and TX Hz, receive-only,
   independent None/CTCSS/DCS tones, power and scan. Reject invalid values,
   preserve DCS leading zeros and inactive TX data, and prevent active TX edits
   on receive-only channels. Explain the synthetic limits.
4. **B4 — Management.** Add, update, copy, move and clear channels. Disallow
   occupied destinations. Make destructive operations deliberate and reversible
   before offline application. Multi-select mode, scan and power edits must show
   the target slots and apply atomically or leave the draft intact.
5. **B5 — Review and preservation.** Coalesce edits to the original baseline.
   Reject no-ops and invalid candidates. Use the existing typed encoder and
   protected-memory checks. Show all effective differences including populated
   and cleared slots in offline, programming and reverse restoration reviews.
6. **B6 — Transaction integrity.** Keep separate approval for offline apply,
   simulated write and restoration, with cancellation, stale-review rejection,
   complete 3,328-byte independent verification and safe termination on faults.
7. **B7 — Regression and acceptance.** Cover boundaries and preservation in
   automated tests. Exercise the editor with keyboard, narrow and desktop layouts
   across Chromium, Firefox and WebKit. Require independent software acceptance
   and passing CI, serial and Atlas workflows for the submitted revision.

Disable the existing development flag and restart to remove access. The editor
requires no migration. Reverting this increment returns to the guided editor.
