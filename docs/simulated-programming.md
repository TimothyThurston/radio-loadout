# PGM-002 · Simulated programming and readback

**P0 · Development only · RL-SIM-01**
Implementation owner: programming development. Acceptance owner: independent reviewer.
The [PGM-001 acceptance record](https://github.com/TimothyThurston/radio-loadout/pull/27)
covers baseline [014c953](https://github.com/TimothyThurston/radio-loadout/commit/014c95385aaf73279ce26522388f920dae4ac747).
Dependencies include the simulator, framed reader, image workspace, offline codecs
and [programming safety gate](programming-safety.md). Scope follows master plan
Revision 4.0 §§12, 17, 20 and 22.

## Acceptance contract before implementation

| ID | Required evidence |
| --- | --- |
| B1 · Isolation | Only a dedicated development RL-SIM-01 instance can mutate its own private memory. No physical target, new transport write capability, public byte setter, web route, wheel asset or change to the normal lab's read-only driver. |
| B2 · Authorization | Require the PGM-001 capture, original backup, protected-bit checks, typed edit replay and exact reviewed candidate. Show simulated write intent and fault scenario. Require explicit, single-use consent. Reject preflight-only, offline, copied, stale, cancelled, foreign, concurrent and replayed decisions. |
| B3 · Write and preservation | Check the target and baseline again before mutation. Write only differing approved bytes. Preserve every unrelated bit, the original image, working copy and exported backup. Verify a new capture is needed before another transaction. |
| B4 · Independent readback | Report success only after fresh identification and a complete framed configuration read from simulator memory. Validate image integrity and decoded content, then compare all 3,328 bytes with the approved candidate, including untouched and derived bytes. Reject even a checksum-valid mismatch. |
| B5 · Faults | Exercise failure before mutation, interruption after a strict subset of changed bytes, loss of acknowledgement after a full write, readback identity or integrity failure, incomplete response, disconnect and valid but different data. Prove the resulting memory state independently. |
| B6 · Safe termination | Distinguish no change, verified success and uncertain outcome. Give bounded phase, reason, progress and verification evidence. Stop at the first failure. Preserve evidence, retire authorization and block further writes after uncertainty, including across reconnect attempts. Never retry or restore automatically. |
| B7 · Regression and exit | Add independent expected-byte and failure tests. Rerun prior safety and F1 controls, existing repository suites, packaging isolation and Builder/Atlas checks. Record both CI results and an independent decision on the reviewed commit. |

Rollback removes this increment and leaves PGM-001 preflight intact. Recovery
and restoration, hardware qualification, physical writes and PGM-003 are out
of scope. Passing a simulated transaction does not establish radio compatibility.

## Running the transaction

Use Node 24 from a source checkout. The [harness](../tests/js/serial-lab/simulated-programming.mjs)
is also used by the separately enabled [programming simulator](programming-workflow.md).
It remains outside the ordinary serial lab allowlist. The normal driver still
rejects connected programming, readback and recovery operations. No physical
transport or device can be supplied.

Run `node --test tests/js/test_simulated_programming.mjs tests/js/test_programming_safety.mjs`
for the automated matrix. For a single successful exercise, run
`node --input-type=module` with the following script on standard input.
The callbacks are scripted decisions for the fixture only.

```js
import { openProgrammingSimulation } from "./tests/js/serial-lab/simulated-programming.mjs";

const lab = await openProgrammingSimulation();
try {
    await lab.capture();
    const backup = await lab.exportBackup();
    const draft = await lab.prepareEncoding({
        version: 1, operations: [{ op: "setting", id: "squelch", value: 8 }],
    });
    await lab.applyEncoding(draft, decision => decision.approve());
    const review = await lab.review(backup, "normal");
    console.log(review.operation, review.target.model, review.scenario, review.changed);
    const grant = await lab.authorize(review, decision => decision.authorizeSimulatedWrite());
    console.log(await lab.execute(grant));
} finally {
    await lab.disconnect();
}
```

## Transaction boundaries

1. Each session owns one RL-SIM-01 memory array seeded from the virtual
   fixture. The same private device serves the initial capture, independent
   readback and any later explicit recapture. The only mutation routine is
   private. The target, controller and workspace are never handed to the caller.
2. A write review extends the preflight evidence with `simulate-write` and
   the selected scenario. The frozen review includes the exact edit history,
   target, revision, original digest and candidate digest. Consent belongs to
   one session. A dry run cannot spend a write grant or vice versa. Discarding
   a draft, cancelling or changing the evidence invalidates the review.
3. Claim spends the grant and rechecks the live capture. The simulator compares
   the entire original with current storage, then mutates only differing bytes
   in ascending order. There is no asynchronous gap or caller callback between
   those checks and mutation. The deterministic partial fault stops inside
   this loop. While readback is pending, conflicting operations are rejected.
4. Readback uses the existing driver's fresh identification and framed memory
   request through the read-only stream. It decodes the full response, checks
   ownership and compatibility, then compares every byte against the private
   candidate. The verifier never reads the inspection view. A successful
   transaction leaves the offline original and working copy intact. To program
   again, explicitly capture the new baseline with replacement confirmation,
   export its backup, edit and request fresh consent.
5. A failed admission rejects before writing. A transaction receipt records
   the phase, code, planned, attempted, acknowledged and compared byte counts,
   revision and candidate digest. Inspection returns a copy of memory, request
   counters and the latest receipt. Keep these local. A credential or a radio
   image is never included in the receipt.

## Fault matrix and stop rules

Choose the scenario at review time. Execution takes only the grant.

| Scenario | Expected result |
| --- | --- |
| `normal`, `fragmented` | Verified only after matching all 3,328 bytes. |
| `before-write` | Unchanged, zero bytes attempted. A new review and confirmation are required. |
| `partial-write` | First changed byte stored. Stop immediately with zero acknowledged and no readback. |
| `lost-ack` | All changes stored but no acknowledgement. Stop without a readback or retry. |
| `dropped-write` | Simulated acknowledgement despite unchanged memory. The original is valid but differs from the candidate. |
| `reserved-mismatch` | Only the returned copy has an altered reserved byte and recalculated checksum. Full comparison rejects it. |
| `invalid-channel` | A checksum-valid returned copy has an occupied channel with zero receive frequency. Decoding rejects it. |
| `wrong-identity` | Identification fails before a memory request. |
| `bad-checksum`, `truncated`, `disconnect`, `timeout` | Integrity, framing, disconnect or the read deadline stops verification. |

Every unverified outcome after a write attempt is **uncertain**, including
cancellation during readback. The session closes and cannot reconnect, write,
retry or restore. Preserve the receipt, snapshots and separately exported original
for inspection. Opening a new fixture creates a different device and supplies
no recovery evidence. [PGM-003 restoration](simulated-restoration.md) requires
a verified write in the same session, separate consent and a fresh readback.
It cannot reopen an uncertain session. This exercise makes no hardware claim.
