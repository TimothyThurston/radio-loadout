# PGM-004-A · BF-F8HP PRO target and compatibility requirements

**P0 · Compatibility and research · Provisional candidate**

Radio Loadout Master Project Development Plan Revision 4.0 §§12, 17, 20 and 22.
Baseline [e4b61fd](https://github.com/TimothyThurston/radio-loadout/commit/e4b61fd43b6de4f13099a334b6dbfa42f9ba4aec)
includes the [PGM-003 simulator](simulated-restoration.md). The development
team records the research. The project owner decides target selection, source
permissions and any future bench authorization. Hardware evidence is pending.

## Acceptance criteria for the research

| ID | Evidence needed to close this document review |
| --- | --- |
| A1 | Specify a single provisional model and profile revision. Separate manufacturer claims, prior reports, proposals and unknowns. |
| A2 | Record the exact compatibility fields and rejection rules for variant, firmware, region, cable, environment and identity. Include at least one ambiguous and one mismatched example. |
| A3 | Bound future read and backup claims. Preserve existing capability levels and define the private evidence still needed. |
| B1 | Provide a dated source register with version or locator, authority, observations, access limits and proposed use. Identify conflicting or insufficient evidence. |
| B2 | Assess each operation separately. Record evidence gaps, permitted scope and what would change the decision. Do not infer a protocol from a model name, vendor application or simulator. |
| B3 | Record a go or hold decision, reviewer responsibilities, next questions and validation. No new device access, code, binaries, proprietary examples or release claims. |

A documented gap can satisfy the research criteria. It leaves the corresponding
[release requirement](release-checklist.md#first-supported-radio) open.
Rollback removes these research records and their navigation links.

## Target decision

**Retain the BaoFeng / BTECH BF-F8HP PRO as the first candidate for research.**
The [existing profile](radio-profiles.md#bf-f8hp-pro-v053-pilot-revision-1)
already covers one US documentation revision. There is a reported observation
with the vendor's customer programming software (CPS). These are reasons to
investigate this model first. No unit, variant or cable is qualified.

The profile remains **Documented**. The native driver is **Planned**.
The [protocol review](bf-f8hp-pro-provenance.md) leaves physical operations
on hold. No setting, channel, support flag or release gate changes here.

## Compatibility record

Use one row set per physical setup in a private record. Preserve exact display
strings alongside any normalized values. Unknown values never match by default.
Source keys refer to the [source register](bf-f8hp-pro-provenance.md#source-register).

| Field | Evidence available on 2027-01-01 | Evidence still required |
| --- | --- | --- |
| Model | M1–M3 identify the PRO handheld. The original BF-F8HP has a different software entry. | Exact label and independent device identification for the same unit. Reject non-PRO, UV-5R, other family members and ambiguous replies. |
| Planning profile | P1, `baofeng-bf-f8hp-pro-v053-us`, schema 1, revision 1. | Keep the chosen planning profile separate from observed identity. No automatic driver selection from Builder. |
| Firmware | M1 labels manual V3.1 for V53. M4 describes V0.53. | Record the unit's complete Radio Info firmware string and any build suffix. A different or unresolved version needs its own evidence. No firmware change to fit a profile. |
| Hardware | R1 reports version 1.00, pending recheck. | Record the exact Radio Info hardware string separately from firmware and variant. Keep the unit ID private. |
| Variant | M4 distinguishes NRF and NRFB for firmware selection. The candidate's code is unknown. | Record the exact manufacturer display code separately. Neither firmware nor hardware version alone establishes the code. Do not assume identical or different configuration protocols between variants. |
| Region | P1 uses US documentation. The unit's market and restrictions are unverified. | Establish the unit's regional scope from authorized label or manufacturer evidence. No regional fallback. |
| Cable and port | R1 reports a CH340 adapter. M2 and M5 document a K1 two-pin programming connection and a PC03 USB-A FTDI example. | Record actual cable make, model, connector, bridge, OS driver version and available USB vendor/product IDs. Test each combination separately. A charging connector, COM number or adapter ID cannot identify the radio. |
| Host and software | Web Serial is the first transport to evaluate. No supported host matrix exists. | Record OS edition/build, browser/build, secure context, feature availability, port permission and project commit. Record reference CPS version separately where available. |
| Session | No native handshake or measurement. | Require approved identification evidence on each connection. Retire it on disconnect, replacement, conflicting identity or intervening session change. |

## Planning limits and conflicts

- **Memories.** M1 and M2 support a planning limit of 1,000 named memories
  across up to ten zones of at most 100 each. They do not define binary
  indexing, vacant markers, reserved slots, name encoding or record lengths.
- **Bands.** M2 summarizes the lower 1.25 m transmit edge at 222 MHz
  and the airband boundary at 136 MHz. M1 and M4 describe 219 MHz and
  137 MHz respectively. Keep the existing versioned planning checks and
  warnings, including the shared 137 MHz endpoint. Do not merge ranges,
  infer device acceptance or treat these values as operating authorization.
- **Channel semantics.** FM/NFM, AM receive-only, scan membership, separate
  tone fields, offsets and power levels need explicit on-device representation
  evidence. A keypad convention for disabling transmit does not define the
  bytes for a receive-only memory. Preserve unknown fields. Do not assume a
  VFO step, channel raster and bandwidth are interchangeable.
- **Settings.** The [settings guide](radio-settings.md) records suggestions
  and documented options. Actual values, default values, field encodings,
  dependencies and writable regions require separate evidence. Keep GPS,
  signaling, service, calibration, credentials and unknown regions out of
  public examples. No address range is approved for access.

## Decision examples

| Observation | Disposition |
| --- | --- |
| Correct profile, matching label, firmware V0.53, unknown variant | Hold. Obtain exact variant evidence. |
| Hardware 1.00 and a CH340 port with no identified radio | Hold. These match only the prior report. |
| BF-F8HP without PRO, different firmware or conflicting regional evidence | Reject for this scope. Record a separate candidate if warranted. |
| NRFB presented for an NRF-only evidence set | Reject the match. Do not reuse a sibling variant's evidence. |
| All physical labels agree but no reviewed identification procedure | Hold. A visual match does not authorize a connection or read. |
| Valid simulator readback or vendor CPS export alone | Keep as separate evidence. It cannot qualify a native backup. |

## What would qualify a read-only claim

The [offline bench toolkit](bench-qualification.md) provides a private
record template, rehearsal and comparison report. Hardware decisions
remain with the owner and reviewers.

The project owner must first approve an exact setup and test scope. A driver
reviewer must resolve the [operation evidence](bf-f8hp-pro-provenance.md#operation-decisions)
for identification, read and exit. Only a later bench review can establish
the [read-only support level](driver-development.md#support-levels).

The private record must link an operator, date, scoped authorization, setup
above, software revision and expected versus observed results. Require at
least two independent complete reads across fresh sessions, validated lengths,
identity, integrity, byte comparison, safe exit and disconnect evidence, and
an independent check that persistent settings were unchanged. No volatile
exceptions are approved. Explain and review any difference before proceeding.

Retain the original locally with an integrity reference and verify a reopened
copy against it. Separate the backup, working copy and any reference CPS file.
A successful read alone cannot establish recoverability. Publish only a
redacted outcome and synthetic tests. Keep serial numbers, radio IDs, raw
traffic, memory images, location, channel contents and operator details out
of issues, CI logs and repository history.

**Current disposition:** A1–A3 documented for review. The exact setup needs
bench evidence. Physical identification, read, write, restoration, live control
and firmware operations remain unavailable.
