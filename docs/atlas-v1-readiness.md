# ATL-025 · Atlas V1 readiness audit

**Decision on December 30, 2026 — continue the local pilot. Hold public release.**

This review covers [ATL-024 at b1d944b](https://github.com/TimothyThurston/radio-loadout/commit/b1d944b0d9f44b8c1d436828f8594e930939bb46)
on `codex/atl-012-atlas-integration`. The audit adds diagnostics, tests and
documentation. It leaves the product, production defaults and release approvals unchanged.

| Audience or claim | Decision | Evidence that would change it |
| --- | --- | --- |
| Local engineering demo with fictional data | Go | Keep practice labels visible and the transfer receive-only. Use the [included drive](atlas.md#try-the-included-drive). |
| Supervised field evaluation | Proceed with a defined test plan | Use a reviewed local directory, independent measurements and a real device. Treat predictions as estimates throughout. |
| Public Atlas planning release | Hold | Resolve the public candidate, data, usability and validation items below. An explicitly experimental release could narrow the advertised features. |
| Standalone Radio Loadout V1 | Separate hold | The [roadmap](../ROADMAP.md#v1-standalone-analog-programming) requires verified device read, backup, edit, write, readback and recovery for one exact setup. Atlas transfer ends at a Builder draft. |

## What works and where the evidence stops

| Capability | Evidence in the pilot | Limit to communicate |
| --- | --- | --- |
| Explore, maps and directory | Search, approved-only imports, deduplication, source and verification fields, saved sites | Five fictional DFW repeaters by default in Explore. A local or imported catalog is a snapshot. Atlas does not refresh stale records or confirm that a repeater is online. |
| Coverage, antennas, terrain and calibration | Two-way budgets, terrain profiles, frequency-dependent feedline and pattern losses, clutter, field offset and holdout errors | Coverage and Network keep a separate DFW grid and site list. Calibration is configuration- and direction-specific and is disabled for ITM. No independent field error distribution was available. |
| Network and emergency exercise | Multi-site overlap, gaps, net-control paths, preferred and alternate stations, co-located outage simulation, print layout and JSON | Up to 24 locations, one shared station profile. Exact coordinate and frequency distinctions cannot establish independent infrastructure. Simplex is recorded and unmodeled. Save the exercise separately from the Atlas project. |
| Routes and channel selection | Bundled drives, route planning, discovery of up to 24 candidates, selection of up to eight channels, gap and switching estimates | DFW and the Austin example have bundled data. Other routes depend on available records, downloaded elevation and land cover. Candidate limits and sample spacing can miss alternatives or brief gaps. |
| Projects and offline use | Reload, portable file validation, stale-write checks, shared cached tiles, canceled downloads and bad imagery | Keep the local server running. Browser storage can be lost. Live provider availability and offline performance on a phone remain unverified. Satellite imagery is online only. |
| GPS and switching | Simulated progress, denial, stale fixes, manual holds, minimum dwell and change thresholds | The selector suggests channels using route samples. It does not tune a radio. A simulated position cannot establish GPS accuracy or battery use on a drive. |
| DMR | Access metadata, talkgroup filtering, both directions of the link, adjustable fade bands and gaps | Estimated voice classes are uncalibrated. No bit error rate, slot occupancy, talkgroup activation or DMR channel programming. |
| ITM and 3D | Longley–Rice point-to-point reference checks, path comparisons, curved terrain, Fresnel geometry, camera controls and overlays | A matching numerical reference verifies computation for that input. Map resolution, site parameters and assumed losses still affect the forecast. |
| Satellites and HF | Orbit propagation, pass times, footprints, Doppler, illumination, F2 layer and band windows | Fictional default orbit. Use current elements for evaluation. HF is a monthly scenario with manual solar inputs. No live space weather or contact probability. |
| Builder | Direct single, saved and route transfers, compatibility preview, cancel, duplicate handling and rollback | Analog receive-only additions. DMR transfer is disabled. Memory reservations and the documented BF-F8HP PRO profile cannot establish device support. |

## Prediction accuracy

The following are **maximum absolute differences against stored reference values**
in this checkout. The reference programs were not run anew. The audit recorded
differences before the existing tolerance assertions.

| Comparison | Sample | Largest difference | Test limit |
| --- | --- | ---: | ---: |
| [NTIA point-to-point loss](../tests/js/atlas_itm.test.mjs) | 5 cases covering line of sight, diffraction and troposcatter | 0.004789 dB | 0.005 dB |
| [Skyfield pass events](../tests/js/atlas_orbit.test.mjs) | 4 passes, 12 rise, peak and set times at a 10° mask | 0.427 s | 1.1 s |
| [Skyfield peak elevation](../tests/js/atlas_orbit.test.mjs) | Same 4 passes | 0.004070° | 0.01° |
| [PyIRI foF2](../tests/js/atlas_hf.test.mjs) | 7 location, month, hour and solar-input combinations | 0.0005372 MHz | 0.002 MHz |
| [PyIRI M(3000)F2](../tests/js/atlas_hf.test.mjs) | Same 7 combinations | 0.0000399 | 0.0005 |

The [four new reference tests](../tests/js/atlas_reference.test.mjs) check a
flat 1 km path against linear-power Friis calculations, an uplink-only power
change, a directional antenna with cable and connector losses, a fixed
environmental loss, and calibration behavior. The synthetic calibration case
groups repeats and excludes a check within 100 m of a training observation.
A fitted +3 dB offset **increases** held-out RMSE from 1.00 to 3.16 dB.
A fit alone is insufficient evidence of improved prediction.

**Field accuracy remains unknown.** No observed signal-strength campaign,
DMR intelligibility study or real drive trace was supplied for this audit.
The reference errors above cannot be used as expected over-the-air errors.

### Proposed DFW validation run

1. Select verified local sites on both bands. Freeze the station profile,
   antenna, power, height, feedline, site data, model settings and terrain
   version. Record the radio and measurement method. Keep raw coordinates private.
2. Include open, wooded, suburban, indoor and obstructed locations on both
   sides of the predicted threshold. Keep repeated samples together. Reserve
   whole areas and a second drive for validation before fitting anything.
3. Record timestamped received dBm where available. Use separate site-side evidence
   for the uplink. Mark absent readings unknown. Record observed two-way outcomes
   independently and keep digital intelligibility separate from analog strength.
4. Compare unadjusted Atlas, calibrated Atlas and ITM on identical held-out
   paths. Report sample counts, missing fraction, bias, MAE and RMSE by band,
   direction and setting. Count predicted-covered failures and missed working
   links separately. For drives, compare gap locations and switch timing.
5. Define acceptable error and false-coverage limits for the intended claim
   before collecting the holdout results. Publish the scope and uncertainty.
   Retain a correction only if it improves the independent result. No numerical
   acceptance limit has been approved in this review.

## Builder integration

[Browser scenarios](../tests/e2e/atlas.pilot.mjs) exercise the included
Southlake–Austin drive. The generic six-channel plan returns **213.73 mi**
covered and **118.74 mi** with a different-frequency backup. Reserving 997
memories in the documented 1,000-memory profile leaves three slots. The plan
then reports **183.11 mi** covered and **24.37 mi** unknown. The exported
v2 draft contains TE2W, TE23 and TE25 with transmit disabled. These are
deterministic fixture outputs. They do not describe actual travel coverage.

The [merge tests](../tests/js/atlas_merge.test.mjs) and browser runs check
integer-Hz matching, first incoming choice on duplicate outputs, unchanged
existing channels, profile precedence, explicit review, cancellation, stale
drafts and failed saves. The linked Builder tab owns the draft. A JSON backup
restore is a separate replacement workflow. Preserve this distinction in
onboarding. The [production gate test](../tests/test_atlas.py) confirms the
normal production app hides Atlas even with the development flag set.

## Usability and accessibility

The default Route screen at 1440 × 1000 and 375 × 812 showed the Southlake
to Dallas example, the synthetic-data warning and **Plan a drive**. The narrow
layout put the map above the controls. Live position and switching required
scrolling. The offline basemap indicated partial street detail on the narrow
view. Explore, Coverage and Network panels fit their measured widths. No
document-level horizontal overflow appeared in the fourteen sampled states.

**Confirmed navigation defect.** At 800 CSS pixels the Explore, Coverage
and Network labels ran together. Browser text ranges extended beyond the
buttons for Coverage (3.4 px), Network (1.7 px) and Satellites (3.1 px).
The same three overhangs reproduced at 781, 960, 961 and 1010 px. Tests at
780 and 1011 px were clear. The page itself still fitted at all 15 sampled
widths between 320 and 1440. Inspect the [781–1010 px rules](../src/radio_loadout/web/atlas/hf.css)
and the shared [mode button sizing](../src/radio_loadout/web/atlas/coverage.css).
A temporary change to `flex: 1 1 auto` on the mode buttons in this width
range cleared all measured overhangs in the 15-width sweep. The trial
was confined to the browser session. Check the text bounds and spacing at both edges of
the breakpoint, including increased text size.

Keyboard spot checks at 375 and 1440 px confirmed that Enter opened
Emergency plan, Satellites and HF, and Escape returned focus to the
launching button in all six trials.

The Chromium axe scan used WCAG 2.0 and 2.1 A and AA tags. It flagged one
rule, `label-content-name-mismatch`, with serious impact. Counts below are
**element occurrences** by view. The same control can appear multiple times.

| View | 1440 × 1000 | 375 × 812 | Examples for review |
| --- | ---: | ---: | --- |
| Route | 2 | 2 | Home link and discovery pin |
| Explore | 11 | 9 | Home link, repeater rows and pins |
| Coverage | 8 | 8 | Home link and station profile buttons |
| Network | 6 | 6 | Home link and site pins |
| Emergency plan, Satellites, HF | 0 each | 0 each | No rule violations in these sampled dialog states |

For example, the [header](../src/radio_loadout/web/templates/atlas.html)
shows “Radio Loadout Atlas” while the link's accessible name is “Radio Loadout
home”. A [network pin](../src/radio_loadout/web/atlas/network-ui.js) can show
a frequency while its name says “Inspect TEST1E in Coverage”. This can make
voice selection by visible text difficult. Keep the visible label in the
accessible name, move extra explanation to a description where useful,
and verify the dynamic text after zoom and profile changes. Check every
reported example manually. This scan cannot certify accessibility.

**First-use study to run next.** Ask a new operator to identify practice data,
find a repeater, plan a drive, distinguish a gap from unknown coverage, cancel
a merge, then add one receive-only channel and reopen the project. Observe
without coaching. Record completion, mistakes, time and whether the operator
expects the radio to have changed. Repeat with keyboard and screen-reader
users. Test a physical phone with location denied, lost and restored. A desktop
viewport alone cannot resolve these questions.

## Performance

Five consecutive runs in fresh Chromium 158.0.8127.0 contexts on one Linux
runner, loopback development server, default practice data, 1440 × 1000.
No other audit suite ran during these measurements. Each run used the same
sequence with a fresh browser context and a warm server. The initial timing
starts at navigation and ends when the route download becomes enabled.
Other timings include the Playwright action and wait for its result.

| Operation | Median | Observed range |
| --- | ---: | ---: |
| Default route ready | 927 ms | 754–1,265 ms |
| Coverage overlay | 1,754 ms | 1,192–1,818 ms |
| Network 181 × 181 | 2,592 ms | 2,562–3,279 ms |
| Network 301 × 301 | 7,295 ms | 7,217–7,839 ms |
| Return to cached 181 × 181 | 117 ms | 70–166 ms |
| Choose Austin example after returning to Route | 717 ms | 474–1,294 ms |

At initial readiness the browser reported 86 resource entries with 8,006,384
encoded body bytes in every run and zero external HTTP(S) resource entries.
This figure excludes the navigation document and headers. It is not a cold
internet download estimate. Each sequence recorded 13–21 browser long tasks.
The longest observed task was 468 ms. Instrumentation did not attribute that
task to a specific function. These observations are a baseline, with no
agreed launch budget or evidence from a low-power phone.

Keep the finer grid opt-in. Profile the first calculation before changing
the model. Compare worker-based computation or a progressive preview against
the existing cached return. Require the same classifications and unknown
cells, cancellation of obsolete work and a responsive map while computing.

## Proposed order of work

The first two rows track existing release boundaries. The remaining rows are
engineering recommendations from this audit. Work on the data and field
evidence can proceed in parallel with software changes.

| Priority | Next action | Evidence to close |
| --- | --- | --- |
| Public release gate | Define the actual release audience and feature set. Keep the production flag off during review. | A candidate commit, approved delivery scope, a tested production access path, documented rollback, applicable notices and owner approval under the [release checklist](release-checklist.md#release-operations). |
| Public directory gate | Establish a reviewed starting region. Review [sources](../src/radio_loadout/web/atlas/ATTRIBUTION.md), provider limits and permitted caching for the intended deployment. | Permission and attribution records, dated verification, stale-record policy, correction owner, live-service failure tests and [regional approval](release-checklist.md#public-discovery-approval). |
| ATL-026 | Repair navigation and accessible names. Add continuous browser coverage for the pilot. | No text overhang at the tested widths, reviewed name matches, keyboard checks and a failing CI test if the issues return. Keep pilot and production configurations separate. |
| ATL-027 | Run the DFW validation plan and device trials. | Independent error metrics and drive results, GPS loss and reacquisition, storage pressure, outdoor screen usability and power impact on actual hardware. Narrow claims for unverified modes. |
| ATL-028 | Profile and improve the fine grid and initial load. | Agreed device targets, repeated measurements, responsive cancellation and output parity. |
| ATL-029 | Repeat the audit on the candidate and decide release scope. | Green applicable suites, documented remaining limitations, real-provider and offline checks, user acceptance results and an explicit go or hold decision. |

The [current CI browser job](../.github/workflows/ci.yml) runs the default
[production config](../playwright.config.mjs), whose pattern covers
`*.spec.mjs`. The [Atlas config](../tests/e2e/playwright.atlas.config.mjs)
selects a different set, including `atlas.pilot.mjs` and `*.atlas.mjs`.
A passing default browser job therefore provides no Atlas journey coverage.
Run the pilot in its own job with an adequate time budget and attach failed
test artifacts. Keep field results and coordinates out of those artifacts.

## Verification record

The audited product files matched the ATL-024 tree. The four new analytical
tests and the diagnostic script run alongside that code. Linux, Python
3.12.16, Node 24.24.0, Playwright 1.64.1 and axe-core 4.14.0. Browser runs
used a local Chromium executable override and the packaged Playwright
Firefox and WebKit engines. Narrow means a desktop engine at 375 × 812.
These results do not cover a physical phone or native Safari.

| Check | Result |
| --- | --- |
| Python | 1,045 passed |
| JavaScript | 609 passed, including four new checks |
| Ruff and JavaScript syntax | Passed |
| Chromium Atlas, desktop and narrow | 70 passed |
| Firefox desktop and WebKit narrow, selected Atlas journeys | 16 passed |
| Production configuration, Chromium desktop and narrow | 57 passed |

The extra engine sample covers direct route and single-site transfers,
network project restore, emergency planning, HF, ITM, satellite replay
and GPS switching on each engine. The complete Atlas browser matrix on
all engines remains a candidate check. The production suite exercises the
normal Builder, settings, presets, backups, accessibility and production
pages while Atlas is disabled. These are local results. No deployment, live
provider traffic test, user study, radio write or field trial took place.

### Repeat the checks

Use the [development setup and suite commands](atlas.md#integration-and-verification).
After installing the Playwright browsers, these commands select the browser
subsets used for this audit. Run each command from the repository root.

```sh
npx playwright test --config tests/e2e/playwright.atlas.config.mjs --project=chromium-desktop --project=chromium-narrow --workers=2
npx playwright test --config tests/e2e/playwright.atlas.config.mjs --project=firefox-desktop --project=webkit-narrow --workers=1 -g "direct route transfer|direct single transfer|projects restore network|HF plans|satellite passes|Network exercise|GPS switching|ITM compares"
npm run test:e2e -- --project=chromium-desktop --project=chromium-narrow --workers=1
```

For the [diagnostics](../scripts/atlas-audit.mjs), start the local Atlas
pilot on port 8000 with its default practice data. Leave the server running.
In another terminal, run each command separately. Avoid running other suites
during the timing sample. The optional environment variable `ATLAS_CHROMIUM`
selects a local Chromium executable.

```sh
node scripts/atlas-audit.mjs
node scripts/atlas-audit.mjs --layout
node scripts/atlas-audit.mjs --accessibility
```

The script prints one JSON object per line. Timings are milliseconds. Layout
reports text extending over 1 CSS pixel beyond its button and page overflow.
Accessibility reports group matching elements by rule and give examples.
Review the findings even when the diagnostic exits successfully.
