# Radio Loadout Atlas · ATL-012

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

## Builder and data boundaries

- Opening Atlas from Builder keeps the original tab intact. The return link
  opens Builder in another tab. Builder's own draft recovery rules still apply.
  Back up existing work before importing. **Download RX loadout** writes a
  receive-only JSON file. Use **Import Backup** in Builder and confirm the
  replacement explicitly. **Save radio review** is a separate analysis report.
- The documented pilot exports v2 with the host profile and an empty settings
  plan. Generic and custom radio limits export v1. Atlas validates drafts with
  Builder's current backup, settings-plan and loadout scripts. It never writes
  to a device, assigns memory slots or automatically saves to Builder.
- The five bundled DFW sites and seven synthetic corridor sites are practice
  data. The optional Builder catalog override stays separate. Imports,
  terrain caching and drive planning are local to the page. Export needed
  results before reloading. Exported files can reveal locations.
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

## Integration and verification

The ATL-011 profile, compatibility, input-limit and three document-validator
files matched the host versions at integration base `6bc1fe3`. The template
preserves classic script execution order. JSON data is supplied by Jinja.
The Atlas page applies its own content security policy with same-origin
scripts. Pack failures allow an explicit retry. Existing Builder JavaScript
and production security headers are unchanged.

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
npx playwright test --config tests/e2e/playwright.atlas.config.mjs
npm run test:e2e
```

The Atlas suite runs at 1440 × 1000 and 375 × 812 CSS pixels in each engine.
It exercises navigation, draft preservation, offline defaults, map keyboard
controls, downloads, confirmed restore, profile limits and terrain retry.
Narrow desktop viewports do not establish physical phone compatibility.

Review [data attribution](../src/radio_loadout/web/atlas/ATTRIBUTION.md),
[map tile sources](../src/radio_loadout/web/atlas/credits.json) and
[corridor sources](../src/radio_loadout/web/atlas/austin-sources.json)
before any release. Verify redistribution terms and public provider capacity,
test live services separately, and validate model predictions against field
measurements. Direct Builder transfer is deferred to ATL-013.
