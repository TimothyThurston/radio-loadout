# Radio Loadout Atlas · ATL-029

Atlas runs on its own FastAPI page at `/atlas`. Start from the repository root
with the [development environment](../README.md) activated. In PowerShell run

```powershell
$env:RADIO_LOADOUT_ATLAS = "1"
python -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --no-proxy-headers
```

On macOS or Linux run

```sh
RADIO_LOADOUT_ATLAS=1 python -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --no-proxy-headers
```

Visit [Atlas](http://127.0.0.1:8000/atlas) or open it from the home page or
Builder. Use a current browser with gzip DecompressionStream support. To turn
the pilot off, stop the server, remove the environment variable and restart.
The production factory ignores the flag. Both the request host and the peer
must be local. Keep proxy header interpretation off.

## Try the included drive

1. In **Route**, open **Plan a drive** and choose **Southlake → Austin**.
   Leave the handheld station, six channels, 35 mi radius, 0.25 mi spacing,
   +10 dB minimum and Balanced switching at their defaults.
2. Open **Target radio**, choose the BF-F8HP PRO US V0.53 and enter 997
   used or reserved memories. Choose Callsign and four characters. This is a
   test preference. Atlas has no access to the actual device or free slots.
3. Apply the change and expand **Review loadout**. The expected aliases are
   TE2W, TE23 and TE25. Reserve all 1,000 memories to disable the export.

| Fictional example | Channels | Covered mi | Different-frequency backup mi | Gap mi | Unknown mi |
| --- | ---: | ---: | ---: | ---: | ---: |
| Generic | 6 | 213.73 | 118.74 | 0.00 | 0.00 |
| Three free memories | 3 | 183.11 | 15.00 | 6.25 | 24.37 |

Miles are independently rounded. Backup miles are a subset of covered miles.
Unknown means the model lacks a usable path or eligible site. A gap means
the evaluated links fell below threshold. These are simulated results with
fictional sites. Never program the practice fixtures for on-air use.

## Validate field observations

In **Coverage**, select **Atlas · Single knife edge** and open **Field
measurements**. To rehearse without recording a position, choose **Try 6
samples → Validate** on an empty fictional setup. Expect three calibration
locations, three matched checks and a proposed −5 dB offset. These are
generated data. The report never applies an offset to the map.

### Collect a DFW study

1. Under **Add site**, enter a verified local repeater. Check both
   frequencies, heights, powers, receiver thresholds, antenna systems and
   environment in Coverage. The notebook uses the bundled DFW grid. It
   requires a valid Atlas path at least 64 m from the site.
2. Before sampling, specify error and false-coverage limits, select separate
   calibration and validation areas, and reserve a second trip. Include both
   sides of the predicted threshold and record obstructed as well as clear
   paths. Keep repeats in the same group. Use a consistent receiver and
   measurement method for each study.
3. Under **Measure**, enter coordinates and local observation time or
   select **Use GPS** while stationary. Local sites support one browser
   position per request. Atlas rejects fixes older than 20 seconds, reported
   accuracy above 100 m or locations outside the grid. Review the time and
   accuracy. Optionally enter both coordinates of an independently known
   point at the same stop. Editing the position or time removes GPS metadata.
   A browser location can come from sources other than GPS.
4. Record **Downlink** at the station or **Uplink** from the site's receiver.
   Use measured dBm. For **Validation**, choose **No dBm reading available**
   if needed. Log actual two-way attempts separately as worked or failed.
   Leave untested links unknown. Record a contact once, even when logging
   both directions. Add the radio, method and conditions before logging.
5. Choose **Log reading** to add the observation and move the marker. Use
   **Log** to review entries. Choose **Save backup** or save a project
   before leaving. Browser positioning is separate from Route GPS. Logging
   explicitly retains the coordinates, fix time and optional reference.
   Backups, projects and CSV exports can contain precise positions and notes.
   Online tiles can disclose the map area. Keep study files private.

### Read the report

**Validate** groups the notebook by site, physical setup and direction.
Select a group and optionally filter checks by modeled environment.
The fit uses all calibration locations in that setup, averaging nearby
repeats and requiring at least three locations. Checks within 100 m of
any fit reading in that group are excluded. Area filters never refit the
model. This guard cannot prove independence between trips or setups.

Each eligible reading has equal weight in the report. The calibration
panel instead averages by location. The matched rows compare raw Atlas,
Atlas with the proposed offset when available, and NTIA ITM with fixed
defaults (50% reliability and confidence). All use the recorded hardware
and environment. ITM paths below 1 km and unavailable results are unknown.
All-available scores can describe different samples. Use matched scores
when comparing models. A blank score means no eligible observations.

- Bias is mean observed minus predicted dBm. MAE averages absolute errors
  and RMSE is the square root of mean squared error. All three use dB.
- A signal at or above the saved receive threshold counts as covered.
  **False** counts predicted coverage that failed. **Miss** counts
  unexpected successes. The separate two-way comparison requires a logged
  outcome and both predicted link margins at or above zero for a positive
  prediction. Missing dBm can still support that comparison. These tests
  cannot establish digital intelligibility or explain a failed contact.
- GPS error is horizontal distance to the supplied reference. Reported
  accuracy alone cannot establish actual error. Repeated stops, reference
  uncertainty and sparse samples limit conclusions.

**Print summary** produces a coordinate-free report containing the site ID.
**Save report JSON** includes the full selected group, even rows outside
the environment filter, exclusion labels, original values, setup, ITM
settings, bundled asset identifiers, warnings, GPS evidence and individual
predictions. Use the
notebook backup for restoration. Reports do not establish release readiness.
The [field protocol](atlas-v1-readiness.md#proposed-dfw-validation-run) still
requires independent observations, drive timing checks and device trials.

## Plan an emergency exercise

Open **Network → Emergency plan**. The practice exercise starts with the
current map point as net control and two fictional DFW field locations.
For your own repeaters, select local sites in Network first. Local exercises
start with just the control point. Pick a profile, propagation model and
minimum per link in Network. These settings apply to **every** operator.

1. Name the exercise and specify the operational period including time zone.
   Edit a location's role and decimal coordinates, or close the planner,
   move the Network station on the map and reopen. **Use map point** moves
   the selected location. **+ Add** creates a location at the map point.
   You can maintain up to 24 locations. **Make net control** moves a location
   to the top. Removing control promotes the first remaining location.
2. Check assignments for each team. On small screens use **View assignments**.
   A repeater must work in both directions at both control and the field
   location. Atlas ranks shared repeaters by the weakest of those four
   margins, breaking ties in catalog order. The control row shows control's
   own two-way reach. Counts include that row.
3. Choose preferred primary and backup repeaters if needed. Atlas honors
   usable preferences and otherwise selects automatically, reserving the
   backup where possible. Control may need to monitor several channels.
   **Simulate site loss** excludes the selected coordinates, promotes each
   affected team's assigned backup first and shows previous assignments.
   Select **No outage** to restore the baseline.
4. Add up to two coordinated simplex channels in fallback order, with mode
   and access details. Add check-in times, switching criteria and instructions
   for lost contact. Atlas records frequencies to the nearest hertz. It does
   not verify permissions, channel availability, hardware support or simplex
   range. Simplex never increases the modeled coverage count.
5. **Print plan** prints the displayed scenario, including simulated loss,
   station RX and TX frequencies, access details when known and instructions.
   **Save JSON** downloads the exercise inputs separately from Atlas projects.
   Use **Open** to recalculate against the current Network. The file omits
   the outage, predictions, radio setup and repeater catalog. Restore the
   matching Atlas project separately. Changed or missing preferred sites
   trigger a warning. Closing the dialog keeps edits in this tab only.
   Protect plan files and printouts containing operators and coordinates.

| Result | Meaning |
| --- | --- |
| With backup | Two qualifying repeaters with distinct coordinates, inputs and outputs |
| Primary only | At least one usable repeater, no qualifying alternate for this primary |
| Coverage gap | Every remaining repeater fails at least one required link, or all sites are down |
| Unknown | No known shared repeater and at least one unresolved candidate |

An unavailable path (for example outside the DFW terrain grid) cannot
qualify. A known failure at either end disqualifies that repeater even if
the other path is missing. Unresolved counts flag incomplete comparisons.
These point predictions do not model shared power, backhaul, interference,
access policies or actual equipment status. Confirm assignments and test
links before relying on a plan. Practice records are fictional. This tool
does not operate a radio, contact responders or modify Builder.

## Forecast HF bands

1. Open **HF**. The planner starts at the current Explore location or
   Coverage station and uses London as the example destination. **Use Atlas
   location** copies the current origin again. Enter decimal degrees with
   west and south negative. Choose a destination, type its coordinates or
   click the map to move B. The header shows short-path distance and initial
   bearing from A. Choose points at least 50 km apart. Exact antipodes lack
   a unique short path.
2. Select the UTC date. **Now** sets the date and hour from the computer
   clock. The map shows the sun, day and night, and the amber twilight zone.
   White dots mark F2 hop midpoints. The amber dot marks the hop with the
   lowest estimated maximum usable frequency (MUF).
3. Set a smoothed solar activity scenario. The default R12 of 85 is an
   example. Choose a smoothed sunspot number between 0 and 160 or the
   equivalent F10.7 flux in solar flux units (sfu). Switching units uses
   the PyIRI conversion F10.7 = 63.75 + 0.728 R12 + 0.00089 R12².
   No daily space weather or observed band reports are downloaded.
4. Select an hour in the 24-hour outlook or step with the arrows. A check
   marks the highest sampled band frequency at or below 85% of the estimated
   path MUF. Dark green marks lower candidates, amber marks samples above
   the target through the MUF, and slate marks samples above the MUF. A
   question mark indicates no valid estimate. If no listed band meets the
   margin, the planner shows no suggestion. Expand **Hop details and
   assumptions** for vertical E and F2 critical frequencies (foE and foF2),
   the M(3000) propagation factor, takeoff angle and MUF at each midpoint.
5. **Export CSV** downloads one row per UTC hour, including both coordinates,
   solar assumptions, hop count, limiting hop, estimated F2 MUF, target and
   suggested band. The file contains the entered locations. Settings last
   until page reload. The planner leaves projects, Builder and radios unchanged.

For a reproducible example, choose Southlake (32.9546, −97.14852) to London
on December 30, 2026 at 16:00 UTC and R12 85. The three-hop estimate is
about 25.3 MHz. The 85% target is about 21.5 MHz, so the suggested band is
15 m. At 00:00 UTC the same scenario suggests 40 m.

### How to read the estimate

The samples for 80, 40, 30, 20, 17, 15, 12 and 10 m are respectively
3.65, 7.1, 10.125, 14.2, 18.1, 21.2, 24.94 and 28.4 MHz. Each sample
represents one point in a band. The 85% margin is an Atlas planning rule.
It has no associated probability of contact. Check the local band plan,
operating privileges, current conditions and actual signals independently.

The browser evaluates monthly CCIR maps for foF2 and M(3000)F2 with a
fixed 2025.0 magnetic grid at 300 km. It interpolates or extrapolates the
two solar epochs at R12 0 and 100. Solar position and foE use the chosen
date. Atlas applies equations 2–6 of ITU-R P.533-14 at each hop midpoint.
Starting with a 4,000 km maximum hop, it tests up to 12 equal hops along
a spherical great circle. It accepts the first count where every hop fits
its local distance limit and has a nonnegative takeoff angle. The lowest
hop MUF sets the ceiling. This multi-hop rule is an Atlas approximation.
It omits the full P.533 mode selection, field strength and reliability
procedures. E-layer propagation, sporadic E, D-region absorption loss,
geomagnetic disturbances, local noise, terrain, antenna patterns, power
and receiver performance are outside this estimate.

The numerical data and coastline are bundled locally. See the
[model references and licenses](../src/radio_loadout/web/atlas/ATTRIBUTION.md#hf-propagation).
For maintainers, install PyIRI 0.1.7 in a separate Python environment and
run `python scripts/build_hf_pack.py` to regenerate the HF pack. The
installed Atlas app has no additional Python or network dependency for HF.

## Predict satellite passes

1. Open **Satellites**. The first view is ATLAS-1, a fictional practice orbit
   on December 30, 2026 UTC. Atlas uses your current Explore location or
   Coverage station and starts at an assumed 200 m above sea level. With the
   default Southlake location and 10° minimum elevation, look for four
   passes. Atlas opens the highest pass near 12:42 UTC.
2. Choose a pass to jump to its highest elevation. Drag the slider toward
   rise and set. As the satellite approaches, the predicted downlink moves
   higher and the ground transmit correction moves lower. **Play** replays
   a selected pass at 10×. **24 hours** switches to a full-day timeline
   with 120× replay. The pass list marks clipped windows as Start or End.
   A set on the following date is marked +1 d.
3. Choose **Plan & import**. Paste a two-line element set (TLE), with
   or without its name, or load a text file or a CelesTrak GP JSON object
   or array. Select one object at a time. Imports accept up to 512 objects
   and 512 KiB. For catalog numbers beyond five digits use GP JSON.
   [CelesTrak orbital data](https://celestrak.org/NORAD/elements/) is an
   optional external link. Atlas never fetches current elements automatically.
4. Enter the observer latitude, longitude (west is negative), height above
   sea level and minimum elevation. **Use Atlas location** copies coordinates
   again. Check the observer height separately. Replace the practice downlink
   and uplink with independently verified nominal frequencies in MHz. The
   elements do not specify the radio service, operating mode or frequencies.
5. Choose **Epoch** to start near the reference time of the elements, or
   **Now** for a current window. All dates and times are UTC. Select
   **Predict passes**. For imported elements, **Track now** follows the
   computer clock once per second, recalculating the 24-hour window if
   necessary. It stops when the window ends, you select another time, edit
   the plan or close the dialog. It predicts motion locally from the elements.
   There is no spacecraft telemetry feed.

The world map shows half an orbital period behind and ahead of the cursor.
The green footprint marks sea-level locations where the satellite meets the
selected minimum elevation on the WGS84 ellipsoid. Observer height can shift
visibility slightly. The station sky plot looks up with north at the top,
east on the left, the horizon at the edge and zenith at the centre. The
blue and amber ends mark the start and end of the selected arc. A satellite
below the horizon has no sky marker.

**Prediction limits.** Atlas uses satellite.js SGP4, UTC as an approximation
to UT1, Earth rotation and a fixed ground station. It samples at 30-second
intervals and refines pass peaks and mask crossings. It warns when any
part of the window is more than three days from epoch and rejects windows
extending over 14 days from epoch. These are planning limits. Orbit changes
and stale elements can cause errors earlier. TLEs require matching numeric
IDs and valid checksums. GP JSON expects Earth, UTC, TEME and SGP4 data
with motion derivatives and BSTAR, for epochs from 1957 through 2056.

Range rate is positive when receding. For a radial rate v and light speed c
in km/s, the estimated RX frequency is the nominal downlink times (1 − v/c).
The ground TX estimate is the nominal uplink divided by that same factor.
The display rounds to hertz. These independent first-order estimates omit
radio tuning steps, oscillator errors, transponder translation, atmospheric
effects and signal travel time. The footprint predicts geometric visibility.
It excludes terrain, link budget and satellite operating status.

The session stays in tab memory and clears on reload. Satellite planning
makes no changes to Atlas projects, saved repeaters, the [Builder ISS
preset](satellite-presets.md) or any radio. See [the data and software
credits](../src/radio_loadout/web/atlas/ATTRIBUTION.md#satellite-passes).

## Inspect a link in 3D

1. Open **Coverage**, choose a repeater and station profile, then click the
   map to place the station. **View 3D terrain** becomes available when the
   selected link has a valid terrain profile. The RF layer can finish loading
   while you inspect the path.
2. Drag to rotate, scroll or pinch to zoom, and Shift-drag or use two fingers
   to pan. With the canvas focused, use the arrow keys to rotate, plus and
   minus to zoom, and 0 to reset. **Profile** opens a side cutaway. **Top**
   looks straight down with the repeater on the left. **Orbit** restores
   the initial camera. **Cutaway** removes the near half of the terrain.
3. Choose the downlink or uplink frequency in **Signal path**. The white
   line connects the antenna tips. The gold envelope shows the first Fresnel
   zone at that frequency. Switch to the inner 60% or hide the envelope.
   The ground trace turns gold where terrain enters the inner zone and red
   where it reaches the direct ray. The guides remain visible through terrain.
4. Move the **Path inspector** slider to read a sample. **Tightest point**
   selects the lowest ratio of direct clearance to first-zone radius among
   interior samples, the dominant edge in the Atlas model. On the default
   TEST1N handheld example, terrain rises about 8.3 m above the ray roughly
   19.28 mi from the site. Try **Cutaway** and **Elevation only** here.
5. Choose a two-way class, directional margin, both-zone clearance or
   downlink environmental loss under **RF overlay**. Each layer uses the
   Coverage grid and its existing legend. Close with Escape or the × button
   to change the station, antennas or propagation settings.

Ground elevations are metres above sea level. Antenna labels are metres
above local ground. Direct clearance is antenna-to-antenna ray height minus
ground and the Atlas 4/3-Earth bulge. The 60% clearance additionally subtracts
0.6 times the local first Fresnel radius. Negative values mean intrusion.
The inspector measures one point. A clear sample does not guarantee a clear
link or a positive link margin. With Longley–Rice selected, RF predictions
use ITM while the geometric guides retain the same Atlas reference as the
2D profile.

The viewer renders a corridor around the current single Coverage link in
the browser using the existing DFW elevation pack. It makes no new network
requests. The mesh uses the original profile samples along its centre and
samples the surrounding slopes separately. Overlay colours follow nearby
mesh vertices and are approximate at cell boundaries. Areas without RF
samples keep their elevation colours. Missing terrain leaves gaps. Vertical
exaggeration scales heights visually from 1× to 80×. It leaves calculations,
saved settings and exports unchanged. Camera and layer changes last until
the dialog closes.

## Compare propagation models

Open **Propagation** at the top of **Route**, **Coverage** or **Network**.
Choose **Longley–Rice · NTIA ITM** and **Apply model**. The choice applies
across all three views, including DMR plans. Changes recalculate results and
stop active GPS tracking or simulation. Choose **Atlas · Single knife edge**
to return to the default. Existing projects reopen with the original model.
New projects retain the selected model and its settings.

### A two-minute example

1. Start with the included Southlake → Dallas route and default radio
   settings. Select ITM and set **Reliability** to 90%. Leave confidence
   at 50% and apply. Scroll to **Two-way coverage comparison**.
2. On this fictional 29.66 mi drive the reference run predicted 23.80 mi
   meeting the +10 dB minimum with ITM and 29.66 mi with Atlas. The two
   calculations use the same selected sites and known samples. Changing
   the active model can also change the sites selected by discovery.
3. Open **Coverage** and click the map to move the station. **Path loss
   comparison** shows downlink and uplink losses before antenna, power
   and local environment adjustments. A positive ITM − Atlas value means
   ITM predicts a weaker signal. Inspect the propagation mechanism,
   terrain irregularity and surface refractivity next to the comparison.
4. Open **Network** to compare the best two-way margin at the marker.
   Each model can choose a different winner among the same sites.

### Settings and interpretation

| Input | Starting value | Meaning |
| --- | --- | --- |
| Radio climate | Continental temperate | One of seven statistical climate regions |
| Sea-level refractivity | 301 N-units | Sea-level reduced refractivity used to compute effective Earth curvature |
| Polarization | Vertical | Orientation used for ground reflection |
| Relative permittivity | 15 | Ground dielectric property |
| Conductivity | 0.005 S/m | Ground electrical conductivity |
| Reliability | 50% | Time percentage used for the loss prediction |
| Confidence | 50% | Percentage across situations for that time percentage |

These are illustrative planning assumptions. Select values appropriate to
the path. A 90% reliability input does **not** establish 90% measured uptime
or a 90% chance of making a contact. The model uses static climate inputs
and has no live weather, interference or receiver traffic data.

Atlas samples the same great-circle terrain approximation in both models,
at equal intervals of at most 100 m. ITM gets the uncurved ground elevations
and terminal heights above ground. The return path reverses the elevations,
swaps heights and uses the repeater input frequency. ITM point-to-point
confidence/reliability mode uses mobile variability with location variability
eliminated (`mdvar = 12`). ITM calculates the complete basic transmission
loss including free space, diffraction and troposcatter where applicable.

The station power, antenna, feedline and local environmental calculations
are shared. The Atlas environmental adjustment still uses the original
edge geometry to estimate clutter credit. ITM replaces the original path
loss once. The terrain chart and Fresnel clearance retain the 4/3-Earth
Atlas geometry for comparison. Their edge marker is independent of the
ITM propagation mechanism. Field notebook adjustments are specific to
Atlas and remain saved but inactive under ITM.

Atlas treats paths shorter than 1 km, missing terrain, invalid results and
model errors as unknown in ITM mode. Unknown mileage is excluded from both
sides of the route comparison. ITM warnings retain usable results. Coverage
identifies the warning type, and Route reports the distance where any
compared link carries a warning. Review those assumptions before relying on
a prediction. See the [NTIA warning flags](https://github.com/NTIA/itm/blob/62168e686e8af4a234cf3f8067d80b543a5d52ef/include/Warnings.h)
for the numeric masks in the exports.

The profile CSV preserves each model's loss and each direction's warnings.
Network and route CSV files identify applied ITM settings. Station and
route sample CSVs include comparison margins and combined flags. The
browser loads the local WebAssembly module on first use. Keep the local
server running for offline planning. A failed module load leaves the prior
model in place. The default mode works without WebAssembly.

### Verify or rebuild ITM

The repository includes a ready-to-use module. The [NTIA source and
release notice](../src/radio_loadout/web/atlas/ATTRIBUTION.md#longleyrice-propagation)
identify the upstream revision and modifications. The optional rebuild
uses Zig 0.13.0 on Linux and a clean NTIA checkout. The builder verifies
the combined source digest before compilation.

```sh
git clone https://github.com/NTIA/itm.git ../ntia-itm
git -C ../ntia-itm checkout --detach 62168e686e8af4a234cf3f8067d80b543a5d52ef
python scripts/itm/build.py ../ntia-itm --output /tmp/atlas-itm.wasm
cmp /tmp/atlas-itm.wasm src/radio_loadout/web/atlas/itm.wasm
node --test tests/js/atlas_itm.test.mjs
npm run test:atlas -- itm.atlas
```

The five [NTIA examples](https://github.com/NTIA/itm/tree/62168e686e8af4a234cf3f8067d80b543a5d52ef)
in `tests/js/fixtures/itm` use terrain profiles from `pfls.csv` and expected
losses from `p2p.csv`. The tests require agreement within 0.005 dB, covering
line of sight, diffraction and troposcatter. Agreement with the model is
separate from field validation.

## Model DMR voice coverage

1. Start with **Route → Repeater discovery → Plan DMR coverage**. From the
   default directory this opens **DMR practice · Texas**. The 15 fictional
   records describe 12 sites. Three sites also have a second talkgroup.
   Changing directories clears stars and turns off online map tiles.
2. Choose **Practice · TG 91** or **Practice · TG 3100**. Leave **Any code**
   and **Either slot** to permit different access settings along the drive.
   To require a particular configuration, select a color code and time slot.
   Atlas checks exact network and talkgroup matches before ranking candidates.
3. Set **Radio RX** for the downlink and **Repeater RX** for the uplink.
   Use whole numbers from −140 through −60 dBm. Both start at −116 dBm as
   illustrative values. Use documented receiver data where available. The
   repeater setting applies to every candidate in this analysis.
4. Choose **Find repeaters**. The default **Generic** target skips hardware
   checks. For your own limits choose **Target radio → Custom radio → DMR
   only** and specify both frequency ranges, memory and power limits. The
   analog BF-F8HP PRO profile excludes DMR sites.
5. Scrub the route to see predicted receive power in both directions, color
   code (CC), time slot (TS) and talkgroup (TG). Use **Map colors → DMR voice**
   for the quality bands. **10 mi voice coverage** draws an 81 × 81 grid
   around one modeled site using available terrain. The overlay makes no
   terrain requests. Choose **Route only** to return to the drive.

To see all four modeled bands on the included **Southlake → Dallas** drive,
keep **Practice · TG 91** and change only **Repeater RX** to −90 dBm.
This deliberately high threshold is a demonstration setting.

### Read the prediction

Atlas reuses the terrain, antenna, environmental loss and power calculations.
For each direction it subtracts the corresponding receiver threshold from
the predicted received power. The smaller of the two margins determines
the voice band. The fade range accepts 2–20 dB in whole steps. With the
default range of 6 dB the bands are

| Weaker link margin | Display |
| --- | --- |
| At least 6 dB | Clear |
| 3 dB to below 6 dB | Marginal |
| 0 dB to below 3 dB | Breakup risk |
| Below 0 dB | Below threshold |
| Insufficient path data | Unknown |

Changing the fade range moves the clear boundary and the halfway point.
For example, a +7 dB link can show **Clear** and still miss the route's
+10 dB minimum. The route planner and channel switching keep their own
minimums. The voice display follows the planned primary. In a known gap it
shows the strongest in-range link among the modeled plan sites for diagnosis.
If no channel qualifies anywhere, Atlas retains up to eight candidates for
inspection without assigning channels. Missing coverage stays unknown.

These are uncalibrated planning bands. Atlas does not estimate a bit error
rate, simulate the codec, query network activity or check dynamic talkgroup
activation, slot occupancy or permissions. Verify the details with the
operator. GPS and simulation provide suggestions only.

**Channel CSV** lists access details for each planned channel. **Itinerary
CSV** identifies the primary configuration. **Samples CSV** adds voice site,
quality and predicted power. Saved projects include the approved directory
and DMR settings. Builder transfer and RX loadout export are disabled for
DMR. No codeplug is produced.

### Supply a DMR directory

Choose **Download example JSON** with the DMR practice directory selected.
Use **Import catalog** or the loopback directory setting below. Atlas accepts
an Atlas-only `schema_version` of `2` with the same records array and review
rules as [v1](repeater-directory.md). FM and NFM records remain unchanged.
For each DMR configuration, give the row a unique ID, set `mode` to `DMR`,
omit both tone fields or set them to null, and add this `dmr` object.

```json
{"network": "Practice", "talkgroup": 91, "color_code": 1, "slot": 1}
```

The network is a case-sensitive identifier of 1–32 ASCII characters.
Start with a letter or digit. Subsequent characters may also be a dot,
underscore or hyphen. Atlas accepts integer talkgroups 1–16777214, color
codes 0–15 and slot 1 or 2. All four fields participate in duplicate
detection. In a mixed directory explicitly choose **DMR** to plan a digital
route. **FM + NFM** selects analog records only. The standalone directory
CLI and Builder keep their existing catalog format.

## Try channel switching

In **Route → Channel switching**, choose **Simulate** to try the current
loadout without granting location access. The orange marker starts at mile
zero. **Play** advances a virtual drive at 60 mph. At 60× playback, one
second on screen represents one mile of driving. Changing playback speed
does not change the modeled drive or dwell time.

- **Step** advances to the next route sample. **Pause** freezes the virtual
  clock. **Reset** returns to the start. Dragging the strip replays from
  the beginning with the current settings and selection. **Exit** restores
  the original distance slider. The strip colors still show the planned route.
- The panel shows the selected channel, predicted two-way margin and reason
  for the choice. A white outline marks the selected repeater on the map.
  The change count includes direct moves between channels. The first choice
  and reacquisition after a gap do not count.
- Choose **Hold** on a loadout channel in **Selection** to override automatic
  selection. If that channel becomes unusable, Atlas displays no selection
  and waits for it to qualify again. Choose **Automatic** to release the
  hold and immediately pick the strongest eligible channel.

For live operation, exit simulation, enable **Auto-select with GPS** and
choose **Start GPS** while parked. The selector replaces the fixed plan's
channel suggestions. It evaluates each valid position using the RF sample
at that route distance. A missing, stale, off-route or ambiguous fix clears
the choice. Stopping GPS or recalculating the route clears the hold and
turns off automatic selection. With automatic selection off, GPS displays
the original route plan.

### Adjust switching behavior

Open **Settings** in the switching card or map panel. Atlas considers only
the channels in the route loadout, including planned backups. Each score
is the smaller of the predicted downlink and uplink margins. Results can
differ from the route planner, which can optimize over the whole trip.

| Setting | Default | Effect |
| --- | --- | --- |
| Extra margin | 0 dB | Add 0–30 dB to the route minimum for both links. |
| Switching lead | 3 dB | Require a stronger channel to lead by at least 0–20 dB. This hysteresis reduces repeated changes near a tie. |
| Minimum dwell | 30 s | Keep a usable choice for 0–600 seconds before switching for a stronger link. |

For example, a move from +14 to +16 dB falls short of the default lead.
A move to +17 dB qualifies once the dwell time has elapsed. Ties keep the
current channel. If that channel drops below the minimum, automatic mode
can switch immediately. A gap, unknown prediction or lack of qualifying
channels clears the selection.

Projects save the three settings. Older projects use the defaults. Holds,
playback position, live selections and GPS activation stay out of saved
files. This feature changes only the Atlas display. It does not edit Builder
channels, send commands to a radio or transmit.

## Track a route with GPS

1. While parked, select a drive or import a track in **Route**. Check the
   direction, repeater choices and predictions. A sketch connects waypoints
   directly, so actual roads may leave the planned line.
2. Once analysis finishes, choose **Live position → Start GPS**. Allow
   location access when prompted. Until then the distance slider works
   without location access. Tracking is optional for each session.
3. The blue dot shows the browser position. The arrow indicates direction
   of travel. The panel shows speed in mph and heading in degrees from
   north when supplied. A dash means unavailable. Coordinates and reported
   accuracy appear under **Live position**. Use **Fit route** to return
   to the whole trip after zooming.
4. The white tick on the coverage strip shows progress. Read the distance
   traveled along the planned line, percent complete and miles remaining.
   Atlas shows the suggested repeater and output frequency, the distance to
   the next planned change or resumption, and the next gap and unknown
   segment when present. These are predictions in the planned direction.
   Atlas does not measure reception, reroute or change radio channels.
   The included examples are fictional. Keep practice channels off the air.
5. **Stop GPS** clears the live display and returns to the manual slider.
   Hiding or leaving the tab, leaving Route, starting a sketch, reopening
   a project or recalculating a plan also stops tracking.

Atlas projects each fix onto the nearest part of the route. It uses recent
progress to resolve crossings when possible. Guidance pauses if a crossing
is ambiguous, the location is over 150 m from the route, reported uncertainty
exceeds 100 m, a fix expires after 20 seconds, or location updates fail.
A fresh usable fix resumes guidance. After permission denial, check the
browser's location settings and choose **Start GPS** again.
The position can come from a browser location service with limited accuracy.
This feature is for radio planning. Use a separate navigation system.

Route keeps live coordinates in the open tab and does not send fixes to the
server, save a track or include live progress in projects or exports. The
manual cursor and map controls stay independent. Online tiles still share
the visible map area with their providers. Browser and OS location providers
may need connectivity. For offline use, prepare the route and downloads in
advance and verify positioning on the intended device.

## Download offline maps and terrain

Keep the local Atlas server running. The browser can reopen saved maps and
analyze a saved drive without internet access. New online address searches,
driving directions and downloads still need a connection.

1. For a trip, finish the route and choose repeaters first. Open **Route →
   Offline maps & terrain**. Select a corridor extending 1, 3, 5 or 10 miles
   to each side. To save a region instead, pan and zoom the map and choose
   **Layers → Offline maps & terrain → Visible map**.
2. Choose a name and select Streets, Shaded relief or Aerial. Maximum zoom
   10–14 controls the most detailed saved level. The preview includes
   overview levels down to zoom 5. Beyond the saved detail, Atlas can enlarge
   the closest local parent tile. Satellite remains online-only.
3. Check **Elevation and land cover** for route analysis. Choosing **None**
   for the basemap saves only propagation data. A route download adds the
   elevation paths and terminal cover needed for the current repeater
   candidates, even outside the selected map strip. A visible map download
   covers the view with a small sampling margin. The DFW grids and bundled
   Austin data count as available.
4. Review the file counts, approximate additional size and providers before
   choosing **Download area**. This action contacts the listed providers
   even when online map tiles are off. Tile coordinates can reveal the
   approximate location of a trip or site. Opening the preview is local.
   **Save area** reuses data without making a new request.
5. Wait for the saved message. [Save the project](#save-and-reopen-projects)
   separately for the route and station settings. Before departure, reopen
   it with internet access disabled, check the map along the drive and look
   for unknown sections. A download cannot fill missing source pixels or
   guarantee a usable radio link.

### Manage local copies

Open the same dialog to view downloads, dates, layers and storage use.
**View** centers the saved basemap in Explore with online tiles off.
**Remove** previews the amount freed and asks for confirmation. Files used
by another download stay available. Close and reopen the dialog to pick up
changes from another tab. To refresh an area, remove the downloads sharing
its tiles and download it again.

- Atlas stores up to 50 named downloads and 128 MiB of unique tile data in
  IndexedDB for this browser profile, host and port. Browser limits can be
  lower. Site data can be evicted or cleared. Projects and downloads have
  separate storage. Downloaded tiles are excluded from project JSON.
- Each download allows up to 360 basemap tiles, 320 extra terrain locations,
  512 stored entries and 512 new requests. Atlas runs at most two download
  workers per tab. Zoom in, reduce detail or divide a long route if needed.
  The estimate uses 64 KiB per map image and decoded array sizes for RF data.
  Actual file sizes vary. Canceling or encountering a missing file or quota
  error leaves the previous downloads intact.
- The existing **Load missing data online** action keeps temporary terrain
  in this tab. Save an area to retain those results. **Clear temporary tiles**
  leaves named downloads intact. After changing sites, search radius or route,
  check for missing terrain again. Regional rasters serve Route analysis.
  Coverage and Network still use their local DFW model.

## Save and reopen projects

Choose **Projects** in the top bar. On a narrow screen, use the folder icon
beside the star counter. **Saved** shows starred repeaters in the current
workspace. **Projects** manages whole planning sessions.

1. Apply any radio or coverage changes and finish or cancel a route sketch.
   Enter a project name, for example `Austin weekend`, and choose **Save**.
   Wait for the saved message. Use a different name for a separate copy.
2. To resume later, visit Atlas at the same address and port in the same
   browser profile. Choose **Projects → Open**, review the summary, then
   **Open project**. Opening replaces the current workspace, including the
   field notebook. Save any work you want to keep first.
3. Save again to record later changes. Reusing a name prompts before
   overwriting it. **Delete** asks for confirmation and removes only the
   browser copy. If another tab changes a listed save during review, Atlas
   refreshes the list and asks you to try again.

### Portable copies and privacy

**Download JSON** exports the current named workspace, including changes
since the last save. **Open JSON** validates an Atlas v1 project up to
16 MiB and shows a preview before opening it. Choose **Save** afterward
to keep the imported project in this browser. A project is separate from
a Builder backup, field notebook export or repeater catalog.

Saving is manual. Atlas opens with the included drive on each visit.
Browser saves use IndexedDB for the current origin. Different ports, or
switching between `localhost` and `127.0.0.1`, give separate lists. Private
browsing, clearing site data or browser storage limits can remove saves.
Keep a downloaded backup, especially before changing browsers. JSON works
when browser storage is disabled.

Treat both copies as private. They can contain exact locations, travel
routes, timestamps, notes and every approved record in the active
directory. Anyone with access to that browser profile or the file may be
able to read them. Check source redistribution rights before sharing.
Project operations run locally and do not send changes to Builder.

### What reopens

| Area | Saved inputs |
| --- | --- |
| Explore and map | Search center and filters, ordered stars, selected site, active directory snapshot, map style, labels and view |
| Route | Geometry, drive endpoints and estimates, cursor, report, manual sites, discovery filters, channel budget and switching settings |
| Radio | Target profile, memory reservations, custom limits and naming preferences |
| Coverage and Network | Station and repeater settings, antennas, feedlines, environment, marker, selected sites, thresholds and overlays |
| Field notebook | Local sites, raw readings, notes, validation groups and applied corrections |

Atlas recomputes calibration from the saved readings and recalculates
predictions from available terrain. Downloads of terrain and map tiles
are excluded. Reload missing terrain explicitly if a route shows unknown
coverage. Online tiles start off after opening. A saved directory represents
the records at save time. Reselect the current source in Directory to
check for updates. Changing directories clears the current stars.
Unapplied forms, unfinished sketches, Builder drafts, tab links and live
device state are excluded.

## Use the independent repeater directory

In **Explore → Directory**, choose **Import catalog**, select a
[reviewed JSON file](repeater-directory.md) and choose **Use directory**.
The file is read in the tab without uploading it. **Download example JSON**
provides fictional data for testing. Atlas starts with practice sites and
does not include a live listing service.

To make a reviewed file available from the local development server instead,
keep it outside the repository. For Atlas v2, omit the v1 CLI validation
command and load the file through Atlas. In PowerShell run

```powershell
$env:RADIO_LOADOUT_ATLAS = "1"
$env:RADIO_LOADOUT_ATLAS_CATALOG_PATH = "C:\RadioData\repeaters.json"
python -m radio_loadout.repeater_directory $env:RADIO_LOADOUT_ATLAS_CATALOG_PATH
python -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --no-proxy-headers
```

Choose **Local reviewed directory** in the same menu. Only this choice
requests the snapshot from the read-only loopback endpoint
`GET /atlas/directory`. It returns approved rows and the number excluded.
The server operator sets the path. Builder's ZIP lookup has a separate
`RADIO_LOADOUT_REPEATER_CATALOG_PATH` setting. Set both paths explicitly
to use the same source. Reload Atlas and reselect the directory to pick up
changes to the file.

### Search and review sites

- Use **Find city, ZIP or coordinates** to search offline in the contiguous
  US. Try `Austin, TX`, `78701` or `30.27, -97.74`. Distances are straight
  lines from the chosen point. Narrow results by radius, band, mode, site
  name, callsign, record ID or output in MHz. Results appear nearest first,
  100 at a time. A different search center leaves the station unchanged.
- Select a site to inspect its sources and verification dates. Matching
  callsign, coordinates, input and output frequencies, mode, tones and any DMR access
  fields produce one result. The latest verification wins, with the lowest record ID
  breaking ties. All source references remain visible. Distinct sites with
  the same output carry a warning and can be compared before sending.
- **Route → Settings** uses the same directory. Automatic discovery tests
  up to 24 candidates along the drive for up to eight channels, one per
  output. Compare sources in the candidate list. The channel CSV includes
  the chosen source and date. The radio review JSON retains matching sources.
- Applying a different directory clears stars and turns off online map
  tiles. Save results before switching or reloading. Coverage, Network and
  the field notebook keep their separate station data.

### What approval means

Both paths check the full v1 or Atlas v2 catalog, up to 5 MiB and 10,000 records,
before excluding pending and rejected rows. Duplicate IDs, future dates
and missing verification dates on approved rows invalidate the file.
Keep practice and actual listings in separate files. A failed import or
a file with no approved sites leaves the current selection intact.

Approval comes from the catalog maintainer. Atlas does not independently
verify access, expire older dates or monitor live status. Confirm the
source and operating details before use.

## Send channels to Builder

Use analog sites only. A saved set containing DMR records cannot be sent.

Start from **Builder → Atlas** to review against the channels and radio
settings in that specific Builder tab. Keep both tabs open. When starting
from Atlas directly, the first send opens a new Builder tab. It restores the
usual locally saved channel draft. Profile and settings choices in another
Builder tab stay in that tab.

1. In **Explore**, select a site and click **Send repeater to Builder**.
   Alternatively, star sites and click **Send all saved to Builder**. This
   includes starred sites hidden by search filters, in the order saved.
   In **Route**, wait for automatic discovery and use **Send route to Builder**
   to keep the planned primary and backup order and the generated aliases.
2. Switch to the linked Builder tab. Check the counts, names, frequencies,
   modes and any compatibility notes. The preview shows a snapshot. If you
   change your selections in Atlas, cancel and send the new list.
3. Choose **Add channels** to append and save, or **Cancel** or Escape to
   leave the draft untouched. Builder never replaces an edited card. The
   single untouched starter card is reused for the first addition.

Builder compares receive frequencies in integer Hz. Existing channels win
even when names, modes, tones or transmit settings differ. For two incoming
sites on the same output, the first wins. Remove a star or change the
selection in Atlas and resend to choose the other one. A repeated transfer
with no new frequencies cannot be applied.

The preview checks the combined loadout with the local compatibility service.
Fix unfinished channels or blocking errors and resend. The selected Builder
profile takes precedence. With Generic selected, the documented Atlas profile
can be used for this check alone. Custom Atlas profiles are local planning
constraints. Their memory limits are checked, but they are not installed in
Builder. Reserved memories limit new additions and the combined list must
fit total capacity. No frequency, tone or power from an existing channel
is changed. New channels have transmit disabled and no access tones.

### If the preview does not open

Use two tabs in the same browser and origin. Allow a new tab for the first
send, or open Atlas from the intended Builder. The tabs use BroadcastChannel
and a random pairing ID in a URL fragment. Transfers use browser memory.
Channel data stays out of URLs. Builder sends the combined channel fields
and review target to the local server for validation. Route geometry and
field records stay in Atlas. A reload or closed tab can break the pairing.
Check other tabs if the saved draft has changed, back up important work and
reopen Atlas from the intended Builder before retrying.

## Builder and data boundaries

- **Download RX loadout** still produces a receive-only JSON file. **Import
  Backup** replaces the Builder loadout after confirmation. Back up existing
  work before using that alternative. **Save radio review** is a separate
  report and cannot be imported as a loadout.
- The documented pilot exports v2 with the host profile and an empty settings
  plan. Generic and custom radio limits export v1. Atlas validates drafts with
  Builder's current backup, settings-plan and loadout scripts. It never writes
  to a device, assigns memory slots or automatically saves to Builder.
- The five bundled DFW sites and seven synthetic corridor sites are practice
  data. The optional Builder catalog override stays separate. Save a project
  before reloading to preserve applied inputs. Named offline downloads
  persist separately. Both projects and exported files can reveal locations.
- Atlas serves its scripts, styles, 55 images and compressed packs under
  `/atlas/files/`. The home page and Builder do not fetch these assets.
  The initial map has partial offline imagery. Outside that footprint the
  background can be blank even when the route has terrain data.
- Online tiles start off. Turning them on shares the viewed area with USGS
  or EOX. **Search online** sends the selected field to Photon. Online driving
  routes send both coordinates to the OSRM demo service. **Load missing data
  online** requests tiles from AWS and Microsoft Planetary Computer, which can
  reveal areas along the route and near stations. Providers see the network
  address. The three included drives need no external services.

## Grid performance and verification

Atlas starts the two DFW terrain and land-cover requests during page setup.
It waits to request the bundled Austin corridor until a route needs data
outside DFW or the offline manager checks available files. Regional terrain
interpolation reads the four neighbors directly when all four are inside
DFW. At the edge it still checks adjacent tiles and preserves missing data.

**Coverage** and **Network** calculate strips of 16 rows in same-origin
workers. The default Network study stays at 181 × 181. Select **Finer grid**
to request 301 × 301. The map and station readings remain available while
the overlay builds. A new study cancels unfinished work. The overlay and
grid export become available only after the complete result is ready.
Changing the margin threshold reuses the finished site layers.

Each worker gets its own copy of the DFW arrays (18.75 MiB before working
buffers). Atlas uses one worker below four reported logical cores or below
4 GB of reported device memory. It uses at most two workers and releases
idle workers after 45 seconds. If the browser blocks a worker, a strip
fails or its 30-second timeout expires, Atlas runs the same calculation
in the foreground with periodic breaks for input. The fallback, route
analysis, discovery and DMR overlays check elapsed time between units of
work and yield after roughly 8 ms. A single expensive unit can take longer.

### ATL-028 measurements

Five runs per revision on the same Linux runner with Chromium 158.0.8127.0,
1440 × 1000, the local development server, fresh browser contexts and the
bundled examples. The comparison starts at ATL-027 (`5f82812`). Timings
include Playwright actions and waits. Ranges show the fastest and slowest
runs. These are observations on a shared host. They do not establish a
device budget or a performance guarantee.

| Operation | Before median (range), ms | After median (range), ms |
| --- | ---: | ---: |
| Default route ready | 1,385 (1,246–1,760) | 1,210 (883–1,906) |
| First Coverage overlay | 1,972 (1,496–2,113) | 1,827 (1,256–2,784) |
| Network 181 × 181 | 3,663 (2,840–3,819) | 2,145 (1,908–3,455) |
| Network 301 × 301 | 8,952 (5,696–10,103) | 3,981 (3,019–5,585) |
| Cached 181 × 181 | 107 (91–295) | 91 (71–161) |
| Choose Austin drive after returning to Route | 1,048 (741–1,258) | 923 (876–1,092) |

At default route readiness the encoded resource bodies fell from 8,028,595
to 6,325,381 bytes. This excludes navigation HTML and headers. Neither
sequence requested external resources at startup. Median browser long-task
count for the sequence fell from 22 to 16. The slowest first Coverage run
increased, so worker initialization and physical phone testing remain
worth measuring.

Run `node scripts/atlas-audit.mjs` against the loopback pilot on port 8000
for timings. Run `node scripts/atlas-audit.mjs --grids` separately to compare
the complete grid buffers on the same browser and architecture. In the
before/after check all eight Coverage arrays, ten individual Network
margin arrays and six combined arrays matched byte for byte. Both sets of
gap, overlap, single-site and unknown counts matched too. The tests also
compare ITM strips with a full calculation and exercise cancellation,
single-worker operation and blocked workers. Simulated resource limits and
narrow browser windows cannot establish physical phone responsiveness.

## Integration and verification

The [ATL-029 release candidate audit](atlas-v1-release-candidate.md)
recommends review as a local pilot. Merge and public release remain on hold.

The [ATL-025 readiness audit](atlas-v1-readiness.md) records the pre-fix
baseline. ATL-026 lets the six navigation labels size their buttons, keeps
the callsign and output frequency in the accessible name of every repeater
pin, and uses the displayed values for repeater rows and station settings.
The [dedicated browser checks](browser-tests.md#atlas-browser-checks)
exercise these changes. Field validation and public release remain separate.

The ATL-011 profile, compatibility, input-limit and three document-validator
files matched the host versions at integration base `6bc1fe3`. The template
preserves classic script execution order. JSON data is supplied by Jinja.
The Atlas page applies its own content security policy with same-origin
scripts. Pack failures allow an explicit retry. The direct review uses the existing Builder compatibility request and
transactional append functions. Production leaves the transfer UI disabled.

Run from a development install with Node 24. The dedicated Playwright config
starts its own loopback development server. The regular browser suite continues
to use the production app.

```sh
ruff check .
python -m pytest
node scripts/check-js-syntax.mjs
node --test tests/js/*.mjs
python scripts/smoke_package.py
npm ci
npx playwright install chromium firefox webkit
npm run test:atlas
npm run test:e2e
```

The Atlas suite runs at 1440 × 1000 and 375 × 812 CSS pixels in each engine.
It exercises navigation, draft preservation, offline defaults, map keyboard
controls, downloads, confirmed restore, profile limits, terrain retry, merge cancellation,
duplicate frequencies, storage failure rollback and concurrent edits.
HF tests compare CCIR samples with PyIRI and exercise solar geometry,
reversed paths, band cutoffs, corrupt-pack recovery and full-day CSV export.
Satellite tests check the SGP4 reference vector, Skyfield pass times, mask
geometry, Doppler signs, invalid elements, imports and clock tracking.
Terrain tests compare the mesh to the link profile, verify both Fresnel
radii and missing data, and exercise camera controls and overlays.
DMR tests cover access filters, both thresholds, the site overlay, CSV
exports, profile exclusions, switching and project restore.
Project tests cover reloads, directory snapshots, calibration, malformed
files, radio limits, disabled storage, network settings and stale writes.
Offline tests use intercepted requests with generated rasters to verify
reloads, shared data, overzoom, cancellation and invalid images.
Tracking tests simulate browser positions, exercise permission failures,
stale fixes, progress, switching and coverage warnings, and compare project
exports before and during tracking. Switching tests cover threshold and dwell
boundaries, manual holds, accelerated replay, GPS loss and project compatibility.
Narrow desktop viewports do not establish
physical phone compatibility. Validate positioning on a device in the field.

Review [data attribution](../src/radio_loadout/web/atlas/ATTRIBUTION.md),
[map tile sources](../src/radio_loadout/web/atlas/credits.json) and
[corridor sources](../src/radio_loadout/web/atlas/austin-sources.json)
before any release. Verify redistribution terms and public provider capacity,
test live services separately, and validate model predictions against field
measurements.
