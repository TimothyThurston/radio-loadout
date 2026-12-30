import { crc32, deflateSync } from "node:zlib";
import { test, expect } from "./browser.fixture.mjs";

// Valid constant Terrarium RGB and WorldCover grayscale+alpha PNGs.
// External requests are intercepted. No public map service is used by CI.
function raster(size, pixel) {
    function chunk(name, bytes) {
        const out = Buffer.alloc(12 + bytes.length);
        out.writeUInt32BE(bytes.length);
        out.write(name, 4);
        bytes.copy(out, 8);
        out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
        return out;
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size);
    header.writeUInt32BE(size, 4);
    header[8] = 8;
    header[9] = pixel.length === 3 ? 2 : 4;
    const row = Buffer.alloc(1 + size * pixel.length);
    row.fill(Buffer.from(pixel), 1);
    const data = deflateSync(Buffer.concat(Array(size).fill(row)));
    return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
        chunk("IDAT", data), chunk("IEND", Buffer.alloc(0))]);
}

const images = {
    "s3.amazonaws.com": raster(256, [128, 123, 0]),
    "planetarycomputer.microsoft.com": raster(1024, [50, 255]),
    "basemap.nationalmap.gov": raster(256, [12, 61, 13]),
};

async function start(page, intercept) {
    const calls = [], errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("https://**/*", async route => {
        const url = new URL(route.request().url());
        calls.push(url);
        if (intercept) return intercept(route);
        const body = images[url.hostname];
        if (!body) return route.abort();
        return route.fulfill({ body, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await page.goto("/atlas");
    await expect(page.locator("#discSave")).toBeEnabled({ timeout: 25000 });
    return { calls, errors };
}

async function houston(page) {
    await page.locator("#tripEdit").click();
    await page.locator("#tripTitle").fill("Houston study");
    await page.locator("#tripPoints").fill("29.77,-95.34\n29.78,-95.33");
    await page.locator("#tripUse").click();
    await expect(page.locator("#tripName")).toHaveText("Houston study");
    await expect(page.locator("#regionRead")).toContainText("Mi ");
}

test("offline corridor supplies RF and map data after reload and retains shared tiles", async ({ page }) => {
    const { calls, errors } = await start(page);
    const el = id => page.locator("#" + id);
    await houston(page);
    await expect(el("regionRead")).toContainText("No elevation");
    await el("offlineRoute").click();
    await el("offlineWidth").selectOption("1");
    await expect(el("offlinePrivacy")).toContainText("USGS, AWS, Microsoft");
    expect(calls).toHaveLength(0);
    await el("offlineSave").click();
    await expect(el("offlineStatus")).toContainText("Saved", { timeout: 20000 });
    await expect(el("regionRead")).toContainText("123 m elevation · 100% built");
    expect([...new Set(calls.map(url => url.hostname))].sort()).toEqual(Object.keys(images).sort());
    const count = calls.length;
    await el("offlineName").fill("Shared copy");
    await expect(el("offlineSummary")).toContainText("0 online requests");
    await el("offlineSave").click();
    await expect(el("offlineList article")).toHaveCount(2);
    await el("offlineList .offlineRemove").first().click();
    await expect(el("offlineRelease")).toContainText("Frees 0 KiB");
    await el("offlineConfirm").click();
    await expect(el("offlineList article")).toHaveCount(1);
    await page.reload();
    await expect(el("discSave")).toBeEnabled({ timeout: 25000 });
    await houston(page);
    await expect(el("regionRead")).toContainText("123 m elevation · 100% built");
    await expect(el("regionLoad")).toBeHidden();
    await expect(el("imagery img[src^='blob:']:visible").first()).toBeVisible();
    await expect(el("network")).not.toBeChecked();
    expect(calls).toHaveLength(count);
    await el("offlineRoute").click();
    await el("offlineList .offlineRemove").click();
    await el("offlineKeep").click();
    await el("offlineList .offlineRemove").click();
    await el("offlineConfirm").click();
    await expect(el("offlineUsage")).toContainText("0 unique tiles");
    await expect(el("regionRead")).toContainText("No elevation");
    await expect(el("imagery img[src^='blob:']")).toHaveCount(0);
    expect(errors).toEqual([]);
});

test("offline map downloads can be canceled and reject invalid imagery without saving", async ({ page }) => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const { calls, errors } = await start(page, async route => {
        await gate;
        await route.fulfill({ contentType: "image/png", body: "invalid", headers: { "Access-Control-Allow-Origin": "*" } });
    });
    const el = id => page.locator("#" + id);
    await el("layerBtn").click();
    await el("offlineMap").click();
    await el("offlineTerrain").uncheck();
    await el("offlineLayer").selectOption("aerial");
    await el("offlineZoom").selectOption("10");
    await expect(el("offlineScope")).toHaveValue("view");
    await el("offlineSave").click();
    await expect.poll(() => calls.length).toBeGreaterThan(0);
    await el("offlineCancel").click();
    await expect(el("offlineStatus")).toContainText("Canceled");
    release();
    await el("offlineSave").click();
    await expect(el("offlineStatus")).toContainText("Could not load USGS imagery");
    await expect(el("offlineList article")).toHaveCount(0);
    expect(calls.every(url => url.pathname.includes("/USGSImageryOnly/MapServer/tile/"))).toBe(true);
    expect(errors).toEqual([]);
});

test("offline saved view is independent of projects and supplies enlarged aerial tiles", async ({ page }) => {
    const { calls, errors } = await start(page);
    const el = id => page.locator("#" + id);
    await el("explore").click();
    await el("streetZoom").click();
    await el("layerBtn").click();
    await el("offlineMap").click();
    await el("offlineLayer").selectOption("aerial");
    await el("offlineTerrain").uncheck();
    await el("offlineZoom").selectOption("11");
    await el("offlineName").fill("Aerial study");
    await el("offlineSave").click();
    await expect(el("offlineStatus")).toContainText("Saved", { timeout: 20000 });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(url => url.pathname.includes("/USGSImageryOnly/MapServer/tile/"))).toBe(true);
    const count = calls.length;
    await page.reload();
    await expect(el("discSave")).toBeEnabled({ timeout: 25000 });
    await el("offlineRoute").click();
    await page.getByRole("button", { name: "View", exact: true }).click();
    await expect(el("map")).toHaveAttribute("data-style", "aerial");
    await el("streetZoom").click();
    await expect(el("imagery img.aerial[src^='blob:']:visible").first()).toBeVisible();
    await expect(el("tileText")).toContainText("Enlarged saved tiles");
    await el("projects").click();
    await expect(el("projectList")).toHaveText("No saved projects yet.");
    expect(calls).toHaveLength(count);
    expect(errors).toEqual([]);
});
