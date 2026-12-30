import { readFile } from "node:fs/promises";
import { test, expect } from "./browser.fixture.mjs";

const wait = { timeout: 30000 };
async function open(page) {
    await page.goto("/atlas");
    const el = id => page.locator("#" + id);
    await expect(el("switchSim")).toBeEnabled(wait);
    await el("dmrOpen").click();
    await expect(el("dmrGroup")).toHaveValue("Practice · TG 91");
    return el;
}

test("DMR route, site coverage, switching and CSV stay local and planning only", async ({ page }) => {
    const outside = [];
    page.on("request", r => {
        if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1") outside.push(r.url());
    });
    const el = await open(page);
    await el("discApply").click();
    await expect(el("dmrReport")).toBeVisible(wait);
    await expect(el("tripStyle")).toHaveValue("voice");
    await expect(el("dmrReading")).toContainText(/Clear.*CC 1 · TS 1 · TG 91.*dBm/);
    await expect(el("discSave")).toBeDisabled();
    await expect(el("sendRoute")).toBeHidden();
    for (const kind of ["channels", "legs", "samples"]) {
        const download = page.waitForEvent("download");
        await page.locator('[data-tripfile="' + kind + '"]').click();
        const csv = await readFile(await (await download).path(), "utf8");
        expect(csv).toContain('"color_code","time_slot"');
        expect(csv).toContain('"Practice","91","-116","-116","6"');
        if (kind === "samples") expect(csv).toContain('"Clear"');
    }
    await el("switchSim").click();
    await expect(el("switchChannel")).toContainText("CC 1 · TS 1 · TG 91");
    await el("simStop").click();
    await el("dmrLayer").selectOption("0");
    await expect(el("dmrHeat")).toBeVisible(wait);
    await expect(el("dmrStatus")).toContainText(/[1-9]\d+ of \d+ cells modeled/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await el("dmrLayer").selectOption("");
    await expect(el("dmrHeat")).toBeHidden();
    await el("eqEdit").click();
    await el("eqKind").selectOption("bf");
    await el("eqApply").click();
    await expect(el("discStatus")).toContainText("excluded by the radio profile", wait);
    await expect(el("dmrLayer")).toBeDisabled();
    expect(outside).toEqual([]);
});

test("DMR access and the two receiver thresholds gate route availability", async ({ page }) => {
    const el = await open(page);
    await el("dmrGroup").selectOption("Practice · TG 3100");
    await el("dmrCC").selectOption("1");
    await el("dmrSlot").selectOption("1");
    await el("dmrRX").fill("-59");
    await el("discApply").click();
    await expect(el("discError")).toBeVisible();
    await el("dmrRX").fill("-60");
    await el("discApply").click();
    await expect(el("discStatus")).toContainText("No matching sites", wait);
    await el("discEdit").click();
    await el("dmrSlot").selectOption("2");
    await el("discApply").click();
    await expect(el("dmrStats")).toContainText("below threshold", wait);
    await expect(el("dmrReading")).toContainText("CC 1 · TS 2 · TG 3100");
    await expect(el("tripCurrent")).toContainText("Below +10 dB route minimum");
    await expect(el("dmrCutoffs")).toContainText("Clear at +6 dB · Route minimum +10 dB");
    await el("discEdit").click();
    await el("discBook").selectOption("demo");
    await expect(el("dmrFilters")).toBeHidden();
    await el("discApply").click();
    await expect(el("discSave")).toBeEnabled(wait);
    await expect(el("dmrReport")).toBeHidden();
    await expect(el("tripStyle")).toHaveValue("site");
});

test("project restore keeps the DMR catalog, access and sensitivities in Route and Explore", async ({ page }) => {
    const el = await open(page);
    await el("dmrGroup").selectOption("Practice · TG 3100");
    await el("dmrSite").fill("-110");
    await el("dmrFade").fill("12");
    await el("discApply").click();
    await expect(el("dmrReading")).toContainText("TG 3100", wait);
    await el("projects").click();
    await el("projectName").fill("Digital");
    await el("projectSave").click();
    await expect(el("projectStatus")).toContainText("in this browser");
    await page.reload();
    await expect(el("switchSim")).toBeEnabled(wait);
    await el("projects").click();
    await page.getByRole("button", { name: "Open Digital" }).click();
    await el("projectConfirm").click();
    await expect(el("dmrReport")).toBeVisible(wait);
    await expect(el("dmrReading")).toContainText("TG 3100");
    await el("discEdit").click();
    await expect(el("dmrSite")).toHaveValue("-110");
    await expect(el("dmrFade")).toHaveValue("12");
    await el("discClose").click();
    await el("explore").click();
    await el("mode").selectOption("DMR");
    await page.locator(".rowMain").first().click();
    await expect(el("detail")).toContainText("DMR access");
    await expect(el("sendSite")).toBeDisabled();
});

test("mixed catalog and custom DMR limits carry the selected access into radio review", async ({ page }) => {
    const el = await open(page);
    const example = page.waitForEvent("download");
    await el("discTemplate").click();
    const catalog = JSON.parse(await readFile(await (await example).path(), "utf8"));
    const { dmr, ...analog } = catalog.records[0];
    catalog.records.push({ ...analog, mode: "FM", id: "analog" });
    for (const site of catalog.records) {
        if (site.dmr) site.dmr.color_code = 0;
    }
    await el("discFile").setInputFiles({
        name: "mixed.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(catalog)),
    });
    await expect(el("discMeta")).toContainText("mixed.json");
    await el("discMode").selectOption("DMR");
    await el("dmrCC").selectOption("0");
    await el("discApply").click();
    await expect(el("dmrReading")).toContainText("CC 0", wait);
    await el("eqEdit").click();
    await el("eqKind").selectOption("custom");
    await el("eqMode").selectOption("DMR");
    await expect(el("eqTones")).toBeDisabled();
    await el("eqApply").click();
    await expect(el("eqResult")).toBeVisible(wait);
    await el("eqSummary").click();
    const download = page.waitForEvent("download");
    await el("eqReport").click();
    const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
    expect(report.planning_only).toBe(true);
    expect(report.dmr.cc).toBe(0);
    expect(report.channels.length).toBeGreaterThan(0);
    for (const c of report.channels) {
        expect(c.mode).toBe("DMR");
        expect(c.dmr).toMatchObject({ color_code: 0, network: dmr.network, talkgroup: dmr.talkgroup });
    }
});
