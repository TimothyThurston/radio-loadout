# PGM-004-D · Synthetic device fixtures and protocol validation

**P0 · Development QA · In-memory simulation only**

Master Project Development Plan Revision 4.0 §§12, 17, 20 and 22.
The [target research](bf-f8hp-pro-target.md), [source review](bf-f8hp-pro-provenance.md)
and [test-only driver contract](device-driver-architecture.md) are on
[main at 0fc707c](https://github.com/TimothyThurston/radio-loadout/commit/0fc707c5097b28218baace6b56e3eee861034689).
Track the [repository](https://github.com/TimothyThurston/radio-loadout/actions/runs/53261185259)
and [Atlas](https://github.com/TimothyThurston/radio-loadout/actions/runs/53261185174)
baseline checks separately from the candidate.

Programming development owns the fixtures and tests. A separate reviewer
evaluates software acceptance. The owner retains all permissions, hardware
selection, bench authorization and release decisions. First-radio gates stay open.

## Acceptance contract before implementation

| ID | Pass condition |
| --- | --- |
| D1 · Provenance and scope | Use only original fictional responses and deterministic memory. No vendor commands, radio captures, private data, hardware I/O, write capability, browser registration, HTTP assets or production package changes. |
| D2 · Device fixtures | Provide two exact variants of one new fictional model with the same firmware and revision. Use distinct complete address spaces with readable, protected, unknown and unmapped bytes. Repeated runs and separate instances must agree and remain isolated. |
| D3 · Protocol | Specify a versioned, bounded reply layout. Validate kind, identity, variant, address, length, integrity and both request boundaries. Check independent literal vectors for each variant and every readable span, including offsets above 255. Reject malformed inputs even when integrity is recomputed. |
| D4 · Inspection | Exercise the existing controller, registry and adapter with whole and fragmented replies. Require fresh identification for each operation and exact per-variant ranges at both ends. Compare all projected bytes and offsets against an independent oracle. Reject arbitrary reads, backup, programming, recovery and live control. |
| D5 · Failure containment | Exercise cross-variant, reordered, corrupt, truncated, stale and delayed responses, timeout, cancellation, disconnect and reconnect. Require bounded diagnostics, no partial publication, no later requests on failure, no automatic retry and no stale completion after reconnect. |
| D6 · Regression and review | Run automated positive and negative tests, existing programming and restoration suites, package and HTTP isolation, browser regressions, and both GitHub workflows on the reviewed commit. Record independent findings and disposition in the PR. |

Rollback removes only this increment and its tests and documentation.
No release data, backups, device profiles or stored user state change.

## Fixture specification

RL-SIM-03 is an invented test tile. The two variants, Elm and Ash, both
identify as Radio Loadout Simulation, RL-SIM-03, Test tile, F1, H1, Lab.
No bytes, offsets, identifiers or algorithms derive from a radio or vendor
protocol. These tests do not advance the BF-F8HP PRO support level.

Each instance has a private 512-byte space. All offsets below are decimal
and inclusive. All spans must match exactly, including their lengths.

| Addresses | Elm | Ash |
| --- | --- | --- |
| 0–3 | Protected | Protected |
| 4–11 | Read | Read |
| 12–255 | Unknown | Unknown |
| 256–259 | Unmapped | Unmapped |
| 260–275 | Read | Protected |
| 276–291 | Protected | Read |
| 292–503 | Unmapped | Unmapped |
| 504–511 | Read | Read |

Unreadable bytes contain the marker 254. At each readable address i use
`(7*i + 13*floor(i/256) + seed) mod 251` with Elm seed 17 or Ash seed 75.
A successful inspection has exactly 32 bytes packed at indices 0, 8 and 24.
The marker cannot occur in the readable data. This projection omits all
other addresses and cannot serve as a backup or programming input.

## Reply layout v1

The [existing request envelope](device-driver-architecture.md) surrounds
each inner reply with two fresh 16-byte halves of a request tag. Only local
function labels carry the request. The fixture accepts exactly
`fixture.identity` or a declared `fixture.block.offset.length` label followed
by a colon and 64 lowercase hex digits. There is no outbound byte protocol.

| Inner byte index | Meaning |
| --- | --- |
| 0–2 | ASCII R3 and version 1 |
| 3 | ASCII I for identity or B for a block |
| 4–7 | Firmware 1, revision 1, ASCII L for Lab and ASCII E or A for variant |
| 8–9 | Big-endian address, zero for identity |
| 10 | Payload byte count, zero for identity |
| 11 onward | Exactly that many data bytes, then two check bytes |

Start both accumulators at zero. For each byte before the check bytes add
it to the first accumulator, then add the new first value to the second.
Reduce both modulo 256. Append the first and then the second. These detect
accidental fixture corruption and provide no authentication. The complete
inner reply is 13–29 bytes. Literal vectors in the tests use independent
arithmetic, with the second sum weighted from the input length down to 1.

## Reproduce the validation

Run from the repository root with Node 24 and the development dependencies.

```sh
node --test tests/js/test_synthetic_device.mjs tests/js/test_device_driver.mjs
python -m pytest tests/test_serial_lab.py
```

The [peer](../tests/js/serial-lab/rl-sim-03-fixture.mjs) implements its own
allowlist. The [decoder and catalog](../tests/js/serial-lab/rl-sim-03.mjs)
check the reply against the variant's declared regions. The adapter also
checks the block against the current request. The equal-sized first and
last blocks deliberately permit a test where only the offset is wrong.

The [tests](../tests/js/test_synthetic_device.mjs) compare the peer and
decoder separately to the same fixed vectors, then use the controller to
exercise the complete inspection. The test delivery hook can withhold or
alter a response. It receives a copy of the frame and callbacks bound to
that connection. On disconnect, delayed callbacks lose access. Cancellation
drains the pending reply under the existing deadline. A caller must explicitly
reconnect after a failed inspection. An old response cannot resume it.

These development modules travel with the source tests. The lab does not
serve them, and RL-SIM-01 remains the only normal lab driver. See the
[existing browser suite](driver-development.md#local-serial-connection-lab) for
regression coverage. No results qualify a physical device or vendor protocol.
