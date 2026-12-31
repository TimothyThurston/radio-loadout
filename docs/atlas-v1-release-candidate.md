# ATL-029 · Atlas V1 release candidate audit

**December 31, 2026 · Ready for pull request review as a local pilot. Hold merge and public release.**

The application under review is [ATL-028 at 1e915f8](https://github.com/TimothyThurston/radio-loadout/commit/1e915f84083f93bdee6a7bb7113953f6d1fad6d3)
on `codex/atl-012-atlas-integration`. Its [comparison with main](https://github.com/TimothyThurston/radio-loadout/compare/6bc1fe364cefe42b8f3df1d70a10323de4f7eb52...1e915f84083f93bdee6a7bb7113953f6d1fad6d3)
showed 18 commits ahead, none behind, 191 added files and 15 modified files.
This audit changes documentation only. The decision applies to that application
revision and the delivery scope below.

| Decision | Status | Reason |
| --- | --- | --- |
| Local practice and supervised evaluation | **Go** | Keep the development opt-in, loopback binding, practice labels and receive-only transfer. Use independently reviewed data for field work. |
| Review the integration branch | **Go** | The pilot, production boundary and Builder handoff have automated coverage. Review the packaged data as part of the change. |
| Merge into `main` | **Hold** | Run both workflows on the proposed merge against current main, including the restricted container and notice checks. Review the distribution scope and resolve any regressions first. |
| Public Atlas V1 or public directory | **Hold** | No production access path is enabled. Live services, regional data approval, field and device results, user acceptance, deployment and publication decisions remain open. |
| Standalone Radio Loadout V1 | **Separate hold** | [Native analog acceptance](release-checklist.md#first-supported-radio) still needs an exact radio, firmware and connection setup with independent read, backup, edit, write, readback and recovery evidence. |

## Candidate verification

Local checks used an archive of Git tree `4d741abefb3fc17d0a77eba3d1b7c89ea952996a`.
Counts below separate repeated environments from distinct test cases.

| Check | Evidence |
| --- | --- |
| Python and packaging | Ruff and 1,045 tests passed on each of Python 3.11.18 and 3.13.18. Both wheel and source archive checks passed, including a clean install and smoke test of each wheel. |
| JavaScript | Node 24.24.0 checked syntax in 154 files. All 617 tests passed with no skips. |
| Atlas in GitHub Actions | [Run 52900918370](https://github.com/TimothyThurston/radio-loadout/actions/runs/52900918370) passed all six jobs. Each of Chromium, Firefox and WebKit passed 44 desktop and 43 narrow checks, 261 executions in total. |
| Production Builder on the local runner | All 171 listed browser cases passed across runs. Each engine accounted for 28 desktop and 29 narrow cases. The results were matched to the test list by project and test name to avoid counting reruns twice. |
| Installed production server | The Python 3.13 wheel with locked runtime dependencies passed [staging smoke](../scripts/staging_smoke.py) on loopback, including health, headers, CSV round trip, profile review and three oversized input rejections. With `RADIO_LOADOUT_ATLAS=1`, home and Builder returned 200 without Atlas links or review UI. The Atlas page, directory, worker, ITM and elevation endpoints returned 404. |
| Staging image and hosted rollout | **Unverified.** The runner lacked a container engine. The wheel smoke test cannot verify the final image, runtime restrictions, notices, ingress or rollback. The [main CI workflow](../.github/workflows/ci.yml) runs on pull requests and pushes to main. The [Atlas branch workflow](../.github/workflows/atlas.yml) covers the pilot separately. |

The local production runs used Playwright 1.64.1, a loopback server, the
repository tests and a local launcher for the available Chromium binary.
Chromium completed in one run. The first WebKit run reached the 600-second
suite timeout after 38 passes. A separate run of the 19 remaining narrow
tests passed. Firefox restarted after an environment interruption. The
Firefox rerun and second WebKit run used 120-second test and 30-minute
suite limits. These local results do not close the normal CI timing gate.

### Production and packaging finding

The production application leaves the Atlas routes unregistered. The
[package configuration](../pyproject.toml) still ships Atlas. All 144 files
under `web/atlas`, three Builder integration assets and the Atlas template
matched the source byte for byte in both sets of wheels and source archives.
All 148 have explicit Docker context inclusions. The 144 files alone occupy
13,666,918 compressed bytes in each 13,862,602-byte wheel.

The production app served `/static/atlas-bridge.js`, `/static/atlas-builder.js`
and `/static/atlas-review.css` when requested directly. The production Builder
page omits their references. Those files alone do not activate Atlas.
The [Dockerfile](../Dockerfile) installs the wheel, so disabling the page
still leaves an artifact review to do. Before distribution, inventory the
data and third-party components against the [Atlas credits](../src/radio_loadout/web/atlas/ATTRIBUTION.md)
and [delivery decisions](licensing-decisions.md). If production artifacts
must exclude the pilot, split the package and recheck the installed contents.

## What changed since ATL-025

| Work item | Finding on this candidate | Outstanding evidence |
| --- | --- | --- |
| ATL-026 · Accessibility | The original navigation overflow and naming checks pass. Desktop tests measure 15 widths from 320 to 1,440 CSS pixels. [Browser checks](browser-tests.md#atlas-browser-checks) cover six modes and the emergency planner, axe findings, keyboard focus and map labels. | Screen-reader and touch trials with people using the intended devices. Narrow viewports use desktop engines. |
| ATL-027 · Validation | The [field notebook tests](../tests/e2e/validation.atlas.mjs) cover paired results, separate calibration, location input, restoration and recovery when ITM is missing. | **Field acceptance remains open.** Practice readings and simulated fixes provide no measured RF error, actual drive results or GPS accuracy. |
| ATL-028 · Performance | The [five-run comparison](atlas.md#atl-028-measurements) recorded median startup of 1,210 ms from 1,385 ms and median fine Network calculation of 3,981 ms from 8,952 ms. All 24 result buffers matched byte for byte and both sets of counts agreed. The candidate passed [cancellation and fallback tests](../tests/e2e/grid.atlas.mjs). | The slowest first Coverage calculation rose from 2,113 to 2,784 ms. Agree device budgets and repeat on lower-powered hardware. These timings come from ATL-028. |

### Prediction checks

Temporary copies of the candidate tests logged maximum absolute differences
from the stored fixtures. The reference programs were not rerun. All values below met the checked-in limits.

| Reference | Observations | Largest difference | Limit |
| --- | ---: | ---: | ---: |
| [NTIA ITM path loss](../tests/js/atlas_itm.test.mjs) | 5 paths | 0.004789 dB | 0.005 dB |
| [Skyfield event time](../tests/js/atlas_orbit.test.mjs) | 12 events in 4 passes | 0.427 s | 1.1 s |
| Skyfield peak elevation | 4 peaks | 0.004070° | 0.01° |
| [PyIRI foF2](../tests/js/atlas_hf.test.mjs) | 7 scenarios | 0.0005372 MHz | 0.002 MHz |
| PyIRI M(3000)F2 | 7 scenarios | 0.0000399 | 0.0005 |

These checks verify calculations for known inputs. For example, the ITM
difference above measures agreement with five published calculations.
It says nothing about the error in a predicted signal at a particular house.

### Live services and offline use

In Chromium, the default page reached route readiness with zero external
HTTPS requests. A single request per service using public example locations
returned `ERR_EMPTY_RESPONSE` for Photon search, OSRM driving directions,
AWS elevation, Microsoft Planetary Computer land cover, USGS streets and
EOX satellite imagery. No usable response reached the application. The cause
is unresolved. Repeat on the intended network before drawing conclusions
about service availability.

With external HTTPS blocked and the local server still running, reloading
Atlas and selecting the Austin example produced 12 nearby candidates, six
selected channels and 213.73 predicted miles covered, with no page errors.
These are fictional exercise results. The [offline tests](../tests/e2e/offline.atlas.mjs)
also cover reload, shared tiles, cancellation and invalid imagery using
controlled responses. Real downloads, cache eviction and phone operation
still need a trial. EOX imagery is online only.

## Remaining limits by workflow

| Workflow | Verified behavior | Limit to communicate |
| --- | --- | --- |
| Explore and directory | Local search, approved imports, evidence fields, duplicate grouping and saved selections | Five fictional DFW sites plus seven practice corridor sites. The catalog maintainer controls approval. No automatic expiry or live availability check. |
| Route, GPS and switching | Discovery compares up to 24 candidates for up to eight distinct outputs. [Tracking tests](../tests/e2e/tracking.atlas.mjs) exercise progress, gaps, stale fixes and denial. | Sample spacing can hide short gaps. Preserve unknown segments as unknown. Switching suggests a channel and leaves radio control to the operator. |
| Coverage, ITM and 3D | Antenna, feedline, environment and terrain inputs, directional link budgets, path and Fresnel inspection | Coverage and Network use separate DFW station data. Calibration is specific to the measured setup and direction and stays off for ITM. A detailed view cannot improve the source terrain resolution. |
| Network and emergency exercises | Overlap, simulated failures, alternates, gap review and printable plans | Shared station assumptions and co-location checks cannot establish independent infrastructure. Simplex entries are unmodeled. Save exercises separately. Treat plans as practice material. |
| DMR, satellite and HF | Access filtering, two-way margin classes, orbit and Doppler calculations, monthly ionospheric scenarios | DMR classes lack observed intelligibility data. Live talkgroup activity is unknown. Replace the fictional orbit with current elements for evaluation. HF uses manual inputs and offers no contact probability. |
| Projects, offline data and field notes | Reopen, validate portable files and detect stale edits. [Project tests](../tests/e2e/atlas.pilot.mjs) cover storage failure and restoration. | Browser storage can be lost. Project JSON omits downloaded tiles. Keep private backups of projects and notebooks, which may include precise locations. |
| Builder handoff | Single, saved and route offers require review and confirmation. Existing receive frequencies win at integer Hz. Tests cover stale drafts, cancellation, incompatible inputs and failed saves. | Direct additions are analog, receive-only and tone-free. DMR is blocked. Importing a backup is a separate replacement action. No device programming or automatic tuning. |

## Evidence needed to change the decision

These are recommended responsibilities. No approval is recorded by this audit.

1. **Integration reviewer, before merge.** Check the [Builder handoff](atlas.md#send-channels-to-builder),
   defaults and packaged content. Run both workflows on the proposed merge.
   Record the resulting SHA and links, investigate timeouts and require green
   jobs with the repository settings. Recheck if the base or application changes.
2. **Data maintainer, before public discovery.** Name the region, record
   sourcing permission, attribution, verification dates, correction contact
   and freshness rules. Exercise the approved records in the intended deployment
   and obtain [regional approval](release-checklist.md#public-discovery-approval).
3. **Service and device testers, before claiming online or offline support.**
   On an authorized network, use a public city and the example endpoints.
   Confirm place selection, route geometry, decoded terrain and classes, and
   visible map tiles. Record provider limits and caching decisions. Test a
   failed request and retry, download a permitted corridor, disconnect external
   access, reopen it and check missing tiles, low storage and deletion.
4. **Field lead, before accuracy claims.** Follow the [DFW validation plan](atlas-v1-readiness.md#proposed-dfw-validation-run).
   Agree error and false-coverage limits first. Hold out entire areas and a
   drive. Report counts, unknowns, bias, MAE, RMSE, missed working links and
   predicted successes that failed, split by band and direction. Check GPS loss,
   reacquisition, switch timing and DMR intelligibility separately.
5. **User acceptance lead, before public use.** No participant results were
   available. Have operators find a verified site, explain a gap versus missing
   data, save and reopen a route, cancel a transfer, then confirm a duplicate-safe
   handoff. Record completion, assistance, wrong actions and data loss on
   desktop and a physical lower-powered phone. Include touch, keyboard,
   screen reader, daylight readability, startup, first overlay and battery use.
6. **Release owner, before publication.** Set the exact audience, features,
   version, artifacts and support arrangements. Resolve [notices and provenance](release-checklist.md#release-and-compatibility-evidence)
   and location privacy as applicable. Test the intended access path, hosting
   controls and [rollback](staging.md#rollout-persistence-and-rollback).
   Record [explicit approval](release-checklist.md#release-operations) for
   that scope. Exclude or label unverified experimental claims.

### Repeat or stop the pilot

Use the [setup and verification commands](atlas.md#integration-and-verification)
with both Python versions and Node 24. Run the [production and Atlas suites](browser-tests.md)
separately on all three engines. For staging, follow the [container procedure](staging.md).
Retain the precise revision, runner, versions and result links. Keep real
coordinates and field notes out of CI artifacts.

In Firefox, a local restart with the pilot disabled removed both the launch
link and review interface. The Atlas page returned 404 and the synthetic
Builder draft reopened with the same channel name and identical stored bytes.

To end a local trial, back up needed drafts and private observations, close
the pilot tabs, unset `RADIO_LOADOUT_ATLAS` and restart the development server.
Verify that `/atlas` returns 404 and the Builder draft reopens unchanged.
Disabling the pilot leaves local files, browser storage and previously
confirmed additions in place.
