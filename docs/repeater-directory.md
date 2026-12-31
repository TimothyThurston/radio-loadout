# Local repeater-directory intake

The [opted-in loopback builder](../README.md#local-synthetic-zip-code-repeater-pilot)
defaults to the bundled [synthetic catalog](../src/radio_loadout/web/repeater-catalog.v1.json)
for ZIP lookup. Site coordinates, dates, callsigns, frequencies, and tones in
that catalog are synthetic test data. The Builder catalog override
applies to ZIP lookup only. Trip Planner always draws its repeater results
from the bundled synthetic catalog, including when ZIP lookup uses a valid
override. See the [route schematic walkthrough](../README.md#trip-planner-preview)
and [local GPX import instructions](../README.md#import-a-local-gpx-track).

[Atlas Explore and Route](atlas.md#use-the-independent-repeater-directory)
accept the same v1 format through a browser import or their own opt-in
server path. Atlas does not read the Builder override automatically.

## Use a local reviewed catalog

Save a v1 JSON catalog outside the repository and use its absolute path.
Use source references suitable for display in the Builder. The results
show each approved row's source reference and last verification date as plain
text, along with approximate straight-line distance. Live status and RF
coverage are outside the scope of the lookup.

For PowerShell, validate the file and start the development server with both
environment variables set.

```powershell
$env:RADIO_LOADOUT_REPEATER_CATALOG_PATH = 'C:\path\outside-repo\repeaters.json'
python -m radio_loadout.repeater_directory $env:RADIO_LOADOUT_REPEATER_CATALOG_PATH
$env:RADIO_LOADOUT_REPEATER_PILOT = '1'
python -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --no-proxy-headers
```

For a POSIX shell, use the same validator and pass both variables to the
development server.

```sh
catalog_path="$HOME/radio-data/repeaters.json"
python -m radio_loadout.repeater_directory "$catalog_path"
RADIO_LOADOUT_REPEATER_PILOT=1 RADIO_LOADOUT_REPEATER_CATALOG_PATH="$catalog_path" \
  python -m uvicorn radio_loadout.web.app:app --host 127.0.0.1 --no-proxy-headers
```

Open `http://127.0.0.1:8000/builder` to see the local reviewed catalog. The
server validates the whole file before displaying approved rows. A missing
or invalid override hides both pilot panels and keeps the regular Builder
available. To use the bundled synthetic catalog again, unset
`RADIO_LOADOUT_REPEATER_CATALOG_PATH` and restart the development server with
`RADIO_LOADOUT_REPEATER_PILOT=1`. Both panels require the loopback development
opt-in. Production and staging ignore both variables. Public regional ZIP
discovery requires separate approval covering sourcing permission, attribution,
verification, freshness, and production testing.
[Public discovery approval](release-checklist.md#public-discovery-approval)

## Regenerate the offline ZIP origins

Download the national ZCTA ZIP archive from the [Census 2025 Gazetteer Files
page](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2025.html).
Run the importer against the local archive from the repository root.

```sh
python scripts/import_pilot_zctas.py 2025_Gaz_zcta_national.zip src/radio_loadout/web/pilot-zcta-origins.2025.json
```

The importer checks the archive's SHA-256 and copies the `INTPTLAT` and
`INTPTLONG` representative coordinates for the allowlisted ZCTAs present in
the source. The JSON records the Census source URL, vintage, and archive hash.
The builder uses this bundled subset offline. Tests can supply simulated
coordinates through the same origin map.

## JSON format

The top-level object has integer `schema_version: 1` and an array named
`records`. Use the following fields for each record.

| Field | Version 1 rules |
| --- | --- |
| `id` | Stable lowercase letters and digits, with hyphens between groups. Unique across all rows. Keep it when updating a site. |
| `callsign`, `site_name` | Uppercase call identifier with optional slash suffix and a single-line display name of up to 32 characters. Identity comes from `id`. |
| `latitude`, `longitude` | Finite WGS84 coordinates in decimal degrees for the public site. |
| `output_hz`, `input_hz` | Distinct integer frequencies in Hz. The output is what the user receives. Both must lie within the selected band's pilot bounds. |
| `band`, `mode` | `2m` (144–148 MHz) or `70cm` (420–450 MHz). Mode is `FM` or `NFM`. |
| `input_tone`, `output_tone` | Optional objects or `null`. The input tone is access information, and the output tone describes the received signal. |
| `source_ref` | A nonempty single-line reference that lets a maintainer find the source. The validator treats the reference as text. |
| `review_status`, `last_verified_on` | `pending`, `approved`, or `rejected` with a calendar date in `YYYY-MM-DD` form or `null`. Approval requires a date on or before the current UTC date. |

Tone objects use either `{"kind": "ctcss", "frequency_hz": 100.0}` or
`{"kind": "dcs", "code": "023", "polarity": "N"}`. CTCSS values must fall
strictly between 50 and 300 Hz. DCS codes are three octal digits kept as a
string, with `N` or `R` polarity.

## Maintainer workflow

1. Prepare a local JSON file using the bundled fixture as an example. Assign
   a new ID to each distinct repeater, even when it shares a site or output
   frequency with another record.
2. Enter a traceable source reference and confirm the public site coordinates,
   input and output frequencies, mode, and any reported tones. Leave rows
   `pending` while any of those checks are outstanding. Only `approved` rows
   appear in the pilot.
3. Run the validator on the candidate file. It reports invalid fields and
   duplicate IDs by one-based record number and exits nonzero for invalid input.

   ```sh
   python -m radio_loadout.repeater_directory path/to/catalog.json
   ```

4. After reviewing the fields and source reference, record the verification
   date and review status. For this prototype, add only synthetic examples
   to the bundled fixture. Validate that file and check the local search and
   preview in the browser.

   ```sh
   python -m radio_loadout.repeater_directory src/radio_loadout/web/repeater-catalog.v1.json
   ```

The builder validates the entire selected catalog before rendering any records.
If it cannot load the catalog, it hides the pilot and keeps the regular builder
available. Run the local validator for error details.
A valid format and an approval field record local review status. They do not
verify on-air operation. Search keeps separate records on one output frequency.
The loadout preview skips a matching existing channel without changing it. If
two selected results share an available output, the first in result order can
be added and the preview identifies the other as a conflict. Confirmed channels
use the record's output frequency and mode with transmit and tone filtering
disabled.
