# PGM-004-E · Hardware qualification and bench testing toolkit

**P0 · Offline evidence review · Physical operation on hold**

Master Project Development Plan Revision 4.0 §§12, 17, 20 and 22.
[Main 83ed2a4](https://github.com/TimothyThurston/radio-loadout/commit/83ed2a497ec749dced212205c8875460bd816740)
passed [CI](https://github.com/TimothyThurston/radio-loadout/actions/runs/53263255608)
and [Atlas](https://github.com/TimothyThurston/radio-loadout/actions/runs/53263255621).
Use the [candidate record](bf-f8hp-pro-target.md), [operation decisions](bf-f8hp-pro-provenance.md)
and [synthetic fixtures](synthetic-device-fixtures.md). Development owns the
toolkit. A separate reviewer evaluates software acceptance. The project owner
retains all permissions, hardware scope, bench approval and release decisions.

## Acceptance contract before implementation

| ID | Required evidence |
| --- | --- |
| E1 · Boundary | Offline development tooling only. No device discovery, transport, vendor commands, network requests, runtime registration or support changes. No result can grant physical access, qualify a radio or close a release gate. |
| E2 · Exact setup | Record the expected setup separately from two observations. Compare model, unit reference, firmware including suffix, hardware, variant, region, cable and bridge, driver, USB evidence when available, OS, browser and software revision. Hold unknowns and flag mismatches. Never infer a radio identity from an adapter. |
| E3 · Procedure | Document preparation, prerequisites and stop conditions. Track scoped authorization, protocol and permission evidence, operator and date, independent fresh sessions, per-session identity, completeness, integrity, exit, disconnect and independent unchanged-settings checks. Distinguish rehearsal data from claimed bench observations. |
| E4 · Preservation | Compare bounded original, separate repeat read, retained backup and reopened payload byte for byte against a declared size and original integrity reference. Refuse missing, aliased, changed, partial or unsafe inputs. Never modify evidence or infer recovery from equality. |
| E5 · Privacy and reports | Initialize a private record outside the checkout without overwriting files. Reject malformed, ambiguous or oversized records. Generate actionable redacted reports with fixed labels, no private values, paths, digests or raw bytes, and an explicit physical hold even for complete evidence. |
| E6 · Verification | Test success and negative paths using synthetic data, confirm package isolation and existing programming regressions, verify repository and Atlas CI for the reviewed commit, and record independent software acceptance in the PR. |

Rollback removes this tool, documentation and synthetic tests. Keep private
evidence under the owner's control. No migrations or device changes apply.
