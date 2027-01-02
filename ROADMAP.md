# Radio Loadout product roadmap

Radio Loadout is building toward standalone browser-based radio programming.
This roadmap sets release goals. The [release checklist](docs/release-checklist.md)
tracks the evidence required to make those goals release claims.

## Implemented today

- The browser Builder plans analog channels, saves channel drafts locally, and
  supports CHIRP Generic CSV import, review, and export. Radio Loadout JSON
  supports channel backups and full-loadout snapshots with the selected profile
  and planned settings. [JSON format](docs/loadout-format-v2.md) ·
  [CHIRP verification](docs/chirp-verification.md)
- The BF-F8HP PRO V0.53 profile is **Documented**. The profile checks known
  document-based limits, and the settings guide supports manual planning.
  Native device read, write, and recovery remain unimplemented.
  [Profile evidence](docs/radio-profiles.md) · [Settings guide](docs/radio-settings.md)
- The ISS pack adds two nominal FM receive-only downlinks after review. Its
  frequency references were checked on 2026-11-06. Live status, reception,
  and orbital tracking are outside its scope.
  [ISS preset evidence](docs/satellite-presets.md)
- Loopback development pilots cover ZIP repeater discovery and Trip Planner.
  Trip Planner uses synthetic repeater records with a fictional route or a
  locally imported GPX track and a route schematic. Public access is outside
  the current pilot scope. [Pilot setup](README.md#local-synthetic-zip-code-repeater-pilot)

## V1 standalone analog programming

[Programming safety preflight](docs/programming-safety.md) passed independent
review. [Simulated programming and readback](docs/simulated-programming.md)
and [original-image restoration](docs/simulated-restoration.md) exercise
the complete RL-SIM-01 workflow in a development harness. Physical radio
qualification and browser programming remain future work.

The [BF-F8HP PRO candidate record](docs/bf-f8hp-pro-target.md) defines
the first proposed bench scope. [Protocol research](docs/bf-f8hp-pro-provenance.md)
leaves physical communication on hold pending reviewed evidence.

V1 requires an end-to-end browser programming workflow for at least one exact,
hardware-verified radio model and firmware combination. On the published
browser, OS, and cable combination, the user can read the radio, save its
original device image, edit analog channels and supported global radio settings,
review the changes, confirm a write, verify the results by readback, and restore
the original image. The supported workflow requires neither CHIRP nor
manufacturer CPS. CHIRP Generic CSV remains optional for migration and
interoperability.

The programming workflow includes a reviewed **Everyday** preset for the
supported model and firmware. Show its proposed channel and settings changes
before applying them to the plan, allow individual adjustments, and require
separate confirmation before writing to the radio. Preserve unsupported fields
and protected regions, and use the device readback as the record of actual
settings.

### Regional ZIP discovery

V1 plans regional ZIP discovery using independently sourced repeater records.
Public exposure has a separate approval gate covering sourcing permission,
required attribution, record verification, a freshness and correction process,
and production testing for the approved region and data source. Keep the feature
local until those checks pass and approval is recorded.
[Public discovery gate](docs/release-checklist.md#public-discovery-approval)

### Launch support

Optional Ko-fi support is a launch plan outside the V1 acceptance gates.
Programming and access to the supported workflow are independent of payment.
A Ko-fi integration is not currently live.

## Later releases

| Release | Goal |
| --- | --- |
| V2 | Digital programming, beginning with DMR and a verified workflow covering the supported channels, contacts, talkgroups, and zones. |
| V3 | Manufacturer CPS interoperability and broader verified hardware support. |
| V4+ | Explore a possible desktop app and advanced tooling. |

Atlas and public Trip Planner expansion are follow-on work. Their scope and
timing remain open, and public exposure requires its own data and release
review. The current GPX and route schematic remain local pilots.

## Release sequence

| Version | Evidence or intent |
| --- | --- |
| `0.x` | Development releases for the Builder, interoperability, and local pilots. |
| `1.0.0-alpha.1` | Experimental native programming with an explicitly scoped target and test audience. |
| `1.0.0-beta.1` | Limited hardware-verified testing on the exact documented model, firmware, browser, cable, and OS scope. |
| `1.0.0-rc.1` | Release candidate for the supported analog workflow, with release evidence reviewed against the acceptance gates. |
| `1.0.0` | Stable standalone analog programming for the verified scope after V1 acceptance gates pass. |
| `1.x` | Analog expansion, with new hardware, settings, and workflows verified before support is claimed. |
