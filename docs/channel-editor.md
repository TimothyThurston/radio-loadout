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

## Using the editor

Follow the [local startup and backup instructions](programming-workflow.md#try-the-simulator).
After you reopen the exact backup, the editor starts with the three populated
slots. Switch **Show** to **All slots**, **Empty** or **Changed** to find
other memories. Pages contain eight slots. Search within the current filter by
name or frequency, or use `#127` for an exact slot. Slot numbers start at zero.

- **Add channel** lets you choose an empty slot. You can also use **Add** on an
  empty row. New channels start in receive-only mode. Choose **Enable TX** and
  specify a separate TX frequency for simplex or split operation. Set TX equal
  to RX for simplex. Check tone and power before saving.
- **Edit** opens one channel. **Save to draft** stages the changes in memory.
  **Cancel** or Escape discards the open dialog. Edits survive paging, filtering
  and a return from offline review. Reloading or disconnecting clears the draft.
- **Manage** copies or moves active channel fields to an empty destination.
  **Move** and **Clear** remove the source from the draft. Clearing changes the
  occupancy marker and preserves the other bytes. It does not erase stored data.
  Reserved and inactive data belong to the destination slot.
- Select populated rows and use **Bulk edit** to set a common mode, scan flag
  or power level. Selections survive searches and page changes. The dialog lists
  every target, including hidden rows. If any selected row is receive-only,
  leave power unchanged or remove that row first. The draft only changes when
  the entire batch is valid. Saving an operation clears the selection.
- **Undo channel edit** reverses one saved channel action, including an entire
  batch, before offline application. Change the six radio settings separately.
  Channel undo leaves settings alone. The editor shows the counts of changed
  slots and settings relative to the capture.

### Input limits for this simulator

| Field | Accepted input |
| --- | --- |
| Name | 1–8 printable ASCII characters without outer spaces |
| Mode and scan | FM or NFM, with scan on or off |
| RX and active TX | Whole Hz from 1 through 4294967295 |
| RX and TX tones | None, CTCSS from 50.0 through 300.0 Hz in tenths, or three DCS digits 0–7 such as 023 |
| Power | Low or high on TX-enabled slots |

The Hz range reflects the synthetic image format. This editor does not
validate real radio capabilities, band plans, licensing or operating authority.
Selecting receive-only ignores any pending TX settings in the dialog. The
encoder preserves previously captured inactive tone and power on occupied
slots. New receive-only slots start with inactive None and Low. Enabling TX
from receive-only requires a frequency and starts with None and Low.

### Review and verification

**Review edits** compares the original with the decoded candidate, including
all filtered-out channels. Returning to the original value cancels a pending
change. After offline application, the [authorization and restoration
steps](programming-workflow.md#try-the-simulator) are unchanged. The write
review shows the forward comparison. Restoration shows the reverse comparison.
Each successful operation requires independent readback of the entire image.

Run `node --test tests/js/test_channel_editor.mjs` for the focused draft and
byte-preservation checks. Run `npm run test:serial` for all browser journeys,
including the original read-only lab. See [browser testing](browser-tests.md)
for setup. Only synthetic data is used.
