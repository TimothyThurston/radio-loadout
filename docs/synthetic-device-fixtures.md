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
