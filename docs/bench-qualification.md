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

## What you can do now

**Leave the radio disconnected.** Physical entry, identification, reading
and exit procedures are still unresolved. The toolkit checks files already
on disk. It cannot collect a radio image, verify an operator's assertions,
authenticate evidence, grant port permissions or issue commands.

From the project root, use Python 3.11 or later. No installation or extra
packages are required. Start with the disposable rehearsal.

```sh
python -I scripts/bench_qualification.py demo
```

The [tool](../scripts/bench_qualification.py) creates a temporary packet of
invented observations and four 32-byte examples, checks them, then cleans up.
The result must say `SYNTHETIC_ONLY` and `HOLD`. The sample size, identifiers
and approvals have no physical meaning.

For a blank packet, choose a new local folder outside any checkout. On
Windows PowerShell, if your home directory is private and unsynced, run

```powershell
$case = Join-Path $HOME "RL-bench-001"
python -I scripts/bench_qualification.py init "$case"
python -I scripts/bench_qualification.py report "$case"
python -I scripts/bench_qualification.py report "$case" --json
```

On macOS or Linux use the same commands with `case="$HOME/RL-bench-001"`
in place of the PowerShell assignment. Substitute `python3` if needed.
The first report should be `INCOMPLETE`. Save the printed summary separately
if needed. Never redirect output over evidence. Use a new directory per case.

### Private storage

- Choose owner-only local storage, outside cloud sync, shared folders and
  version control. Keep the working copy and reference CPS material separate.
  Never submit a private packet, console history, screen capture or raw log.
- `init` creates one new directory and `record.json`. Its parent must exist.
  It requests directory mode 0700 on POSIX. Verify Windows permissions and
  the privacy of the parent separately. The tool provides no encryption.
- Use a trusted, stationary local directory. Do not use network mounts,
  redirected paths, junctions or links. The tool rejects paths inside this
  checkout and detected Git worktrees. It checks for linked and non-regular
  evidence files and rechecks file metadata after comparison. This is no
  substitute for controlling who can alter the directory.
- Keep private source evidence separately. Enter short references that an
  independent reviewer can resolve locally. References are never opened.
  Keep serial numbers, private IDs, channel contents, locations and raw
  traffic out of the report and repository. Avoid identifying folder names.

## Bench worksheet and stop rules

Use the generated UTF-8 JSON as the field list. Keep schema 1 and all keys.
Use `null` for unknowns, `true` for a verified check and `false` for an
observed failure. Strings must be printable with no surrounding whitespace
and at most 160 characters. The record limit is 64 KiB. Do not convert a
rehearsal into bench evidence by editing the source label.

### 1. Prepare the proposed scope

- [ ] In `expected`, retain the provisional BF-F8HP PRO, V0.53, US and K1
  constraints. Preserve the exact display strings in private notes. Use one
  explicit variant (`NRF` or `NRFB`), hardware revision and private unit
  reference. An unknown variant, different suffix or alternate region needs
  separate review. Never change the unit to fit the worksheet.
- [ ] Enter cable make, model, connector, bridge and driver version. Record
  USB vendor and product IDs as uppercase `HHHH:HHHH` or use `unavailable`
  only when their absence is verified. Unknown IDs remain null. The PC03
  example requires `FT232RL`. A CH340 report cannot establish PC03 identity.
  Other combinations are compared literally and need separate supporting
  evidence. No combination is certified by this check.
- [ ] Record the exact OS and browser builds and full 40-character lowercase
  project commit. Do not infer the radio or port permission from a cable.
- [ ] In `scope`, reference the dated owner approval for this exact setup
  and activity, source permission, protocol review, identification method,
  complete read plan, exit and failure plan, and backup format. Record the
  three approval checks separately. Enter `expected_bytes` only from that
  reviewed plan. A matching file size alone cannot define completeness.

**Stop here today.** No setup is approved. Missing or conflicting scope,
permission, identity, allowed ranges, side effects or exit behavior blocks
physical work. Resolve the [operation decisions](bf-f8hp-pro-provenance.md#operation-decisions)
and obtain separate owner authorization before a future bench session.

### 2. Document two independently authorized observations

These are evidence requirements for a later approved procedure. No step
in this guide authorizes opening a port or acquiring data.

- [ ] For `first` and `second`, record source (`synthetic` or `bench`),
  private operator and distinct session references and increasing start
  times in UTC (`YYYY-MM-DDTHH:MM:SSZ`). Never count a CPS export,
  cached response or second copy as a fresh read.
- [ ] Populate each `observed` setup independently. Record secure context,
  Web Serial availability, port permission and fresh session evidence. The
  approved method must establish identity anew on each connection.
- [ ] Record the expected and actual result of each operation, discrepancies,
  interruptions and cleanup in the private log referenced by `outcome_ref`.
  Record completeness, validated integrity, safe exit and disconnect. Supply
  an independent before/after settings check in `settings_check_ref`.
- [ ] Stop on ambiguous identification, interruption, changed setup, invalid
  integrity, changed settings or uncertain exit. Preserve failed evidence.
  Follow only a separately reviewed stop procedure. Never retry automatically,
  patch an original, attempt recovery or proceed to writing.

### 3. Review read and backup evidence

Retain the original privately. Enter its independently preserved, lowercase
64-character SHA-256 reference in `original_sha256`. The tool compares raw
payloads under fixed filenames. It does not decode proprietary containers.
Preserve any native backup separately along with the approved reopening log.

| File | Evidence required |
| --- | --- |
| `original.bin` | Complete first payload, unchanged since acquisition |
| `repeat.bin` | Complete payload from the second fresh session |
| `backup.bin` | Retained backup payload under the reviewed format |
| `reopened.bin` | Payload obtained by separately reopening the saved backup |

- [ ] Supply four separate regular files, 1 byte to 16 MiB each. The upper
  bound limits resource use. It says nothing about an actual device layout.
- [ ] Record preservation, backup creation, independent reopening and working
  copy separation under `backup`. Copies of one input can compare equal.
  A reviewer must verify provenance, the independent acquisition and reopening.
- [ ] Compare the report with the private records. There are no volatile-byte
  exceptions. Preserve a mismatch for investigation. Successful comparisons
  establish file equality only. Recoverability still needs its own approval
  and test.

## Report decisions

`report` prints field labels and fixed result codes. It never outputs input
values, lengths, paths, file contents or digests. Review any summary manually
before sharing. The first blocking outcome takes precedence.

| Status | Exit | Meaning |
| --- | --- | --- |
| `INVALID` | 2 | Unsafe or unreadable input, malformed record or resource limit. Check file types, schema, dates, lengths and digest syntax privately. |
| `CONFLICT` | 1 | At least one failure, incompatible observation or unequal file. Review all conflicts and missing fields. |
| `INCOMPLETE` | 1 | Required evidence is missing. Dotted labels identify the section and field. |
| `SYNTHETIC_ONLY` | 0 | Complete rehearsal only. |
| `REVIEW_REQUIRED` | 0 | Internally consistent bench claims awaiting independent review. |
| `INITIALIZED` | 0 | A blank record was created. |

`MATCH` requires the original, declared length, integrity reference and exact
bytes for that file. `NOT_CHECKED` indicates insufficient evidence. File
matches cannot override a failed session. Every report retains the physical
hold. Exit zero never grants authorization. The [first-radio release checklist](release-checklist.md#first-supported-radio)
remains separate.

Run the [synthetic tests](../tests/test_bench_qualification.py) with
`python -m pytest tests/test_bench_qualification.py`. Keep real observations
outside test fixtures and CI.
