# PGM-001 • Programming safety architecture

**P0 · Accepted with R1 · development simulator only**

[Independent acceptance and merge evidence](https://github.com/TimothyThurston/radio-loadout/pull/27)
covers the preflight milestone. The subsequent [PGM-002 simulator](simulated-programming.md)
uses separate write consent. The dry-run API remains non-executable.

Implementation owner: programming development. Acceptance owner: independent reviewer.
Baseline: [main after #25](https://github.com/TimothyThurston/radio-loadout/commit/0e8449fdc188c24cf582af174570f0a03c1d92df)
with green [CI](https://github.com/TimothyThurston/radio-loadout/actions/runs/52988973276)
and [Atlas](https://github.com/TimothyThurston/radio-loadout/actions/runs/52988973311).
Scope follows Master Project Development Plan 4.0 §§12, 17, 20 and 22.

## Acceptance contract (before implementation)

| ID | Required evidence |
| --- | --- |
| A1 · Isolation | Only RL-SIM-01 programming **preflight** can pass. Reject unknown operations, drivers and unsupported targets. No new transport method, radio I/O, simulated write, readback, recovery, programming UI, production route or shipped module. Connected program, verify and recover stay unsupported. |
| A2 · Exact target | Require a successful local capture on the same idle open controller and verified identity. Match manufacturer, model, type, firmware, revision, region presence/value, driver and interface/image versions. Reject imports, lookalikes, disconnect/reconnect and intervening exchanges even with identical values. |
| A3 · Preservation | Validate a supplied original backup against the preserved capture including metadata, SHA-256 and bytes. Reject missing, damaged or unrelated backups. Reproduce the changed working image from approved typed edits and compare every byte. Reject raw replacements, no-ops and unreproducible candidates. Verify protected header, reserved ranges, opaque bits, untouched fields and derived integrity data. Preserve the original, working copy and backup on every outcome. |
| A4 · Separate authorization | Present an immutable review of the exact operation, target, original, working image, candidate, changes and revision. Require a distinct explicit programming decision. Offline approval, truthy answers, copied or foreign grants and replay must fail. A successful single use yields only a non-executable preflight result. |
| A5 · Freshness | Recheck ownership across asynchronous work and at final consumption. Reject cancellation, supersession, pending mutations/drafts, reset, replacement, recapture, clear and same-byte revision changes. Exercise delayed, overlapping and reentrant decisions. No stale decision may authorize a newer review. |
| A6 · Fail closed | Report stable phase and reason, zero I/O and no automatic retry or recovery. Reject callback errors and invalid inputs without leaking images or exception details. Document the stop condition for any future uncertain outcome. |
| A7 · Regression and exit | Add automated success, rejection and preservation tests with independent expected bytes. Run the repository suites and verify both CI workflows including Builder, Atlas and packaging on the reviewed head. Require a separate independent acceptance decision against A1–A7. CI alone cannot close this milestone. |

Dependencies are the simulation transport and driver registry, capture and backup lifecycle,
[decoder](configuration-decoding.md) and [offline encoder](configuration-encoding.md).
Rollback removes this scoped change while retaining all five baseline layers and file formats.
Keep simulated programming, readback, restoration, physical work and PGM-002 outside this change.

## PGM-001-R1 · Capture ownership

The [independent audit of #26](https://github.com/TimothyThurston/radio-loadout/pull/26)
withheld acceptance at [3b838fb](https://github.com/TimothyThurston/radio-loadout/commit/3b838fbd9db110435005f7b7a1f00d974c66fbb0).
F1 showed that a second operation could reuse a verified identity in the first
completion callback. The workspace could then commit the first image against
the second read. This correction retains the original A1–A7 contract above.

The controller creates one immutable read record before capture preparation.
The driver forwards that record with the identity and private image bytes.
After successful preparation, the controller marks the record current before
notifying observers. At commit, the workspace requires the original record to
still be current on that controller, alongside the open, idle and identity
checks. An intervening action retires the record even if cancelled. Only
simulator records can qualify for preflight. Read records stay in memory.

The F1 regression tests cover synchronous and queued replacement operations,
a cancelled action, an unbranded test port and reuse after commit. Rejection
must leave the previous revision, backup and working bytes intact. A fresh
capture and new edit can start another review. Record the renewed independent
decision and CI evidence in the corrective pull request before closing PGM-001.
Rollback of this fix reopens F1 and blocks further programming work.

## Trust boundaries and lifecycle

1. **Transport.** The byte helpers own connection and read cleanup. The mock picker and
   simulator inject framed replies over a readable stream. A locally created simulator
   port and a successful configuration read give the controller a unique in-memory
   read record. Starting another exchange or disconnecting retires it immediately.
   No picker, probe or exchange runs during preflight.
2. **Driver.** The universal interface still rejects reserved connected operations
   before controller access. Preflight pins the built-in lab registry and driver
   objects, requires unambiguous selection and independently pins simulation policy
   v1 to Radio Loadout Simulation / RL-SIM-01 / Virtual analog handheld / SIM-1.0 /
   SIM-A / no region, interface 1 and image 1. A second driver with the same
   advertised tuple cannot substitute. The simulated identity has no physical
   serial number. A future hardware design needs its own target evidence.
3. **Image workspace.** Capture binds the private original and working buffers
   to that exact read. The workspace records the frozen change sets that actually
   changed bytes through approved offline encoding. Reset starts at the original.
   Raw replacement breaks this history even if the bytes happen to match. Import
   still supports offline editing. None of this provenance travels in a file.
4. **Backup and codec.** Preflight copies and verifies the supplied original
   [.rlimage](device-image-format.md) container, including its canonical metadata,
   exact payload and stored digest. SHA-256 detects corruption. It establishes
   neither authenticity nor durable storage. A user still needs a separate saved
   copy. Replay starts from the original. For each edit the existing decoder
   validates the image, the encoder confines changes to the requested fields,
   and a second decode checks expected settings and every memory. The replay must
   equal the entire private working snapshot before they can share a digest.
5. **Authorization.** A workspace has one current proposal. Preparing another,
   even an unsuccessful one, supersedes the old one. A generation check retires
   reviews when a mutation starts or a draft is prepared/discarded, including
   when the prior bytes later return. Each async stage checks ownership before
   advancing. The final check and grant consumption are synchronous.

### V1 memory policy

Offsets are zero-based and inclusive. Any expansion requires explicit policy review.
The independent ceiling below intersects with the narrower encoder policy for each edit.

| Offsets | Rule |
| --- | --- |
| 0–127, 134–191, 3264–3323 | Preserve every bit, including identity, padding and unknown bytes. |
| 128–133 | Only the six validated setting indexes named in approved edits. |
| 192–3263 | 128 records of 24 bytes. Relative 0 selects mode/occupancy. In byte 1 only bits 0 and 1 can change. Bytes 2–21 hold typed frequencies, tones and name. Preserve 22–23. Clearing changes only occupancy. Receive-only population follows the encoder's deterministic inactive-field rules. |
| 3324–3327 | Only the exact derived checksum reproduced by replay and verified by decoding. |

### Test-only interface

The module lives under `tests/js/serial-lab` outside the development HTTP allowlist.

- `prepareProgramming(workspace, controller, "program", backupBytes)` returns a
  frozen review with exact target metadata, image revision, original and candidate
  digests, changed-byte count and ordered change sets. No user-supplied candidate
  or target description is authoritative.
- `authorizeProgramming(workspace, review, confirm)` claims that review once.
  An explicit decision must return the result of the prompt's own
  `authorizeProgramming()` method. It yields an opaque local grant. Offline
  `approve()` tokens cannot cross this boundary. This contract tests intent
  separation. A future UI must present the review and obtain informed consent.
- `consumeProgramming(workspace, controller, grant)` spends a matching grant
  even on target or freshness failure. Success returns only a frozen
  `preflight-only` receipt. There is no dispatch hook.
- `cancelProgramming(workspace)` retires pending preparation, review or grant.
  Invalidation is event-based. No approval survives reload.

### Failure and review procedure

Failures use `ProgrammingSafetyError` with `phase` and `code`. Target and backup
failures require a matching capture and original. Memory failures require inspection
and a clean edit history. Prepare, authorize and consume failures require fresh
review. A foreign token cannot cancel a newer owner's decision. No raw bytes, prompt
exception or device data enter error reports. The preflight never performs I/O,
retries or restores. Any future uncertain device outcome must stop, preserve
the original and evidence, report uncertainty, and require independent verification
and a separate explicit recovery decision. No success may be inferred from dispatch.

Run `node --test tests/js/test_programming_safety.mjs` on Node 24 and
`python -m pytest tests/test_serial_lab.py`. Inspect the test's independent
checksum and expected byte positions, the absence of exchanges after capture,
and the rejection matrix. Compare the changes against the original
[acceptance commit](https://github.com/TimothyThurston/radio-loadout/commit/e183222da79a6eb148b31e1a136108e29dcd2e9a).
Record the reviewed commit, both workflow results and an independent A1–A7
decision in the pull request. Keep the milestone open until all pass.
