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

async function openRadio(page) {
    await scenario(page).selectOption("radio");
    await pick(page).click();
    await expect(page.locator("#radio")).toBeHidden();
    await connect(page).click();
    await expect(page.locator("#radio")).toBeVisible();
    await expect(page.locator("#results")).toBeEmpty();
}

test("virtual radio shows only requested data and verifies a reset", async ({ page }) => {
    await openRadio(page);
    const values = page.locator("#results dd");
    await button(page, "Identify simulated radio").click();
    await expect(values).toHaveText([
        "Radio Loadout Simulation", "RL-SIM-01", "SIM-1.0", "SIM-A", "Virtual analog handheld",
    ]);
    await button(page, "View simulated capabilities").click();
    await expect(values).toHaveCount(7);
    await expect(values.nth(5)).toHaveText("128");
    await expect(values.nth(6)).toHaveText("FM, NFM");
    await page.locator("#delivery").selectOption("fragmented");
    await button(page, "Read simulated configuration summary").click();
    await expect(values.nth(7)).toHaveText("3");
    await expect(values.nth(8)).toHaveText("3328");
    await expect(values.nth(9)).toHaveText("Valid");
    await button(page, "Reset simulated radio").click();
    await expect(page.locator("#progress")).toContainText("restored and verified");
    await expect(page.locator("#results")).toBeEmpty();
});

test("disconnect clears results and retires a delayed reply before reconnect", async ({ page }) => {
    await openRadio(page);
    await button(page, "Identify simulated radio").click();
    await page.locator("#delivery").selectOption("delayed");
    await button(page, "View simulated capabilities").click();
    await expect(button(page, "Reset simulated radio")).toBeDisabled();
    await expect(button(page, "Release delayed response")).toBeVisible();
    await unplug(page).click();
    await expect(state(page)).toHaveText("Closed");
    await expect(page.locator("#results")).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText("disconnected unexpectedly");
    await connect(page).click();
    await expect(page.locator("#results")).toBeEmpty();
    await page.locator("#delivery").selectOption("delayed");
    await button(page, "Read simulated configuration summary").click();
    await button(page, "Release delayed response").click();
    await expect(page.locator("#results dd")).toHaveText(["3", "3328", "Valid"]);
    await disconnect(page).click();
    await scenario(page).selectOption("normal");
    await expect(page.locator("#results")).toHaveCount(0);
    await expect(page.locator("#radio")).toBeHidden();
});

test("bad replies close the session without publishing data, and recovery requires reconnect", async ({ page }) => {
    await openRadio(page);
    for (const fault of ["malformed", "truncated", "disconnect"]) {
        await page.locator("#delivery").selectOption(fault);
        await button(page, "Identify simulated radio").click();
        await expect(state(page)).toHaveText("Closed");
        await expect(page.getByRole("alert")).toContainText(/malformed|disconnect/);
        await expect(page.locator("#results")).toHaveCount(0);
        await connect(page).click();
    }
    await button(page, "Identify simulated radio").click();
    await expect(page.locator("#results")).toContainText("RL-SIM-01");
});

test("virtual radio controls are reachable by keyboard at 320 pixels", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await page.keyboard.press("Tab");
    await expect(scenario(page)).toBeFocused();
    await scenario(page).selectOption("radio");
    await page.keyboard.press("Tab");
    await expect(pick(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(state(page)).toHaveText("Open");
    await page.keyboard.press("Tab");
    await expect(disconnect(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(unplug(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator("#delivery")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(button(page, "Identify simulated radio")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#results")).toContainText("RL-SIM-01");
    for (const name of ["View simulated capabilities", "Read simulated configuration summary", "Reset simulated radio"]) {
        await page.keyboard.press("Tab");
        await expect(button(page, name)).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    for (const control of await page.locator("#radio select, #radio button:visible").all()) {
        const bounds = await control.boundingBox();
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    }
});

test("a checksum-valid malformed image clears the previous summary until a fresh read", async ({ page }) => {
    await openRadio(page);
    const read = button(page, "Read simulated configuration summary");
    for (const fault of ["setting", "firmware"]) {
        await read.click();
        await expect(page.locator("#results dd")).toHaveText(["3", "3328", "Valid"]);
        // Alter only the next combined memory reply, entirely inside this test page.
        await page.evaluate((field) => {
            const prototype = ReadableStreamDefaultController.prototype;
            const enqueue = prototype.enqueue;
            prototype.enqueue = function (chunk) {
                if (chunk instanceof Uint8Array && chunk[0] === 0x53 && chunk[1] === 3) {
                    prototype.enqueue = enqueue;
                    const image = chunk.subarray(4);
                    if (field === "setting") image[128] = 255;
                    else {
                        image.copyWithin(59, 56, 63);
                        image.set([0xef, 0xbb, 0xbf], 56);
                    }
                    let hash = 2166136261;
                    for (const byte of image.subarray(0, -4)) hash = Math.imul(hash ^ byte, 16777619);
                    new DataView(image.buffer, image.byteOffset).setUint32(image.length - 4, hash, true);
                }
                return enqueue.call(this, chunk);
            };
        }, fault);
        await read.click();
        await expect(state(page)).toHaveText("Closed");
        await expect(page.getByRole("alert")).toContainText("invalid configuration");
        await expect(page.locator("#results")).toHaveCount(0);
        await expect(page.getByText("Valid", { exact: true })).toHaveCount(0);
        await connect(page).click();
        await expect(page.locator("#results")).toBeEmpty();
    }
    await read.click();
    await expect(page.locator("#results dd")).toHaveText(["3", "3328", "Valid"]);
});

test("driver selection and device verification are separate throughout a simulated session", async ({ page }) => {
    await openRadio(page);
    await expect(page.locator("#driver")).toContainText("RL-SIM-01 · Interface v1 · Simulation only");
    await expect(page.locator("#supported")).toContainText("configuration reading");
    await expect(page.locator("#unsupported")).toContainText("programming, readback verification, recovery, live control");
    const identity = page.locator("#identity");
    await expect(identity).toHaveText("Device identity unverified");
    await page.locator("#delivery").selectOption("delayed");
    await button(page, "View simulated capabilities").click();
    await expect(button(page, "Release delayed response")).toBeVisible();
    await expect(page.locator("#results")).toBeEmpty();
    await expect(identity).toHaveText("Device identity unverified");
    await button(page, "Release delayed response").click();
    await expect(page.locator("#results dd")).toHaveText(["128", "FM, NFM"]);
    await expect(identity).toHaveText("Device identity verified");
    await page.locator("#delivery").selectOption("normal");
    await button(page, "Reset simulated radio").click();
    await expect(identity).toHaveText("Device identity unverified");
    await button(page, "Read simulated configuration summary").click();
    await expect(page.locator("#results dd")).toHaveText(["3", "3328", "Valid"]);
    await expect(identity).toHaveText("Device identity verified");
    await disconnect(page).click();
    await connect(page).click();
    await expect(identity).toHaveText("Device identity unverified");
    await expect(page.locator("#results")).toBeEmpty();
});

test("failed implicit driver identification prevents a configuration request", async ({ page }) => {
    await openRadio(page);
    // Corrupt the firmware in the first normal identity reply without changing the frame length.
    await page.evaluate(() => {
        const prototype = ReadableStreamDefaultController.prototype;
        const enqueue = prototype.enqueue;
        window.replyIds = [];
        prototype.enqueue = function (chunk) {
            if (chunk instanceof Uint8Array && chunk[0] === 0x53) {
                window.replyIds.push(chunk[1]);
                if (chunk[1] === 1) {
                    const json = new TextDecoder().decode(chunk.subarray(4));
                    chunk.set(new TextEncoder().encode(json.replace("SIM-1.0", "SIM-2.0")), 4);
                }
            }
            return enqueue.call(this, chunk);
        };
    });
    await button(page, "Read simulated configuration summary").click();
    await expect(state(page)).toHaveText("Closed");
    await expect(page.getByRole("alert")).toContainText("firmware is unsupported");
    expect(await page.evaluate(() => window.replyIds)).toEqual([1]);
    await expect(page.locator("#results")).toHaveCount(0);
    await expect(page.locator("#identity")).toHaveCount(0);
});
