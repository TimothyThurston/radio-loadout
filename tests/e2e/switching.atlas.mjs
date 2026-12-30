import { readFile } from "node:fs/promises";
import { test, expect } from "./browser.fixture.mjs";

async function open(page) {
    await page.addInitScript(() => {
        window.calls = 0;
        Object.defineProperty(navigator, "geolocation", { value: {
            watchPosition(fix, fail) {
                window.atMile = (mile, changes = {}) => {
                    const [latitude, longitude] = coords(...trip.geo.at(mile));
                    fix({ timestamp: Date.now(), coords: { latitude, longitude, accuracy: 5, ...changes } });
                };
                window.timeoutFix = () => fail({ code: 3 });
                return ++window.calls;
            },
            clearWatch(id) { window.stopped = id; },
        } });
    });
    await page.goto("/atlas");
    await expect(page.locator("#switchSim")).toBeEnabled({ timeout: 30000 });
    return id => page.locator("#" + id);
}

test("switching simulation plays the loadout, supports hold and restores the manual cursor without GPS", async ({ page }) => {
    const outside = [];
    page.on("request", r => {
        if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1") outside.push(r.url());
    });
    const el = await open(page);
    await el("tripSlider").press("ArrowRight");
    const cursor = await el("tripSlider").inputValue();
    await el("switchSim").click();
    await expect(el("switchMode")).toHaveText("Simulation · Auto");
    await expect(el("gpsToggle")).toBeDisabled();
    await expect(el("switchChannel")).toContainText("TEST1W");
    await expect(el("simDot")).toBeVisible();
    await el("simStep").click();
    await expect(el("simDistance")).toContainText("0.25 /");
    await el("switchHold").selectOption("1");
    await expect(el("switchChannel")).toContainText("TEST1E");
    await expect(el("switchReason")).toContainText("Manual hold");
    await el("switchHold").selectOption("-1");
    await expect(el("switchChannel")).toContainText("TEST1W");
    await el("simRate").selectOption("300");
    await el("simPlay").click();
    await expect(el("simPlay")).toHaveText("Pause");
    await expect(el("switchChannel")).toContainText("TEST1E", { timeout: 12000 });
    await expect(el("simPlay")).toHaveText("Replay", { timeout: 15000 });
    await el("simReset").click();
    await expect(el("switchCount")).toHaveText("0 changes");
    await el("simSeek").press("End");
    await expect(el("simPlay")).toHaveText("Replay");
    await expect(el("switchChannel")).toContainText("TEST1E");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await el("simStop").click();
    await expect(el("tripSlider")).toHaveValue(cursor);
    await expect(el("gpsToggle")).toBeEnabled();
    expect(await page.evaluate(() => calls)).toBe(0);
    expect(outside).toEqual([]);
});

test("GPS switching honors dwell, tuning choices, loss of fix, and plan replacement", async ({ page }) => {
    const el = await open(page);
    await expect(el("switchGPS")).not.toBeChecked();
    await el("switchGPS").check();
    await el("gpsToggle").click();
    await page.evaluate(() => atMile(0));
    await expect(el("switchChannel")).toContainText("TEST1W");
    await page.evaluate(() => atMile(8));
    await expect(el("switchReason")).toContainText("Dwell");
    await el("switchTune").click();
    await el("switch-dwell").fill("0");
    await el("switch-lead").fill("15");
    await el("switchApply").click();
    await expect(el("switchReason")).toContainText("Lead below");
    await el("switchHold").selectOption("1");
    await expect(el("switchChannel")).toContainText("TEST1E");
    await page.evaluate(() => atMile(1, { accuracy: 200 }));
    await expect(el("switchChannel")).toHaveText("No channel selected");
    await expect(page.locator(".autoSite")).toHaveCount(0);
    await page.evaluate(() => atMile(1));
    await expect(el("switchChannel")).toContainText("TEST1E");
    await page.evaluate(() => timeoutFix());
    await expect(el("switchChannel")).toHaveText("No channel selected");
    await el("switchHold").selectOption("-1");
    await page.evaluate(() => atMile(1));
    await expect(el("switchChannel")).toContainText("TEST1W");
    await page.locator('#tripProfiles [data-profile-id="mobile"]').click();
    await expect(el("switchPanel")).toBeHidden();
    await expect(el("switchGPS")).not.toBeChecked();
    await expect(el("switchSim")).toBeEnabled({ timeout: 25000 });
    expect(await page.evaluate(() => stopped)).toBe(1);
});

test("project settings round-trip without active switching, reject bad values and accept older projects", async ({ page }) => {
    const el = await open(page);
    await el("switchEdit").click();
    await el("switch-extra").fill("31");
    await el("switchApply").click();
    await expect(el("switchDialog")).toBeVisible();
    await el("switch-extra").fill("12");
    await el("switch-lead").fill("6");
    await el("switch-dwell").fill("75");
    await el("switchApply").click();
    await el("switchGPS").check();
    await el("switchSim").click();
    await expect(el("switchReason")).toContainText("No channel meets");
    await el("switchHold").selectOption("0");
    await expect(el("switchReason")).toContainText("Held channel unavailable");
    await el("projects").click();
    await el("projectName").fill("Switch settings");
    const pending = page.waitForEvent("download");
    await el("projectExport").click();
    const doc = JSON.parse(await readFile(await (await pending).path(), "utf8"));
    expect(doc.route.switching).toEqual({ extra: 12, lead: 6, dwell: 75 });
    const upload = async () => el("projectFile").setInputFiles({
        name: "drive.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)),
    });
    doc.route.switching.extra = 90;
    await upload();
    await expect(el("projectStatus")).toContainText("Check channel switching settings");
    doc.route.switching.extra = 12;
    await upload();
    await el("projectConfirm").click();
    await expect(el("switchSim")).toBeEnabled({ timeout: 25000 });
    await expect(el("switchGPS")).not.toBeChecked();
    await expect(el("switchPanel")).toBeHidden();
    await expect(el("switchSummary")).toContainText("6 dB lead · 75 s dwell");
    await el("projects").click();
    delete doc.route.switching;
    await upload();
    await el("projectConfirm").click();
    await expect(el("switchSummary")).toContainText("3 dB lead · 30 s dwell");
    expect(await page.evaluate(() => calls)).toBe(0);
});
