# PGM-003 · Simulated restoration and full workflow

**P0 · Development only · RL-SIM-01**

The implementation owner is programming development. A separate reviewer owns
acceptance. Master Project Development Plan Revision 4.0 §§12, 17, 20 and 22
place this milestone after [simulated programming and readback](simulated-programming.md).
Baseline [14f1df4](https://github.com/TimothyThurston/radio-loadout/commit/14f1df4ef81e32f3b8472fe27f24e6ecc7561a15)
passed [CI](https://github.com/TimothyThurston/radio-loadout/actions/runs/53191548618)
and [Atlas](https://github.com/TimothyThurston/radio-loadout/actions/runs/53191548612).

## Acceptance contract before implementation

| ID | Required evidence |
| --- | --- |
| C1 · Isolation and eligibility | Only the private RL-SIM-01 harness can restore, and only after a verified write in that same open session. Require the exact current readback and workspace revision. No restore after uncertainty, on a new fixture, after recapture or from an arbitrary image. No changes to hardware, transport, ordinary driver, browser controls or shipped assets. |
| C2 · Original and preservation | Validate a supplied original backup against the preserved capture including metadata, SHA-256 and every byte. Reject missing, damaged, re-sealed but different and unrelated images. Reverse only the verified edit differences, including derived check bytes. Recheck the entire live baseline synchronously before mutation. Preserve protected bits, unrelated bytes, offline original, working image and backup. |
| C3 · Separate consent | Freeze a restoration review identifying the operation, target, revision, current and destination digests, changed count and scenario. Require distinct, explicit single-use restore consent. Reject offline, write, foreign, stale, superseded, copied, cancelled, concurrent and replayed decisions. No callback or await between final checks and mutation. |
| C4 · Independent verification | Require fresh identification and framed readback, full validation and decode, and comparison of all 3,328 bytes against the captured original. Acknowledgement alone cannot establish success. Verify normal and fragmented replies and independently recapture restored storage. |
| C5 · Interruption and failure | Test interruption before and during restoration, lost acknowledgement, dropped storage, incorrect identity, corrupt or incomplete data, valid but differing data, invalid decoded content, timeout, disconnect and cancellation. Prove the resulting device contents and stop point independently. |
| C6 · Safe termination | Distinguish unchanged, verified and uncertain restoration with bounded phase, reason and progress. Preserve write and restore evidence. Spend consent on attempt. Close on uncertainty and block further transactions. Never automatically retry or restore. After success require a new capture before programming again. |
| C7 · Full journey and exit | Exercise capture, backup, decode, approved edit, programming, independent readback, explicit restoration, verification and recapture, including a non-factory baseline. Rerun prior safety and programming controls, repository suites, isolation and Builder/Atlas checks. Record both CI workflows and an independent decision for the exact reviewed commit. |

The simulator can prove reversal of a known verified transaction. It cannot
resolve an unknown device state. Physical work, first-radio selection and
protocol qualification remain separate. Rollback removes this increment while
retaining PGM-002, its stop rules and the v1 backup format.
