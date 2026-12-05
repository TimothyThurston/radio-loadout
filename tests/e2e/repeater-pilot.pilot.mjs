import { configureTwoChannels, expect, expectSaved, savedDraft, snapshot, test } from "./builder.fixture.mjs";
import { openSettingsPlan } from "./settings-disclosure.mjs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const pilot = (page) => page.getByRole("region", { name: "ZIP-code repeater lookup" });
const searchStatus = (page) => page.locator("#repeater-search-status");
const review = (page) => page.locator("#repeater-review");
const summary = (page) => page.locator("#repeater-review-summary");
const searchButton = (page) => pilot(page).getByRole("button", { name: "Search ZIP" });
const preview = (page) => pilot(page).getByRole("button", { name: "Preview selected test rows" });
const add = (page) => pilot(page).getByRole("button", { name: "Add reviewed test rows" });
const cancel = (page) => pilot(page).getByRole("button", { name: "Cancel repeater preview" });

async function searchZip(page, zip) {
    await pilot(page).getByRole("textbox", { name: "ZIP code" }).fill(zip);
    await searchButton(page).click();
}

test("local lookup distinguishes invalid and unsupported ZIPs, filters results and sends no requests", async ({ page }) => {
    await expect(pilot(page)).toBeVisible();
    const requests = [];
    page.on("request", (request) => requests.push(request.resourceType()));
    await searchZip(page, "0001");
    await expect(searchStatus(page)).toContainText("Invalid ZIP");
    await searchZip(page, "00001");
    await expect(searchStatus(page)).toContainText("ZIP not covered");
    await searchZip(page, "75201");
    await expect(searchStatus(page)).toHaveText("Synthetic results for 75201 (2).");
    const results = page.locator("#repeater-results");
    await expect(results.getByRole("heading")).toHaveText("Synthetic test data — not for on-air use.");
    await expect(results.getByRole("checkbox").first()).toHaveAccessibleName(
        /SYNTH DFW EAST .*approx\. 4\.4 mi straight-line, 2 m, RX 146\.123000 MHz.*offset.*0\.600 MHz; tone: CTCSS 100\.0 Hz/,
    );
    await pilot(page).getByRole("spinbutton", { name: "Radius (miles)" }).fill("5");
    await searchButton(page).click();
    await expect(results.getByRole("checkbox")).toHaveCount(1);
    await pilot(page).getByRole("combobox", { name: "Band" }).selectOption("70cm");
    await searchButton(page).click();
    await expect(searchStatus(page)).toContainText("No matches for 75201");
    await expect(results).toBeHidden();
    expect(requests).toEqual([]);
    expect(await savedDraft(page)).toBeNull();
});

test("preview, cancel and confirmed RX-only append preserve order, profile, settings and edited duplicates", async ({ page }) => {
    await configureTwoChannels(page);
    const profileId = "baofeng-bf-f8hp-pro-v053-us";
    const profile = page.getByRole("combobox", { name: "Review target", exact: true });
    await profile.selectOption(profileId);
    await openSettingsPlan(page);
    const squelch = page.getByRole("combobox", { name: "Your plan: Squelch", exact: true });
    await squelch.selectOption("3");
    await page.getByRole("spinbutton", { name: "Receive frequency (MHz)", exact: true }).first().fill("146.123000");
    const original = await snapshot(page);
    await expectSaved(page, original);
    const requests = [];
    page.on("request", (request) => requests.push(request.resourceType()));
    await searchZip(page, "75201");
    const choices = pilot(page).getByRole("checkbox");
    await choices.first().check();
    await choices.last().check();
    await preview(page).click();
    await expect(summary(page)).toContainText("Add 1 and skip 1 by frequency");
    await expect(review(page).getByText(/Skipped SYNTH DFW EAST.*Output frequency already in the loadout/))
        .toBeVisible();
    await expect(add(page)).toBeEnabled();
    expect(await snapshot(page)).toEqual(original);
    await cancel(page).click();
    await expect(review(page)).toBeHidden();
    expect(await snapshot(page)).toEqual(original);
    await expectSaved(page, original);
    await preview(page).click();
    await add(page).click();
    await expect(searchStatus(page)).toHaveText("Synthetic receive-only rows added (1).");
    const added = await snapshot(page);
    expect(added.slice(0, 2)).toEqual(original);
    expect(added).toHaveLength(3);
    expect(added[2]).toMatchObject({
        name: "SYNTH DFW NORTH", receive_frequency_mhz: "445.237000",
        receive_only: true, transmit_frequency_mhz: "", tone_mode: "none",
        comment: "Synthetic test data — not for on-air use.",
    });
    await expect(profile).toHaveValue(profileId);
    await expect(squelch).toHaveValue("3");
    await expectSaved(page, added);
    await preview(page).click();
    await expect(summary(page)).toContainText("Add 0 and skip 2 by frequency");
    await expect(add(page)).toBeDisabled();
    expect(requests).toEqual([]);
});

test("distinct repeater IDs sharing an output remain separately selectable", async ({ page }) => {
    await searchZip(page, "76102");
    const first = pilot(page).getByRole("checkbox", { name: /^Include SYNTH DFW WEST \(TEST1W\)/ });
    const other = pilot(page).getByRole("checkbox", { name: /^Include SYNTH DFW WEST OTHER \(TEST2W\)/ });
    await expect(first).toHaveValue("dfw-west");
    await expect(other).toHaveValue("dfw-west-other");
    await expect(first).toHaveAccessibleName(/RX 147\.137000 MHz/);
    await expect(other).toHaveAccessibleName(/RX 147\.137000 MHz/);
    await other.check();
    await preview(page).click();
    await expect(summary(page)).toContainText("Add 1 and skip 0 by frequency");
    await add(page).click();
    const added = await snapshot(page);
    expect(added.at(-1)).toMatchObject({
        name: "SYNTH DFW WEST OTHER", receive_frequency_mhz: "147.137000",
        mode: "NFM", receive_only: true, transmit_frequency_mhz: "", tone_mode: "none",
    });
    await first.check();
    await preview(page).click();
    await expect(summary(page)).toContainText("Add 0 and skip 2 by frequency");
    await expect(add(page)).toBeDisabled();
    expect(await snapshot(page)).toEqual(added);
});

test("lookup and review controls stay within the desktop and narrow viewports", async ({ page }) => {
    await searchZip(page, "76102");
    await pilot(page).getByRole("checkbox").first().check();
    await preview(page).click();
    await expect(add(page)).toBeEnabled();
    const viewport = page.viewportSize();
    for (const width of viewport.width === 375 ? [375, 320] : [viewport.width]) {
        await page.setViewportSize({ width, height: viewport.height });
        const overflow = await pilot(page).evaluate((panel) => {
            const controls = [...panel.querySelectorAll("input, select, button")]
                .filter((element) => element.getClientRects().length);
            return controls.filter((element) => {
                const { left, right } = element.getBoundingClientRect();
                return left < 0 || right > innerWidth || element.scrollWidth > element.clientWidth;
            }).map((element) => element.id || element.textContent.trim());
        });
        expect(overflow, `${width}px controls fit`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
});

test("Trip Planner previews and appends in route order with an existing loadout", async ({ page }) => {
    await configureTwoChannels(page);
    const first = page.getByRole("article").first();
    await first.getByRole("spinbutton", { name: "Receive frequency (MHz)", exact: true }).fill("146.123000");
    const original = await snapshot(page);
    await expectSaved(page, original);
    const requests = [];
    page.on("request", (request) => requests.push(request.resourceType()));

    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    await expect(trip.getByText("Fictional DFW route.", { exact: true })).toBeVisible();
    await trip.getByRole("spinbutton", { name: "Corridor width (miles on each side)" }).fill("5");
    await trip.getByRole("button", { name: "Search route" }).click();
    const choices = trip.getByRole("checkbox");
    await expect(choices).toHaveCount(4);
    for (const [index, id] of ["dfw-west-other", "dfw-west", "dfw-east", "dfw-north"].entries()) {
        await expect(choices.nth(index)).toHaveValue(id);
        await expect(choices.nth(index)).toHaveAccessibleName(/mi from route, .* mi along route/);
    }
    for (const index of [3, 2, 1, 0]) await choices.nth(index).check();

    const previewTrip = trip.getByRole("button", { name: "Preview selected test rows" });
    const addTrip = trip.getByRole("button", { name: "Add reviewed test rows" });
    const tripReview = trip.locator("#trip-review");
    await previewTrip.click();
    await expect(tripReview.getByText(/Add 2 and skip 2 by frequency/)).toBeVisible();
    await expect(tripReview.getByText(/Skipped SYNTH DFW WEST .*Another selected row/)).toBeVisible();
    await expect(tripReview.getByText(/Skipped SYNTH DFW EAST .*already in the loadout/)).toBeVisible();
    expect(await snapshot(page)).toEqual(original);
    await trip.getByRole("button", { name: "Cancel repeater preview" }).click();
    await expect(tripReview).toBeHidden();

    await previewTrip.click();
    await choices.last().uncheck();
    await expect(tripReview).toBeHidden();
    await choices.last().check();
    await previewTrip.click();
    await first.getByRole("textbox", { name: "Channel name", exact: true }).fill("Edited existing channel");
    const edited = await snapshot(page);
    await expectSaved(page, edited);
    await addTrip.click();
    await expect(trip.locator("#trip-search-status")).toContainText("changed. Preview again");
    expect(await snapshot(page)).toEqual(edited);

    await previewTrip.click();
    await addTrip.click();
    const added = await snapshot(page);
    expect(added.slice(0, edited.length)).toEqual(edited);
    expect(added.slice(edited.length).map(({ name }) => name)).toEqual(["SYNTH DFW WEST OTHER", "SYNTH DFW NORTH"]);
    for (const channel of added.slice(edited.length)) {
        expect(channel).toMatchObject({ receive_only: true, transmit_frequency_mhz: "", tone_mode: "none" });
    }
    await expectSaved(page, added);
    expect(requests).toEqual([]);
});

const segmentedGpx = fileURLToPath(new URL("./fixtures/fictional-dfw-segments.gpx", import.meta.url));
const eastGpx = fileURLToPath(new URL("./fixtures/fictional-dfw-east.gpx", import.meta.url));
const gpxFile = (name, text) => ({ name, mimeType: "application/gpx+xml", buffer: Buffer.from(text) });
const gpx = (content) => `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">${content}</gpx>`;
const trackPoint = '<trkpt lat="32.8" lon="-97.3"/>';
const validTrack = `<trk><trkseg>${trackPoint}<trkpt lat="32.81" lon="-97.3"/></trkseg></trk>`;

test("GPX accepts declaration-like text in comments, CDATA, and processing instructions", async ({ page }) => {
    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    const picker = trip.getByLabel("Import a GPX track");
    await page.evaluate(() => {
        const parse = DOMParser.prototype.parseFromString;
        DOMParser.prototype.parseFromString = function (text, type) {
            window.lastGpxXml = text;
            return parse.call(this, text, type);
        };
    });
    const examples = [
        gpx(`<!-- Example: <!DOCTYPE gpx> -->${validTrack}`),
        gpx(`${validTrack}<extensions><test:note xmlns:test="urn:radio-loadout:test"><![CDATA[<!ENTITY example "note">]]></test:note></extensions>`),
        gpx(`<?gpx-example <!DOCTYPE gpx>?>${validTrack}`),
    ];
    for (const text of examples) {
        await picker.setInputFiles(gpxFile("synthetic-markup.gpx", text));
        await expect(trip.locator("#trip-import-status")).toContainText("GPX track ready");
        expect(await page.evaluate(() => window.lastGpxXml)).toBe(text);
    }
});

test("GPX accepts a custom parsererror extension", async ({ page }) => {
    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    const text = gpx(`${validTrack}<extensions><test:parsererror xmlns:test="urn:radio-loadout:test"/><html:parsererror xmlns:html="http://www.w3.org/1999/xhtml"/></extensions>`);
    await trip.getByLabel("Import a GPX track").setInputFiles(gpxFile("synthetic-extension.gpx", text));
    await expect(trip.locator("#trip-import-status")).toContainText("GPX track ready");
});

test("GPX rejects a DOCTYPE before DOMParser and rejects malformed XML after valid track geometry", async ({ page }) => {
    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    const picker = trip.getByLabel("Import a GPX track");
    const status = trip.locator("#trip-import-status");
    await page.evaluate(() => {
        const parse = DOMParser.prototype.parseFromString;
        window.gpxParseCalls = 0;
        DOMParser.prototype.parseFromString = function (...args) {
            window.gpxParseCalls += 1;
            return parse.apply(this, args);
        };
    });
    for (const declaration of ['<!DOCTYPE gpx [<!ENTITY example "synthetic">]>', '<!ENTITY example "synthetic">']) {
        await picker.setInputFiles(gpxFile("synthetic-declaration.gpx", declaration + gpx(validTrack)));
        await expect(status).toContainText("DTD or entity declarations");
        expect(await page.evaluate(() => window.gpxParseCalls)).toBe(0);
    }
    await picker.setInputFiles(gpxFile("synthetic-malformed.gpx", gpx(`${validTrack}<extensions>`)));
    await expect(status).toContainText("malformed XML");
    expect(await page.evaluate(() => window.gpxParseCalls)).toBe(1);
    await expect(trip.locator("#trip-active-route")).toContainText("Fictional DFW route");
});

test("GPX import searches disconnected segments and appends reviewed receive-only rows offline", async ({ page }) => {
    await configureTwoChannels(page);
    const original = await snapshot(page);
    await expectSaved(page, original);
    const requests = [];
    page.on("request", (request) => requests.push(request.url()));

    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    await trip.getByLabel("Import a GPX track").setInputFiles(segmentedGpx);
    await expect(trip.locator("#trip-active-route")).toHaveText("Active route: Imported GPX track.");
    await expect(trip.locator("p > strong").first()).toHaveText("Synthetic test data — not for on-air use.");
    await trip.getByRole("spinbutton", { name: "Corridor width (miles on each side)" }).fill("1");
    await trip.getByRole("button", { name: "Search route" }).click();
    const choices = trip.getByRole("checkbox");
    await expect(choices).toHaveCount(2);
    await expect(choices.first()).toHaveValue("dfw-west");
    await expect(choices.last()).toHaveValue("dfw-north");
    await expect(choices.last()).toHaveAccessibleName(/0\.0 mi from route, 3\.9 mi along route/);
    await choices.last().check();
    await choices.first().check();
    await trip.getByRole("button", { name: "Preview selected test rows" }).click();
    await expect(trip.locator("#trip-review-summary")).toContainText("Add 2 and skip 0 by frequency");
    expect(await snapshot(page)).toEqual(original);
    await trip.getByRole("button", { name: "Add reviewed test rows" }).click();
    const added = await snapshot(page);
    expect(added.slice(0, original.length)).toEqual(original);
    expect(added.slice(original.length).map(({ name }) => name)).toEqual(["SYNTH DFW WEST", "SYNTH DFW NORTH"]);
    for (const channel of added.slice(original.length)) {
        expect(channel).toMatchObject({ receive_only: true, transmit_frequency_mhz: "", tone_mode: "none" });
    }
    await expectSaved(page, added);
    expect(requests).toEqual([]);
    await page.reload();
    await expect(trip.locator("#trip-active-route")).toHaveText("Active route: Fictional DFW route.");
    expect(await snapshot(page)).toEqual(added);
});

test("route schematic shows separate GPX lines and mirrors selection in the results list", async ({ page }) => {
    const viewport = page.viewportSize();
    if (viewport.width === 375) await page.setViewportSize({ width: 320, height: viewport.height });
    const original = await snapshot(page);
    const requests = [];
    page.on("request", (request) => requests.push(request.url()));

    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    const picker = trip.getByLabel("Import a GPX track");
    const searchTrip = trip.getByRole("button", { name: "Search route" });
    const svg = trip.getByRole("img", { name: "Route preview — schematic" });
    const figure = trip.locator("#trip-route-preview");
    const choices = trip.getByRole("checkbox");
    const review = trip.locator("#trip-review");
    await expect(figure).toBeHidden();
    await searchTrip.click();
    await expect(svg.locator("polyline")).toHaveCount(1);
    await picker.setInputFiles(segmentedGpx);
    await expect(figure).toBeHidden();
    await expect(trip.locator("#trip-import-status")).toContainText("GPX track ready");
    await searchTrip.click();

    await expect(svg).toBeVisible();
    await expect(svg.locator("polyline")).toHaveCount(2);
    await expect(svg.locator("circle")).toHaveCount(2);
    await expect(svg.locator('[data-repeater-id="dfw-east"]')).toHaveCount(0);
    await expect(svg).toHaveAttribute("focusable", "false");
    await expect(svg).toHaveCSS("pointer-events", "none");
    expect(await svg.getAttribute("tabindex")).toBeNull();
    expect(await svg.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return left >= 0 && right <= innerWidth;
    })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);

    const west = svg.locator('[data-repeater-id="dfw-west"]');
    const north = svg.locator('[data-repeater-id="dfw-north"]');
    await expect(west).toHaveAttribute("r", "5");
    await choices.first().check();
    await expect(west).toHaveAttribute("r", "9");
    await expect(north).toHaveAttribute("r", "5");
    await choices.first().uncheck();
    await expect(west).toHaveAttribute("r", "5");
    await choices.first().check();
    await trip.getByRole("button", { name: "Preview selected test rows" }).click();
    await expect(review.getByText(/SYNTH DFW WEST: RX .*TX and tone filtering disabled/)).toBeVisible();
    expect(await snapshot(page)).toEqual(original);

    await trip.getByRole("combobox", { name: "Band" }).selectOption("70cm");
    await expect(figure).toBeHidden();
    await expect(figure.locator("circle")).toHaveCount(0);
    await expect(review).toBeHidden();
    await picker.setInputFiles(eastGpx);
    await expect(trip.locator("#trip-import-status")).toContainText("GPX track ready");
    await trip.getByRole("spinbutton", { name: "Corridor width (miles on each side)" }).fill("1");
    await searchTrip.click();
    await expect(trip.locator("#trip-search-status")).toContainText("No matches");
    await expect(svg).toBeVisible();
    await expect(svg.locator("polyline")).toHaveCount(1);
    await expect(svg.locator("circle")).toHaveCount(0);

    await trip.getByRole("button", { name: "Use fictional route" }).click();
    await expect(figure).toBeHidden();
    await expect(figure.locator("polyline")).toHaveCount(0);
    expect(requests).toEqual([]);
});

test("invalid GPX files keep the active route and discard results and preview", async ({ page }) => {
    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    const picker = trip.getByLabel("Import a GPX track");
    const searchTrip = trip.getByRole("button", { name: "Search route" });
    const choices = trip.getByRole("checkbox");
    const review = trip.locator("#trip-review");
    await picker.setInputFiles(eastGpx);
    await expect(trip.locator("#trip-active-route")).toContainText("Imported GPX track");
    await trip.getByRole("spinbutton", { name: "Corridor width (miles on each side)" }).fill("1");
    await searchTrip.click();
    await choices.first().check();
    await trip.getByRole("button", { name: "Preview selected test rows" }).click();
    await expect(review).toBeVisible();

    const invalid = [
        ["<gpx><trk></gpx>", /malformed XML/],
        [" ".repeat(1024 * 1024 + 1), /exceeds 1 MiB/],
        [gpx(`<trk><trkseg>${trackPoint.repeat(5001)}</trkseg></trk>`), /exceeds 5,000 points/],
        [gpx("<wpt lat='32.8' lon='-97.3'/>"), /exactly one track/],
        [gpx("<rte/>"), /exactly one track/],
        [gpx("<trk/><trk/>"), /exactly one track/],
        [`<!DOCTYPE gpx [<!ENTITY test "value">]>${gpx("<trk/>")}`, /DTD or entity declarations/],
        [gpx(`<trk><trkseg>${trackPoint}<trkpt lat="32.8"/></trkseg></trk>`), /finite latitude and longitude/],
        [gpx(`<trk><trkseg>${trackPoint}<trkpt lat="NaN" lon="0"/></trkseg></trk>`), /finite latitude and longitude/],
        [gpx(`<trk><trkseg>${trackPoint}<trkpt lat="91" lon="0"/></trkseg></trk>`), /within geographic bounds/],
        [gpx(`<trk><trkseg>${trackPoint}<trkpt lat="35" lon="-97.3"/></trkseg></trk>`), /within 100 miles/],
        [gpx(`<trk><trkseg>${trackPoint}</trkseg><trkseg>${trackPoint}</trkseg></trk>`), /distinct consecutive points/],
        [Buffer.from([0xff, 0xff]), /as UTF-8/],
    ];
    for (const [content, message] of invalid) {
        await picker.setInputFiles(gpxFile("invalid.gpx", content));
        await expect(trip.locator("#trip-import-status")).toContainText(message);
        await expect(trip.locator("#trip-active-route")).toContainText("Imported GPX track");
        await expect(review).toBeHidden();
        await expect(trip.locator("#trip-add")).toBeDisabled();
        await expect(choices).toHaveCount(0);
    }
    await searchTrip.click();
    await expect(choices).toHaveCount(1);
    await expect(choices.first()).toHaveValue("dfw-east");
    await expect(choices.first()).not.toBeChecked();
});

test("a delayed GPX read cannot replace a later route selection or reset", async ({ page }) => {
    const trip = page.getByRole("region", { name: "Trip Planner preview" });
    const picker = trip.getByLabel("Import a GPX track");
    const searchTrip = trip.getByRole("button", { name: "Search route" });
    const active = trip.locator("#trip-active-route");
    const review = trip.locator("#trip-review");
    const choices = trip.getByRole("checkbox");
    await trip.getByRole("spinbutton", { name: "Corridor width (miles on each side)" }).fill("1");
    await searchTrip.click();
    await choices.first().check();
    await trip.getByRole("button", { name: "Preview selected test rows" }).click();
    await expect(review).toBeVisible();

    await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function () {
            const contents = await read.call(this);
            if (this.name !== "delayed.gpx") return contents;
            return new Promise((resolve) => { window.finishDelayedGpx = () => resolve(contents); });
        };
    });
    const delayEast = async () => {
        await picker.setInputFiles(gpxFile("delayed.gpx", await readFile(eastGpx)));
        await expect.poll(() => page.evaluate(() => typeof window.finishDelayedGpx)).toBe("function");
        await expect(searchTrip).toBeDisabled();
    };
    const finishDelayed = () => page.evaluate(async () => {
        window.finishDelayedGpx();
        delete window.finishDelayedGpx;
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await delayEast();
    await expect(review).toBeHidden();
    await expect(trip.locator("#trip-route-preview")).toBeHidden();
    await expect(trip.locator("#trip-route-preview circle")).toHaveCount(0);
    await expect(trip.locator("#trip-add")).toBeDisabled();
    await expect(choices).toHaveCount(0);
    await picker.setInputFiles(segmentedGpx);
    await expect(active).toContainText("Imported GPX track");
    await finishDelayed();
    await searchTrip.click();
    await expect(choices).toHaveCount(2);
    await expect(choices.first()).toHaveValue("dfw-west");

    await delayEast();
    await trip.getByRole("button", { name: "Use fictional route" }).click();
    await finishDelayed();
    await expect(active).toContainText("Fictional DFW route");
    await expect(choices).toHaveCount(0);
    await expect(searchTrip).toBeEnabled();
});
