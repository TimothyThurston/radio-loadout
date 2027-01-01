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
