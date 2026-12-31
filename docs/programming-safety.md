# PGM-001 • Programming safety architecture

**P0 · Doing · development simulator only**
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
