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
