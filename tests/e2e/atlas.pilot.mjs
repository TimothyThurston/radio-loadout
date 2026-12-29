import { readFile } from "node:fs/promises";
import { test, expect } from "./browser.fixture.mjs";
import { restoreBackup } from "./builder.fixture.mjs";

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
});
