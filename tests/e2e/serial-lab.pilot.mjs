import { test, expect } from "./browser.fixture.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const pick = (page) => button(page, "Select simulated device");
const connect = (page) => button(page, "Connect");
const disconnect = (page) => button(page, "Disconnect");
const unplug = (page) => button(page, "Simulate unexpected disconnect");
const scenario = (page) => page.getByLabel("Simulation scenario");
const state = (page) => page.locator("#state");

test.beforeEach(async ({ page, baseURL }, testInfo) => {
    const errors = [];
    const requests = [];
    page.labChecks = { requests, errors };
    page.on("pageerror", (error) => errors.push(error.message));
    let loading = true;
    page.on("request", (request) => {
        const url = new URL(request.url());
        const localAsset = url.pathname.startsWith("/dev/serial/") ||
            url.pathname === "/dev/serial" || url.pathname === "/static/styles.css";
        if (!loading || url.origin !== baseURL || !localAsset || url.search || request.method() !== "GET") {
            requests.push(request.url());
        }
    });
    // Run the same simulation with and without an exposed native API on each engine.
    const available = testInfo.project.name.endsWith("-desktop");
    await page.addInitScript((exposeApi) => {
        window.nativeCalls = 0;
        const forbidden = () => {
            window.nativeCalls++;
            throw new Error("Native device access");
        };
        const api = exposeApi ? { requestPort: forbidden, getPorts: forbidden } : undefined;
        Object.defineProperty(navigator, "serial", { value: api });
        window.violations = [];
        document.addEventListener("securitypolicyviolation", (event) => {
            if (event.effectiveDirective === "connect-src" || /^https?:/.test(event.blockedURI)) {
                window.violations.push(event.blockedURI);
            }
        });
    }, available);
    await page.goto("/dev/serial");
    loading = false;
    await expect(pick(page)).toBeEnabled();
    await expect(state(page)).toHaveText("Closed");
    await expect(connect(page)).toBeDisabled();
    await expect(page.locator("#selection")).toHaveText("No device selected");
    await expect(page.locator("#secure")).toHaveText("Yes");
    await expect(page.locator("#api")).toHaveText(available ? "Available" : "Unavailable");
});

test.afterEach(async ({ page }) => {
    expect(page.labChecks).toEqual({ requests: [], errors: [] });
    expect(await page.evaluate(() => ({
        native: window.nativeCalls, violations: window.violations,
        local: localStorage.length, session: sessionStorage.length,
    }))).toEqual({ native: 0, violations: [], local: 0, session: 0 });
});

test("selection and each connection require explicit action, including after a disconnect", async ({ page }) => {
    await expect(page.getByText("Development only — simulated hardware. No physical radio is connected.")).toBeVisible();
    await pick(page).click();
    await expect(state(page)).toHaveText("Closed");
    await connect(page).click();
    await expect(state(page)).toHaveText("Open");
    await expect(pick(page)).toBeDisabled();
    await expect(connect(page)).toBeDisabled();
    await unplug(page).click();
    await expect(state(page)).toHaveText("Closed");
    await expect(page.getByRole("alert")).toContainText("disconnected unexpectedly");
    await expect(page.locator("#history li")).toHaveText(["Closed", "Opening", "Open", "Closing", "Closed"]);
    await connect(page).click();
    await expect(state(page)).toHaveText("Open");
    await expect(page.getByRole("alert")).toBeEmpty();
    await disconnect(page).click();
    await expect(state(page)).toHaveText("Closed");
    await expect(connect(page)).toBeEnabled();
});

test("cancellation, denied permission and unavailable or failing devices stay closed", async ({ page }) => {
    for (const [mode, message] of [
        ["cancel", "Selection cancelled"], ["denied", "Permission denied"],
        ["unavailable", "device is unavailable"], ["open-failure", "could not open"],
    ]) {
        await scenario(page).selectOption(mode);
        await pick(page).click();
        if (mode === "cancel" || mode === "denied") await expect(connect(page)).toBeDisabled();
        else await connect(page).click();
        await expect(page.getByRole("alert")).toContainText(message);
        await expect(state(page)).toHaveText("Closed");
        await expect(disconnect(page)).toBeDisabled();
    }
});

test("closing during delayed open ignores the late connection and permits a fresh attempt", async ({ page }) => {
    await scenario(page).selectOption("delayed");
    await pick(page).click();
    await connect(page).click();
    await expect(state(page)).toHaveText("Opening");
    await expect(connect(page)).toBeDisabled();
    await disconnect(page).click();
    await expect(state(page)).toHaveText("Closing");
    await expect(pick(page)).toBeDisabled();
    await button(page, "Finish delayed open").click();
    await expect(page.locator("#history li")).toHaveText(["Closed", "Opening", "Closing", "Closed"]);
    await expect(page.getByRole("alert")).toBeEmpty();
    await connect(page).click();
    await button(page, "Finish delayed open").click();
    await expect(state(page)).toHaveText("Open");
    await disconnect(page).click();
});

test("unexpected disconnect and failed cleanup are both visible and block reuse", async ({ page }) => {
    await scenario(page).selectOption("cleanup-failure");
    await pick(page).click();
    await connect(page).click();
    await unplug(page).click();
    await expect(state(page)).toHaveText("Faulted");
    await expect(page.getByRole("alert")).toContainText("disconnected unexpectedly");
    await expect(page.getByRole("alert")).toContainText("Cleanup failed");
    for (const control of [pick(page), connect(page), disconnect(page), unplug(page), scenario(page)]) {
        await expect(control).toBeDisabled();
    }
});

test("keyboard operation and controls fit at 320 pixels", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await page.keyboard.press("Tab");
    await expect(scenario(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(pick(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(connect(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(state(page)).toHaveText("Open");
    await page.keyboard.press("Tab");
    await expect(disconnect(page)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(state(page)).toHaveText("Closed");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    for (const control of await page.locator("select, button:visible").all()) {
        const bounds = await control.boundingBox();
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    }
});
