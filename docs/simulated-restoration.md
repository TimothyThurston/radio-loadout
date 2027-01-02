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

## Running a full transaction

Use Node 24 in a source checkout. Run the following example with
`node --input-type=module` on standard input. It uses scripted approvals
inside the development [harness](../tests/js/serial-lab/simulated-programming.mjs).
For an interactive exercise, use the separate [development simulator](programming-workflow.md).
Production and the read-only serial lab have no programming controls.

```js
import assert from "node:assert/strict";
import { openProgrammingSimulation } from "./tests/js/serial-lab/simulated-programming.mjs";

const lab = await openProgrammingSimulation();
try {
    await lab.capture();
    const original = await lab.original();
    const backup = await lab.exportBackup();
    const draft = await lab.prepareEncoding({
        version: 1, operations: [{ op: "setting", id: "squelch", value: 7 }],
    });
    await lab.applyEncoding(draft, d => d.approve());
    const write = await lab.review(backup);
    const grant = await lab.authorize(write, d => d.authorizeSimulatedWrite());
    const written = await lab.execute(grant);
    assert.ok(written.verified);

    const reversal = await lab.reviewRestore(backup, "fragmented");
    assert.equal(reversal.currentDigest, written.candidateDigest);
    assert.equal(reversal.candidateDigest, original.originalDigest);
    const consent = await lab.authorize(reversal, d => d.authorizeSimulatedRestore());
    const result = await lab.restore(consent);
    assert.ok(result.verified);
    assert.equal(result.compared, 3328);
    assert.deepEqual(await lab.exportBackup(), backup);
    assert.ok(await lab.capture(d => d.approve()));
    assert.deepEqual((await lab.original()).bytes, original.bytes);
    console.log(result.status, result.attempted, result.compared);
} finally {
    await lab.disconnect();
}
```

Run `node --test tests/js/test_programming_safety.mjs tests/js/test_simulated_programming.mjs tests/js/test_simulated_restoration.mjs`
for the programming regression suite. The full journey test first programs a
custom baseline, captures it and then performs a second edit. The restored
image must retain that first customization. A factory reset would fail.

## Restoration rules

1. Save the original backup before writing. A successful write leaves a
   private record tied to its exact readback and workspace revision. Request
   restoration **before** starting another capture or edit. Even a declined
   replacement, discarded draft or disconnected session retires eligibility.
2. The backup supplies evidence only. The gate copies it before awaiting
   validation, checks it against the captured original, checks protected bits
   and replays the approved typed changes. The replay must reproduce the
   verified programmed image and digest. Integrity alone cannot establish
   provenance. Neither a file nor a receipt can reopen a session.
3. Review the target, revision, scenario, reverted edits and byte count.
   `currentDigest` identifies the programmed image and `candidateDigest`
   identifies the original destination using the capture metadata. A later
   recapture may have a new timestamp. Compare its payload bytes.
4. Only `authorizeSimulatedRestore()` can approve the reversal. Use its
   resulting grant with `restore()` once. A newer review or cancellation
   retires an earlier decision. The runner checks live storage against the
   programmed bytes and reverses only their differences from the original.
   It then re-identifies, reads through the framed driver, decodes and compares
   the entire device image. The offline working copy remains the edited image
   until explicit replacement. Capture again before programming again.

## Stop rules and evidence

The [PGM-002 fault matrix](simulated-programming.md#fault-matrix-and-stop-rules)
also applies to restoration. Set the scenario on `reviewRestore`. Inspect
`lab.inspect().lastWrite` for the most recent programming receipt and
`lab.inspect().last` for the latest transaction. The restore receipt includes
the operation, phase, reason, both image digests and byte counts. Keep these
local. Admission errors happen before mutation and leave receipts intact.

| Outcome | What to do |
| --- | --- |
| Unchanged | A pre-write interruption spends consent. Review and explicitly authorize again if still eligible. A baseline mismatch retires eligibility. |
| Verified | All 3,328 bytes matched the preserved original. Keep the backup and receipts. Recapture to start a new workflow. |
| Uncertain | Stop. Preserve receipts, backup, working image and inspection copy. The session closes even if storage happens to match. There is no reconnect, retry, automatic restoration or physical recovery path. |
