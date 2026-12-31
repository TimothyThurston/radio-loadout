import { test, expect } from "./browser.fixture.mjs";

test("3D coverage inspects the active link and keeps the RF results independent of the camera", async ({ page }) => {
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto("/atlas");
    const el = id => page.locator("#" + id);
    const t = id => el("terrain" + id);
    await expect(el("switchSim")).toBeEnabled({ timeout: 40000 });
    await el("coverage").click();
    await expect(t("Open")).toBeEnabled({ timeout: 40000 });
    await t("Open").click();
    await expect(t("Meta")).toContainText("Handheld");
    await expect(t("State")).toHaveText("Blocked");
    await expect(t("Gap")).toHaveText("-8.3 m");
    await expect(t("Layer")).toBeEnabled({ timeout: 50000 });
    await expect(t("Key")).toContainText("Strong two-way");
    expect(await t("Dialog").evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);

    const c = t("Canvas");
    const pixels = () => c.evaluate(canvas => {
        const { width, height } = canvas;
        const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
        let count = 0;
        for (let i = 0; i < data.length; i += 40) {
            if (data[i + 3] && data[i + 1] > data[i] && data[i + 1] > 130) count++;
        }
        return count;
    });
    // The legend updates synchronously. A frame from before the RF grid was
    // ready can already contain green pixels. Sample after the queued draw.
    const paintedPixels = async () => {
        await c.evaluate(() => new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return pixels();
    };
    const original = await paintedPixels();
    expect(original).toBeGreaterThan(100);
    await t("Layer").selectOption("");
    await expect(t("Key")).toContainText("Elevation");
    const elevation = await paintedPixels();
    expect(elevation).toBeLessThan(original * 0.8);
    await t("Layer").selectOption("two");
    await expect(t("Key")).toContainText("Strong two-way");
    expect(await paintedPixels()).toBeGreaterThan(elevation / 0.8);
    await t("Layer").selectOption("zone");
    await expect(t("Key")).toContainText("60% clear");
    await t("Zone").selectOption("0.6");
    await expect(t("ZoneKey")).toContainText("60%");
    await t("Zone").selectOption("0");
    await expect(t("ZoneKey")).toBeHidden();
    const radius = await t("Radius").textContent();
    await t("Band").selectOption("up");
    await expect(t("Radius")).not.toHaveText(radius);
    await t("Scale").fill("1");
    await expect(t("Factor")).toHaveText("1×");
    await expect(t("Gap")).toHaveText("-8.3 m");
    await t("Index").fill("0");
    await expect(t("State")).toHaveText("Clear");
    await expect(t("Gap")).toHaveText("45.0 m");
    await t("Critical").click();
    await expect(t("Gap")).toHaveText("-8.3 m");
    await t("Side").click();
    await expect(t("Cut")).toBeChecked();
    await expect(t("Pose")).toContainText("Tilt 0°");
    await t("Top").click();
    await expect(t("Pose")).toContainText("Tilt 90°");
    await t("Orbit").click();
    await expect(t("Pose")).toContainText("Orbit -16°");
    await c.scrollIntoViewIfNeeded();
    const box = await c.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 30, { steps: 3 });
    await page.mouse.up();
    await expect(t("Pose")).not.toContainText("Orbit -16°");
    await c.press("+");
    await expect(t("Pose")).not.toContainText("1.0× zoom");
    await c.press("0");
    await expect(t("Pose")).toContainText("1.0× zoom");
    await c.press("Escape");
    await expect(t("Dialog")).not.toBeVisible();
    await expect(el("rfPanel")).toBeVisible();
    await page.locator('[data-profile="base"]').click();
    await t("Open").click();
    await expect(t("Meta")).toContainText("Base station");
    await t("Index").press("End");
    await expect(t("Gap")).toHaveText("10.0 m");
    await t("Close").click();
    await expect(t("Dialog")).not.toBeVisible();
    expect(errors).toEqual([]);
});
