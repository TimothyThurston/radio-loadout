import { test, expect } from "./browser.fixture.mjs";

test("satellite passes run offline, replay Doppler and follow an imported orbit without changing Atlas", async ({ page }) => {
    const errors = [], external = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {
        if (/^https?:/.test(r.url()) && new URL(r.url()).hostname !== "127.0.0.1") external.push(r.url());
    });
    await page.goto("/atlas");
    const el = name => page.locator("#sat" + name);
    const origin = await page.locator("#origin").inputValue();
    await el("Open").click();
    await expect(el("Count")).toContainText("4 in 24 h");
    await expect(el("Source")).toContainText("Fictional");
    await expect(el("Live")).toBeDisabled();
    await expect(el("El")).toHaveText(/83\./);
    await expect(el("Warning")).toBeEmpty();
    expect(await el("Dialog").evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
    const map = el("Map");
    await expect.poll(() => map.evaluate(c => {
        const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let land = 0, track = 0;
        for(let i=0; i<pixels.length; i+=4) {
            if (pixels[i]===41 && pixels[i+1]===72) land++;
            if (pixels[i+1]>205 && pixels[i]<150) track++;
        }
        return land>500 && track>10;
    })).toBe(true);
    await el("Passes").locator("button").first().click();
    await expect(el("Clock")).toContainText("04:33:");
    await el("Time").fill("0");
    await expect(el("RxDelta")).toHaveText(/^\+/);
    await expect(el("TxDelta")).toHaveText(/^-/);
    await el("Time").fill("10000");
    await expect(el("RxDelta")).toHaveText(/^-/);
    await expect(el("TxDelta")).toHaveText(/^\+/);
    await el("Play").click();
    await expect(el("Clock")).toContainText("04:30:");
    await el("Play").click();
    await el("Day").click();
    await expect(el("Peak")).toBeDisabled();
    await el("Edit").click();
    await el("Text").fill("bad");
    await el("Apply").click();
    await expect(el("Error")).not.toBeEmpty();
    await el("Cancel").click();
    await expect(el("Source")).toContainText("Fictional");
    await el("Edit").click();
    const record = { OBJECT_NAME:"Test object", NORAD_CAT_ID:123456, EPOCH:new Date().toISOString(),
        MEAN_MOTION:15.5, MEAN_MOTION_DOT:0, MEAN_MOTION_DDOT:0, BSTAR:0,
        INCLINATION:51.64, RA_OF_ASC_NODE:45, ECCENTRICITY:0.0005, ARG_OF_PERICENTER:35, MEAN_ANOMALY:25 };
    await el("File").setInputFiles({ name:"test.json", mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify([record, {...record, NORAD_CAT_ID:123457}])) });
    await expect(el("Select").locator("option")).toHaveCount(2);
    await el("Select").selectOption("1");
    await el("Mask").fill("15");
    await el("Down").fill("145.8");
    await el("Apply").click();
    await expect(el("Object")).toContainText("123457");
    await expect(el("Boundary")).toHaveText("15° footprint");
    await expect(el("Rx")).toHaveText(/^145\./);
    await el("Live").click();
    await expect(el("Speed")).toContainText("Live");
    const current = await el("Clock").textContent();
    await expect(el("Clock")).not.toHaveText(current);
    await page.keyboard.press("Escape");
    await expect(el("Dialog")).toBeHidden();
    await el("Open").click();
    await expect(el("Live")).toHaveText("Track now");
    await el("Close").click();
    await expect(page.locator("#origin")).toHaveValue(origin);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
});
