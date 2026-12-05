import { configureTwoChannels, expect, expectSaved, savedDraft, snapshot, test } from "./builder.fixture.mjs";
import { openSettingsPlan } from "./settings-disclosure.mjs";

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
    await expect(trip.getByRole("status").first()).toContainText("changed. Preview again");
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
