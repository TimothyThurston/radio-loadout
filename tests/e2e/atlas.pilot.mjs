import { readFile } from "node:fs/promises";
import { test, expect } from "./browser.fixture.mjs";
import { openSettingsPlan } from "./settings-disclosure.mjs";
import { restoreBackup, snapshot, savedDraft, expectSaved, draftKey } from "./builder.fixture.mjs";

async function download(page, selector) {
    const pending = page.waitForEvent("download");
    await page.locator(selector).click();
    return (await pending).path();
}

async function ready(page) {
    await expect(page.locator("#discSave")).toBeEnabled({ timeout: 25_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("opening Atlas preserves the Builder draft and keeps map data out of Builder", async ({ page, context }) => {
    const requests = [];
    context.on("request", request => requests.push(new URL(request.url())));
    await page.goto("/builder");
    const name = page.getByRole("textbox", { name: "Channel name", exact: true });
    await name.fill("LOCAL");
    expect(requests.filter(url => url.pathname.startsWith("/atlas"))).toHaveLength(0);
    const pending = context.waitForEvent("page");
    await page.getByRole("link", { name: "Open Atlas in a new tab" }).click();
    const atlas = await pending;
    await ready(atlas);
    await atlas.reload();
    await ready(atlas);
    await expect(atlas.locator("#network")).not.toBeChecked();
    await atlas.locator("#explore").click();
    const zoom = await atlas.locator("#zoomValue").textContent();
    await atlas.locator("#surface").press("+");
    await expect(atlas.locator("#zoomValue")).not.toHaveText(zoom);
    await atlas.locator("#surface").press("Home");
    const fresh = context.waitForEvent("page");
    await atlas.locator(".atlasBuilder").click();
    await expect(await fresh).toHaveURL(/\/builder$/);
    await expect(name).toHaveValue("LOCAL");
    expect(requests.filter(url => /^https?:$/.test(url.protocol) && url.hostname !== "127.0.0.1")).toEqual([]);
});

test("Austin route respects the radio budget and exports an explicit RX-only Builder draft", async ({ page, context }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/atlas");
    await ready(page);
    const find = selector => page.locator(selector);
    await find("#roadOpen").click();
    await find("#roadExamples button").filter({ hasText: "Austin" }).click();
    await expect(find("#discStatus")).toContainText("6 of 6 channels used · 213.73 mi covered", { timeout: 20_000 });
    await expect(find("#tripTotals")).toContainText("118.74 mi");
    await find("#eqEdit").click();
    await find("#eqKind").selectOption("bf");
    await find("#eqHeld").fill("997");
    await find("#eqBase").selectOption("call");
    await find("#eqLimit").fill("4");
    await expect(find("#eqPreview")).toContainText("3 free");
    await find("#eqApply").click();
    await expect(find("#discStatus")).toContainText("3 of 3 channels used · 183.11 mi covered", { timeout: 20_000 });
    await expect(find("#tripTotals")).toContainText("24.37 mi unknown");
    await find("#eqReview summary").click();
    const draft = await download(page, "#discSave");
    const doc = JSON.parse(await readFile(draft, "utf8"));
    expect(doc.version).toBe(2);
    expect(doc.channels.map(c => c.name)).toEqual(["TE2W", "TE23", "TE25"]);
    expect(doc.channels.every(c => c.receive_only && !c.transmit_frequency_mhz)).toBe(true);
    const review = JSON.parse(await readFile(await download(page, "#eqReport"), "utf8"));
    expect(review.effective_channels).toBe(3);
    const builder = await context.newPage();
    await builder.goto("/builder");
    builder.once("dialog", dialog => dialog.accept());
    await restoreBackup(builder, { name: "Atlas.json", mimeType: "application/json", buffer: await readFile(draft) });
    await expect(builder.getByRole("textbox", { name: "Channel name", exact: true })).toHaveCount(3);
    await builder.close();
    await find("#eqEdit").click();
    await find("#eqKind").selectOption("custom");
    await find("#eqRx").fill("144-148");
    await find("#eqTx").fill("144-148");
    await find("#eqApply").click();
    await expect(find("#eqStats")).toContainText("5 excluded", { timeout: 20_000 });
    expect(JSON.parse(await readFile(await download(page, "#discSave"), "utf8")).version).toBe(1);
    await find("#eqEdit").click();
    await find("#eqHeld").fill("128");
    await find("#eqApply").click();
    await expect(find("#discStatus")).toContainText("No memory", { timeout: 20_000 });
    await expect(find("#discSave")).toBeDisabled();
    await expect(find("#sendRoute")).toBeDisabled();
    expect(errors).toEqual([]);
});

test("failed local pack can be retried and manual mode cancels discovery", async ({ page }) => {
    await page.route("**/atlas/files/dfw-dem.gz", route => route.abort(), { times: 1 });
    await page.goto("/");
    await page.getByRole("link", { name: "Open Atlas" }).click();
    await page.locator("#retryAtlas").click();
    await ready(page);
    await page.locator("#eqEdit").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#eqEdit")).toBeFocused();
    await page.locator('#tripProfiles [data-profile-id="mobile"]').click();
    await page.locator("#discEdit").click();
    await page.locator("#discManual").click();
    await expect(page.locator("#discTitle")).toHaveText("Manual selection");
    await expect(page.locator("#tripResults")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#discSave")).toBeHidden();
    await expect(page.locator("#sendRoute")).toBeHidden();
});

test("direct route transfer reviews a named target in a new Builder without changing profile", async ({ page, context }) => {
    await page.goto("/atlas");
    await ready(page);
    await page.locator("#eqEdit").click();
    await page.locator("#eqKind").selectOption("bf");
    await page.locator("#eqApply").click();
    await expect(page.locator("#sendRoute")).toBeEnabled();
    const next = context.waitForEvent("page");
    await page.locator("#sendRoute").click();
    const builder = await next;
    await expect(builder.locator("#atlas-confirm")).toBeEnabled({ timeout: 20_000 });
    await expect(builder.locator("#atlas-target")).toContainText("BF-F8HP PRO");
    await expect(builder.locator("#atlas-summary")).toContainText("0 kept");
    expect(await savedDraft(builder)).toBeNull();
    const count = await builder.locator("#atlas-rows li").count();
    expect(count).toBeGreaterThan(0);
    await builder.locator("#atlas-confirm").click();
    await expect(builder.locator("#atlas-review")).toBeHidden();
    await expect(builder.locator("#radio-profile")).toHaveValue("");
    const channels = await snapshot(builder);
    expect(channels).toHaveLength(count);
    expect(channels.every(row => row.receive_only && !row.transmit_frequency_mhz && row.tone_mode === "none")).toBe(true);
    await expectSaved(builder, channels);
    await expect(page.locator("#transferText")).toContainText("Builder added");
    await page.locator("#transferDismiss").click();
    await page.locator("#sendRoute").click();
    await expect(builder.locator("#atlas-confirm")).toHaveText("Nothing to add");
    await expect(builder.locator("#atlas-confirm")).toBeDisabled();
    await builder.keyboard.press("Escape");
    await expectSaved(builder, channels);
});

test("direct saved transfer preserves the linked Builder and skips overlapping outputs", async ({ page, context }) => {
    await page.goto("/builder");
    await page.locator('[data-field="name"]').fill("LOCAL");
    await page.locator('[data-field="receive_frequency_mhz"]').fill("146.123");
    await page.locator('[data-field="transmit_frequency_mhz"]').fill("145.523");
    const target = "baofeng-bf-f8hp-pro-v053-us";
    await page.locator("#radio-profile").selectOption(target);
    await openSettingsPlan(page);
    const squelch = page.getByRole("combobox", { name: "Your plan: Squelch", exact: true });
    await squelch.selectOption("3");
    const original = await snapshot(page);
    await expectSaved(page, original);
    const next = context.waitForEvent("page");
    await page.locator(".atlas-launch").click();
    const atlas = await next;
    await ready(atlas);
    await atlas.locator("#explore").click();
    for (const id of ["dfw-east", "dfw-west", "dfw-west-other"]) {
        await atlas.locator("#star-" + id).click();
    }
    await atlas.locator("#sendSaved").click();
    await expect(page.locator("#atlas-confirm")).toBeEnabled({ timeout: 20_000 });
    await expect(page.locator("#atlas-summary")).toHaveText("1 kept · 1 to add · 2 skipped · 2 total");
    await expect(page.locator("#atlas-rows")).toContainText("channel 1 · LOCAL");
    expect(await page.locator("#atlas-review").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.locator("#atlas-cancel").click();
    await expect(atlas.locator("#transferText")).toContainText("No channels");
    await expectSaved(page, original);
    await atlas.locator("#transferDismiss").click();
    await atlas.locator("#sendSaved").click();
    await page.locator("#atlas-confirm").click();
    await expect(page.locator("#atlas-review")).toBeHidden();
    const merged = await snapshot(page);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toEqual(original[0]);
    expect(merged[1]).toMatchObject({ name: "SYNTH DFW WEST", receive_only: true });
    await expect(page.locator("#radio-profile")).toHaveValue(target);
    await expect(squelch).toHaveValue("3");
    await expectSaved(page, merged);
});

test("direct single transfer blocks invalid loadouts, rolls back write failures and detects stale drafts", async ({ page, context }) => {
    await page.goto("/builder");
    await page.locator('[data-field="name"]').fill("UNFINISHED");
    await expectSaved(page, await snapshot(page));
    const next = context.waitForEvent("page");
    await page.locator(".atlas-launch").click();
    const atlas = await next;
    await ready(atlas);
    await atlas.locator("#explore").click();
    await atlas.locator("#row-dfw-east").click();
    await atlas.locator("#sendSite").click();
    await expect(page.locator("#atlas-status")).toContainText("Compatibility errors");
    await expect(page.locator("#atlas-confirm")).toBeDisabled();
    await page.locator("#atlas-cancel").click();
    await expect(atlas.locator("#transferText")).toContainText("No channels");
    await page.locator('[data-field="receive_frequency_mhz"]').fill("146.52");
    const before = await snapshot(page);
    await expectSaved(page, before);
    await atlas.locator("#transferDismiss").click();
    await atlas.locator("#sendSite").click();
    await expect(page.locator("#atlas-confirm")).toBeEnabled();
    await page.evaluate(() => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function () {
            Storage.prototype.setItem = original;
            throw new Error("Storage full");
        };
    });
    await page.locator("#atlas-confirm").click();
    await expect(page.locator("#atlas-status")).toContainText("Storage full");
    expect(await snapshot(page)).toEqual(before);
    await expectSaved(page, before);
    await page.locator("#atlas-cancel").click();
    await expect(atlas.locator("#transferText")).toContainText("No channels");
    await atlas.locator("#transferDismiss").click();
    await atlas.locator("#sendSite").click();
    await expect(page.locator("#atlas-confirm")).toBeEnabled();
    const other = JSON.stringify([{ ...before[0], name: "OTHER TAB" }]);
    await atlas.evaluate(([key, value]) => localStorage.setItem(key, value), [draftKey, other]);
    await expect(page.locator("#atlas-confirm")).toBeDisabled();
    await expect(page.locator("#atlas-status")).toContainText("another tab");
    await page.keyboard.press("Escape");
    expect(await savedDraft(page)).toBe(other);
    expect(await snapshot(page)).toEqual(before);
});
