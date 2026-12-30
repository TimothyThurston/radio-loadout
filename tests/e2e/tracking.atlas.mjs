import { readFile } from "node:fs/promises";
import { test, expect } from "./browser.fixture.mjs";

async function open(page) {
    await page.addInitScript(() => {
        const watches = window.watches = [];
        Object.defineProperty(navigator, "geolocation", { value: {
            watchPosition(fix, fail) { return watches.push({ fix, fail }) - 1; },
            clearWatch(id) { watches[id].stopped = true; },
        } });
        window.drive = (mile, overrides = {}, index = watches.length - 1) => {
            const [latitude, longitude] = coords(...trip.geo.at(mile));
            watches[index].fix({ timestamp: Date.now(), coords: {
                latitude, longitude, accuracy: 7, speed: 26.8224, heading: 94, ...overrides,
            } });
        };
    });
    await page.goto("/atlas");
    await expect(page.locator("#gpsToggle")).toBeEnabled({ timeout: 30_000 });
    expect(await page.evaluate(() => watches.length)).toBe(0);
}

test("live route progresses across a planned switch without moving the saved cursor or contacting providers", async ({ page }) => {
    const outside = [];
    page.on("request", r => {
        if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1") outside.push(r.url());
    });
    await open(page);
    const el = id => page.locator("#" + id);
    const exportTrip = async () => {
        await el("projects").click();
        await el("projectName").fill("GPS check");
        const pending = page.waitForEvent("download");
        await el("projectExport").click();
        const doc = JSON.parse(await readFile(await (await pending).path(), "utf8"));
        await el("projectClose").click();
        return doc;
    };
    const before = await exportTrip();
    await el("gpsToggle").click();
    await page.evaluate(() => drive(1));
    await expect(el("gpsMotion")).toHaveText("60 mph · 94° E");
    await expect(el("gpsTick")).toBeVisible();
    await expect(el("gpsProgress")).toContainText("1.00 mi");
    await expect(el("gpsNow")).toContainText("TEST1W");
    await expect(el("gpsNext")).toContainText("TEST1E · 146.123 MHz in 2.61 mi");
    await expect(el("gpsMarker")).toBeVisible();
    const tools = await page.locator("#map .zoom").boundingBox();
    const rail = await el("tripRail").boundingBox();
    expect(tools.y + tools.height).toBeLessThan(rail.y);
    const start = await el("gpsMarker").boundingBox();
    await page.evaluate(() => drive(5));
    await expect(el("gpsNow")).toContainText("TEST1E");
    expect(await el("gpsMarker").boundingBox()).not.toEqual(start);
    await expect(el("gpsNext")).toBeEmpty();
    expect(await exportTrip()).toEqual(before);
    await page.evaluate(() => drive(trip.geo.length));
    await expect(el("gpsSignal")).toHaveText("Route end");
    await expect(el("gpsProgress")).toContainText("100%");
    await el("gpsStop").click();
    await expect(el("tripSlider")).toBeVisible();
    await expect(el("gpsLocation")).toBeEmpty();
    await expect(el("gpsMarker")).toBeHidden();
    expect(await page.evaluate(() => watches[0].stopped)).toBe(true);
    expect(outside).toEqual([]);
});

test("live route stops on denial, new plans and exit and ignores expired or late fixes", async ({ page }) => {
    await open(page);
    const el = id => page.locator("#" + id);
    await el("gpsToggle").click();
    await page.evaluate(() => watches[0].fail({ code: 1 }));
    await expect(el("gpsStatus")).toContainText("denied");
    await el("gpsToggle").click();
    await page.evaluate(() => drive(1, {}, 0));
    await expect(el("gpsMarker")).toBeHidden();
    await page.evaluate(() => drive(1, { accuracy: 300 }));
    await expect(el("gpsSignal")).toContainText("Low accuracy");
    await page.evaluate(() => drive(1, { latitude: 34 }));
    await expect(el("gpsSignal")).toContainText("Off route");
    await expect(el("gpsNext")).toBeEmpty();
    await page.evaluate(() => watches[1].fail({ code: 3 }));
    await expect(el("gpsLocation")).toBeEmpty();
    await page.clock.install();
    await page.evaluate(() => drive(2, { speed: null, heading: null }));
    await expect(el("gpsMotion")).toHaveText("— mph · —");
    await expect(el("gpsTick")).toBeVisible();
    await page.clock.fastForward(21000);
    await expect(el("gpsSignal")).toContainText("No recent fix");
    await expect(el("gpsTick")).toBeHidden();
    await expect(el("gpsNow")).toBeEmpty();
    await page.locator('#tripProfiles [data-profile-id="mobile"]').click();
    await expect(el("gpsToggle")).toHaveText("Start GPS");
    await el("gpsToggle").click();
    await el("explore").click();
    expect(await page.evaluate(() => watches.map(w => w.stopped))).toEqual([true, true, true]);
    await expect(el("gpsLive")).toBeHidden();
});

test("live route distinguishes Austin coverage gaps and unknown segments", async ({ page }) => {
    await open(page);
    const el = id => page.locator("#" + id);
    await el("roadOpen").click();
    await page.locator("#roadExamples button").filter({ hasText: "Austin" }).click();
    await expect(el("tripTotals")).toContainText("118.74 mi", { timeout: 30_000 });
    await el("eqEdit").click();
    await el("eqKind").selectOption("bf");
    await el("eqHeld").fill("997");
    await el("eqApply").click();
    await expect(el("tripTotals")).toContainText("24.37 mi unknown", { timeout: 30_000 });
    await el("gpsToggle").click();
    await page.evaluate(() => drive(0));
    await expect(el("gpsGap")).toContainText("Gap in");
    await expect(el("gpsUnknown")).toContainText("Unknown in");
    for (const [status, label] of [["gap", "Predicted gap"], ["unknown", "Unknown coverage"]]) {
        await page.evaluate(status => {
            const leg = trip.plan.legs.find(l => l.status === status);
            drive((leg.start + leg.end) / 2);
        }, status);
        await expect(el("gpsNow")).toContainText(label);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.reload();
    await expect(el("gpsToggle")).toBeEnabled({ timeout: 30_000 });
    expect(await page.evaluate(() => watches.length)).toBe(0);
});

test("browser location permission reaches the Atlas page and pagehide clears the fix", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await page.goto("/atlas");
    const toggle = page.locator("#gpsToggle");
    await expect(toggle).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator("#gpsLocation")).toBeEmpty();
    await context.setGeolocation({ latitude: 32.9546, longitude: -97.14852, accuracy: 10 });
    // Some runners give the native geolocation provider and JS different clocks.
    // Synchronize only this synthetic permission check. The expiry test above
    // uses independent, deliberately stale readings.
    const stamp = await page.evaluate(() => new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(p => resolve(p.timestamp), reject, { timeout: 5000 })));
    if (Math.abs(Date.now() - stamp) > 60000) await page.clock.install({ time: new Date(stamp) });
    await toggle.click();
    await expect(page.locator("#gpsSignal")).toHaveText("On route", { timeout: 15_000 });
    await expect(page.locator("#gpsLocation")).toContainText("32.95460");
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect(page.locator("#gpsLocation")).toBeEmpty();
    await expect(toggle).toHaveText("Start GPS");
    await expect(page.locator("#gpsMarker")).toBeHidden();
    expect(await page.locator("#gpsMarker").evaluate(dot => dot.style.cssText)).toBe("");
});
