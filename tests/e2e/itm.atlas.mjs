import { readFile } from "node:fs/promises";
import { test, expect } from "./browser.fixture.mjs";

const wait = { timeout: 40000 };
async function open(page) {
    await page.goto("/atlas");
    const el = id => page.locator("#" + id);
    await expect(el("switchSim")).toBeEnabled(wait);
    await el("tripPropagation").click();
    await expect(el("itmMode")).toHaveValue("classic");
    await el("itmMode").selectOption("itm");
    await page.locator('[name="reliability"]').fill("90");
    return el;
}
async function csv(page, button) {
    const pending = page.waitForEvent("download");
    await button.click();
    return readFile(await (await pending).path(), "utf8");
}

test("ITM compares like-for-like routes, also on DMR, and reopens saved settings offline", async ({ page }) => {
    const requests = [];
    page.on("request", r => {
        if (r.url().endsWith("itm.wasm") || (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1"))
            requests.push(r.url());
    });
    const el = await open(page);
    expect(requests).toEqual([]);
    await el("itmApply").click();
    await expect(el("itmDistance")).toContainText("23.80 mi ITM · 29.66 mi Atlas", wait);
    await expect(el("itmCompared")).toContainText("0.00 mi unknown");
    const rows = await csv(page, page.locator('[data-tripfile="samples"]'));
    expect(rows).toContain('"NTIA_ITM_P2P","12","5","301","1","15","0.005","90","50"');
    expect(rows).toContain("_atlas_margin_db");
    await el("dmrOpen").click();
    await el("discApply").click();
    await expect(el("dmrReport")).toBeVisible(wait);
    await expect(el("itmTrip")).toBeVisible();
    await el("projects").click();
    await el("projectName").fill("Longley");
    await el("projectSave").click();
    await expect(el("projectStatus")).toContainText("in this browser");
    await page.reload();
    await expect(el("switchSim")).toBeEnabled(wait);
    await el("projects").click();
    await page.getByRole("button", {name:"Open Longley"}).click();
    await el("projectConfirm").click();
    await expect(el("itmTrip")).toBeVisible(wait);
    await expect(el("tripPropagation")).toContainText("90% R");
    await expect(el("dmrReport")).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests.every(s => s.endsWith("/atlas/files/itm.wasm"))).toBe(true);
});

test("ITM drives both coverage directions and network comparisons and can return to Atlas", async ({page}) => {
    const el = await open(page);
    await el("itmApply").click();
    await expect(el("itmTrip")).toBeVisible(wait);
    await el("coverage").click();
    await expect(el("itmCompare")).toBeVisible(wait);
    await expect(el("itmMechanism")).toContainText("↓");
    await expect(el("itmTerrain")).toContainText("N-units");
    await expect(el("fieldBtn")).toBeDisabled();
    await expect(el("pathBudget")).toBeHidden();
    await el("terrainOpen").click();
    await expect(el("terrainMeta")).toContainText("Longley–Rice");
    await expect(el("terrainNote")).toContainText("4/3-Earth");
    await expect(el("terrainPose")).toContainText("Orbit");
    await el("terrainClose").click();
    const profile = await csv(page, el("profileExport"));
    expect(profile).toContain("itm_down_db,itm_up_db");
    expect(profile).toContain("atlas_down_db,atlas_up_db");
    await el("netTab").click();
    await expect(el("itmNet")).toContainText("Best two-way margin", wait);
    const station = await csv(page, el("netExportPoint"));
    expect(station).toContain("atlas_margin_db,itm_flags");
    await el("netPropagation").click();
    await el("itmMode").selectOption("classic");
    await el("itmApply").click();
    await expect(el("itmNet")).toBeHidden(wait);
    await el("coverage").click();
    await expect(el("fieldBtn")).toBeEnabled(wait);
    await expect(el("itmCompare")).toBeHidden();
    await expect(el("pathBudget")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("ITM load failure preserves the previous model and permits retry", async ({page}) => {
    const el = await open(page);
    await page.route("**/itm.wasm", route => route.fulfill({body: "broken"}), {times:1});
    await el("itmApply").click();
    await expect(el("itmError")).toContainText("Could not load");
    await expect(el("tripPropagation")).toContainText("Knife edge");
    await el("itmReset").click();
    await el("itmApply").click();
    await expect(el("itmTrip")).toBeVisible(wait);
    await expect(el("tripPropagation")).toContainText("50% R");
});
