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

## Try the simulator

Use a development source checkout with the project installed in editable mode
(`python -m pip install -e ".[dev]"`). In PowerShell run

```powershell
$env:RADIO_LOADOUT_PROGRAMMING_SIM = "1"
python -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --port 8000 --no-proxy-headers
```

In a POSIX shell prefix the same Python command with
`RADIO_LOADOUT_PROGRAMMING_SIM=1`. Open
[the programmer](http://127.0.0.1:8000/dev/programming) in a modern browser
on this computer. Keep the server on loopback. The normal application, installed
wheel and read-only [serial lab](driver-development.md#local-serial-connection-lab)
do not provide this page. The two development flags are independent.

1. **Connect simulator** opens a fresh, in-memory virtual handheld.
   **Read radio** captures its original 3,328-byte configuration.
2. **Download backup** saves a local `.rlimage` file including metadata. Select
   that file under **Reopen saved backup**. The page checks its size and every
   byte, including capture metadata. This checks a readable copy at that moment.
   Retaining the file is up to you. Only use synthetic files.
3. Change **Squelch** from 3 to 7 or edit a channel. The
   [channel editor](channel-editor.md) supports all 128 memory slots, independent
   RX and TX settings, channel management, bulk edits and six global settings.
   **Review edits** shows decoded differences. Go back to revise them or
   **Apply to working copy** to lock in this draft. To discard an applied
   draft, disconnect and start over.
4. Select the programming scenario and review the target, changes and image
   fingerprints. Check the acknowledgment and authorize a simulated write.
   **Cancel** retires the review. A successful receipt requires an independent
   read matching all 3,328 bytes, including protected areas and check bytes.
5. After verified programming, review the reversed changes, acknowledge and
   authorize restoration separately. The verified file is the only restore
   source. Check the new readback receipt. Disconnect or reload to clear the
   session. Downloaded files remain on disk.

### Fault exercises

Normal and fragmented reads should verify. Interrupting before the first write
reports no mutation. An interruption during writing, lost acknowledgment or
valid but different readback leaves the outcome uncertain. The page ends the
session in either failure case. Record the phase, result and byte counts before
leaving. The unchanged backup remains downloadable. **New session** creates
a fresh start and cannot recover a previous device. The same rules apply to
restoration. No device permission, radio or cable is required.

### Verification

Run `python -m pytest -q tests/test_serial_lab.py`, `npm run test:js` and
[the serial browser suite](browser-tests.md#serial-lab-browser-checks).
The guided journeys use local downloads, compare backup bytes, exercise
cancellation, failure and keyboard controls, and check for unexpected requests
and native device access. Browser emulation cannot establish compatibility
with a real phone or radio. The packaging smoke check requires the development
assets in the source distribution and checks the wheel independently.
