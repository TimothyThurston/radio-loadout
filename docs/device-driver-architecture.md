# PGM-004-C · Device-specific driver architecture

**P0 · Development simulation only · Software acceptance**

Master Project Development Plan Revision 4.0 §§12, 17, 20 and 22.
[Main baseline e4b61fd](https://github.com/TimothyThurston/radio-loadout/commit/e4b61fd43b6de4f13099a334b6dbfa42f9ba4aec)
passed [CI](https://github.com/TimothyThurston/radio-loadout/actions/runs/53228153867)
and [Atlas](https://github.com/TimothyThurston/radio-loadout/actions/runs/53228153949).
[PGM-004-A/B](https://github.com/TimothyThurston/radio-loadout/pull/30)
informs the requirements. This change can be reviewed against the merged
[driver contract](driver-development.md#driver-interface-v1) independently.
Programming development owns implementation. A separate reviewer owns software
acceptance. The project owner retains all target and bench decisions.

## Acceptance contract before implementation

| ID | Required evidence |
| --- | --- |
| C1 · Isolation | Use only fictional definitions and in-memory exchanges. Keep the device adapter out of the HTTP allowlist, normal registry, production wheel and Builder/Atlas. No real target, executable vendor protocol, physical access or new transport write capability. |
| C2 · Exact identity | Registry selection and fresh per-action verification must agree on manufacturer, model, declared type and one exact firmware, hardware revision, region and variant tuple. Reject missing, mixed, ambiguous or mismatched evidence. Preserve legacy fixtures and prevent silent variant loss in v1 backups. |
| C3 · Driver and protocol boundary | Use the existing driver interface and controller. Snapshot validated local definitions. Limit operations to identification, capabilities and read-only configuration inspection. Separate reply interpretation from transport and access decisions. Reject unsupported requests before controller use. |
| C4 · Memory protection | Only explicitly readable regions may be requested. Deny gaps and protected or unknown ranges. Reject invalid, oversized, overlapping and out-of-bounds plans before access. Validate block ownership, address, size and integrity. Return an isolated, labeled projection with no write or backup authority. |
| C5 · Safe failure | Exercise wrong devices, malformed and truncated replies, timeout, cancellation, concurrent use and disconnect. Stop without later requests, partial publication, automatic retry or recovery. Bound driver diagnostics and preserve independent cleanup evidence. |
| C6 · Regression and review | Add automated positive and negative tests, verify prior programming controls and packaging isolation, run repository and browser checks, and record independent acceptance plus both CI workflows on the reviewed commit. |

Rollback removes this increment and its tests. The original RL-SIM-01 driver,
device-image v1 format and simulation transaction semantics remain in place.
Real-radio provenance, qualification, synthetic full-device fixtures and bench
work remain separate.

## How the adapter works

The [adapter](../tests/js/serial-lab/device-driver.mjs) creates a closed
catalog from trusted, local test definitions. It reuses the
[driver registry](../tests/js/serial-lab/driver.mjs) and controller.
The normal lab still registers only RL-SIM-01. No profile, port identifier
or user-supplied file registers a driver.

1. **Compile.** Each catalog entry describes one fictional device, a sorted
   memory map and two reply decoders. The adapter copies the policy data
   and retains the decoder functions. Duplicate IDs and ambiguous identities
   reject the catalog. Only the closed catalog's selection and lookup
   functions are returned.
2. **Select.** Match manufacturer, model, type, firmware, hardware revision,
   region and variant together. A selected driver is a candidate. Every
   action still requires a fresh identity reply within its own session.
   Unknown operations fail before opening an exchange.
3. **Inspect.** Capabilities describe the approved read plan. Configuration
   inspection requests only complete, declared read spans. The controller
   retains the stream and supplies exact reads under its existing deadline.
   Each local exchange label ends in a colon and 64 lowercase hex digits
   representing a fresh 32-byte random request tag. The fixture puts the first
   16 bytes before the reply and the remaining 16 after it. The adapter checks
   both boundaries at the expected length before decoding. A surplus reply from an earlier request cannot stand in
   for a fresh one. This correlates simulated responses only and provides
   no device authentication. No label is written to a port. Decoders receive
   an isolated frame without the tag and no session handle.
4. **Validate.** Require an explicit true integrity verdict, the full target
   identity, expected offset and exact payload size for every block. The
   decoder owns the fictional integrity algorithm. Its implementation is
   trusted local code and requires independent test vectors. There is no
   dynamic decoder loading or sandbox for third-party code.
5. **Publish.** A complete inspection returns owned bytes plus a summary
   marked `inspectionOnly`. Its spans map original offsets to packed offsets.
   The adapter has no image codec. There is no original-image capture,
   programming grant, readback verification, restoration or live control.

## Definition contract

| Field | Required value |
| --- | --- |
| Catalog | 1–32 local definitions, each with a unique `fixture.` driver ID |
| Identity | Seven nonblank printable ASCII fields up to 64 characters each. Manufacturer `Radio Loadout Simulation`, model `RL-SIM-` with two digits excluding the existing 01 |
| Memory policy | A space of 1–65,536 bytes and 1–32 ordered, non-overlapping, positive-length spans. Each carries an offset, length and access value of `read`, `protected` or `unknown`. Require a readable span. Gaps are denied. |
| Framing | Positive integer identity size and block overhead. Each reply is at most 4,064 bytes plus the 32-byte tag (4,096 total). These bounds apply to this test contract only. |
| Identity decoder | `decodeIdentity(frame)` returns a record containing `identity` and `valid` |
| Block decoder | `decodeBlock(frame)` returns a record containing `identity`, `offset`, `bytes` and `valid` |

The [minimal fixture](../tests/js/test_device_driver.mjs) defines two variants
of RL-SIM-02. They share firmware and hardware revision. The 12-byte address
space permits offsets 1–2 and 9–11. The packed result has five bytes, with
the second span starting at packed index 2. No filler represents omitted
memory. Neither those offsets nor the sample check byte describe a radio.

## Failure and compatibility boundaries

Invalid policy stops registration. Decoder exceptions, invalid integrity or
bad payload shape produce `invalid-reply` without embedding data or decoder
exception text. A different block owner produces `identity-mismatch`.
The controller keeps transport and cleanup diagnostics separate. An operation
failure discards unpublished data and closes the session. Treat raw local
transport errors as private diagnostics.

Logical cancellation drains the in-flight reply under the normal deadline.
The read handler checks ownership before each subsequent request. A retired
action cannot publish or continue after a reconnect. Cleanup failure leaves
the existing terminal fault in effect. No automatic retry occurs.

The optional variant field extends exact matching in the shared simulation
registry. Legacy targets still omit it. Device-image v1 cannot record a
variant. Connected identity snapshots reject any lost own property, including
a non-enumerable variant. Registration therefore rejects combining a variant target with
an image extension. A future backup format would need its own reviewed
identity, completeness, preservation and migration rules.

Run `node --test tests/js/test_device_driver.mjs tests/js/test_radio_driver.mjs`
with Node 24. HTTP isolation is covered by `python -m pytest tests/test_serial_lab.py`.
The existing source manifest includes development tests. Runtime wheels and
the web lab exclude this adapter. Passing these checks does not establish
physical compatibility or permission to implement a vendor protocol.
