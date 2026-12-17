import { createHash } from "node:crypto";
import { createVirtualRadio } from "../js/serial-lab/virtual-radio.mjs";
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

async function capture(page) {
    await openRadio(page);
    await button(page, "Capture original image").click();
    await expect(page.locator("#image-message")).toContainText("Captured and verified");
    await expect(page.locator("#image-status")).toHaveText("Original preserved offline");
}

async function downloadOriginal(page) {
    const waiting = page.waitForEvent("download");
    await button(page, "Export original backup").click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe("radio-loadout-original.rlimage");
    const parts = [];
    for await (const chunk of await download.createReadStream()) parts.push(chunk);
    await expect(page.locator("#image-message")).toContainText("download initiated");
    return Buffer.concat(parts);
}

function chooseBackup(page, buffer) {
    return page.locator("#import-image").setInputFiles({
        name: "synthetic.rlimage", mimeType: "application/octet-stream", buffer,
    });
}

function decide(page, yes) {
    page.once("dialog", (dialog) => yes ? dialog.accept() : dialog.dismiss());
}

test("image capture, download, offline import and re-export preserve the entire fixture", async ({ page }) => {
    await expect(button(page, "Capture original image")).toBeDisabled();
    await capture(page);
    const details = page.locator("#image-details");
    for (const label of ["Simulated capture", "rl-sim-01", "SIM-1.0 / SIM-A", "3328 bytes", "Matches original"]) {
        await expect(details).toContainText(label);
    }
    const file = await downloadOriginal(page);
    expect(file.subarray(0, 8).toString()).toBe("RLIMAGE\n");
    expect(file.readUInt16BE(8)).toBe(1);
    const offset = 18 + file.readUInt32BE(10);
    expect(file.readUInt32BE(14)).toBe(3328);
    expect(JSON.parse(file.toString("utf8", 18, offset))).toMatchObject({
        driver: "rl-sim-01", firmware: "SIM-1.0", length: 3328, algorithm: "SHA-256",
    });
    expect(file.subarray(offset, -32).equals(Buffer.from(createVirtualRadio().snapshot()))).toBe(true);
    const digest = createHash("sha256").update(file.subarray(0, -32)).digest();
    expect(file.subarray(-32).equals(digest)).toBe(true);
    await expect(details).toContainText(digest.toString("hex"));
    await unplug(page).click();
    await expect(state(page)).toHaveText("Closed");
    await expect(page.locator("#identity")).toHaveCount(0);
    await expect(details).toContainText(digest.toString("hex"));
    await button(page, "Compare images").click();
    await expect(page.locator("#image-message")).toContainText("0 changed bytes across 0 ranges");
    await button(page, "Reset working copy").click();
    await expect(page.locator("#image-message")).toContainText("Working copy reset");
    decide(page, false);
    await button(page, "Clear image workspace").click();
    await expect(details).toContainText("Simulated capture");
    decide(page, true);
    await button(page, "Clear image workspace").click();
    await expect(details).toBeEmpty();
    await expect(button(page, "Export original backup")).toBeDisabled();
    await chooseBackup(page, file);
    await expect(details).toContainText("Imported backup");
    await expect(state(page)).toHaveText("Closed");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
    await connect(page).click();
    await expect(page.locator("#identity")).toHaveText("Device identity unverified");
    await expect(page.locator("#results")).toBeEmpty();
    await expect(details).toContainText("Imported backup");
});

test("failed and cancelled replacements retain the preserved offline workspace", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    const details = page.locator("#image-details");
    const before = await details.innerText();
    const message = page.locator("#image-message");
    const corrupt = Buffer.from(file);
    corrupt[corrupt.length - 33] ^= 1;
    const incompatible = Buffer.from(file);
    incompatible.write("SIM-9.0", file.indexOf("SIM-1.0"));
    createHash("sha256").update(incompatible.subarray(0, -32)).digest().copy(incompatible, file.length - 32);
    for (const [bytes, error] of [[file.subarray(0, 12), "file size"], [corrupt, "SHA-256 mismatch"],
        [incompatible, "Unsupported backup firmware"]]) {
        await chooseBackup(page, bytes);
        await expect(message).toContainText(error);
        expect(await details.innerText()).toBe(before);
    }
    decide(page, false);
    await chooseBackup(page, file);
    await expect(message).toContainText("Replacement cancelled");
    decide(page, false);
    await button(page, "Capture original image").click();
    await expect(message).toContainText("Replacement cancelled");
    await expect(state(page)).toHaveText("Open");
    await page.locator("#delivery").selectOption("malformed");
    await button(page, "Capture original image").click();
    await expect(state(page)).toHaveText("Closed");
    await expect(message).toContainText("Capture interrupted");
    expect(await details.innerText()).toBe(before);
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
});

test("pending import cannot replace a newer choice or undo clearing", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    await disconnect(page).click();
    for (const clear of [false, true]) {
        await page.evaluate(() => {
            const picker = document.getElementById("import-image");
            const change = picker.onchange;
            picker.onchange = function (event) {
                picker.onchange = change;
                window.pendingImport = change.call(this, event);
            };
            const read = File.prototype.arrayBuffer;
            File.prototype.arrayBuffer = function () {
                File.prototype.arrayBuffer = read;
                return new Promise((resolve) => { window.finishFile = () => resolve(read.call(this)); });
            };
        });
        await chooseBackup(page, file);
        await expect(page.locator("#image-message")).toContainText("Validating");
        if (clear) {
            decide(page, true);
            await button(page, "Clear image workspace").click();
        } else await chooseBackup(page, file.subarray(0, 12));
        await page.evaluate(() => {
            window.finishFile();
            return window.pendingImport;
        });
        // A fresh export or import must remain independent of the retired File read.
        if (clear) {
            await expect(page.locator("#image-details")).toBeEmpty();
            await chooseBackup(page, file);
            await expect(page.locator("#image-details")).toContainText("Imported backup");
        } else {
            await expect(page.locator("#image-message")).toContainText("file size");
            expect((await downloadOriginal(page)).equals(file)).toBe(true);
            await expect(page.locator("#image-details")).toContainText("Simulated capture");
        }
    }
});

test("disconnect during SHA-256 retires capture even after reconnect", async ({ page }) => {
    await openRadio(page);
    await page.evaluate(() => {
        const capture = document.getElementById("capture");
        const click = capture.onclick;
        capture.onclick = function (event) {
            window.pendingCapture = click.call(this, event);
        };
        const digest = crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest = (...args) => {
            crypto.subtle.digest = digest;
            return new Promise((resolve) => { window.finishDigest = () => resolve(digest(...args)); });
        };
    });
    await button(page, "Capture original image").click();
    await page.waitForFunction(() => Boolean(window.finishDigest));
    await expect(page.locator("#image-details")).toBeEmpty();
    await expect(page.locator("#results")).toBeEmpty();
    await disconnect(page).click();
    await connect(page).click();
    await page.evaluate(() => {
        window.finishDigest();
        return window.pendingCapture;
    });
    await button(page, "View simulated capabilities").click();
    await expect(page.locator("#results dd")).toHaveText(["128", "FM, NFM"]);
    await expect(page.locator("#image-details")).toBeEmpty();
    await expect(page.locator("#image-message")).toContainText("Capture interrupted");
});

test("image controls and full digest fit at 320px with keyboard navigation", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await openRadio(page);
    await button(page, "Reset simulated radio").focus();
    await page.keyboard.press("Tab");
    await expect(button(page, "Capture original image")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#image-details")).toContainText("Original SHA-256");
    await button(page, "Capture original image").focus();
    for (const id of ["export-image", "import-image", "compare", "reset-working", "clear-images"]) {
        await page.keyboard.press("Tab");
        await expect(page.locator("#" + id)).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    for (const item of await page.locator("#images :is(input, button, dd)").all()) {
        const box = await item.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        const { name, scroll, width } = await item.evaluate((node) => ({
            name: node.id || node.textContent, scroll: node.scrollWidth, width: node.clientWidth,
        }));
        expect(scroll, name).toBeLessThanOrEqual(width + 1);
    }
});

for (const stage of ["delayed frame", "rejected hash"]) {
    test("clear and import retire a capture with a " + stage, async ({ page }) => {
        await capture(page);
        const file = await downloadOriginal(page);
        decide(page, true);
        await button(page, "Clear image workspace").click();
        await button(page, "Reset simulated radio").click();
        await expect(page.locator("#identity")).toHaveText("Device identity unverified");
        if (stage === "delayed frame") await page.locator("#delivery").selectOption("delayed");
        await page.evaluate((delayHash) => {
            const capture = document.getElementById("capture");
            const click = capture.onclick;
            capture.onclick = () => { window.retired = click(); };
            if (!delayHash) return;
            const digest = crypto.subtle.digest.bind(crypto.subtle);
            crypto.subtle.digest = () => {
                crypto.subtle.digest = digest;
                return new Promise((_, reject) => {
                    window.failHash = () => reject(new Error("obsolete digest"));
                });
            };
        }, stage === "rejected hash");
        await button(page, "Capture original image").click();
        if (stage === "delayed frame") await expect(page.locator("#release")).toBeVisible();
        else await page.waitForFunction(() => Boolean(window.failHash));
        await button(page, "Clear image workspace").click();
        await chooseBackup(page, file);
        await expect(page.locator("#image-details")).toContainText("Imported backup");
        if (stage === "delayed frame") {
            await expect(button(page, "Identify simulated radio")).toBeDisabled();
            await button(page, "Release delayed response").click();
        } else {
            await expect(button(page, "Identify simulated radio")).toBeEnabled();
            await page.evaluate(() => window.failHash());
        }
        await page.evaluate(() => window.retired);
        await expect(state(page)).toHaveText("Open");
        await expect(page.locator("#identity")).toHaveText("Device identity unverified");
        await expect(page.locator("#results")).toBeEmpty();
        await expect(page.locator("#errors")).toBeEmpty();
        await expect(page.locator("#image-message")).toContainText("Backup verified offline");
        await page.locator("#delivery").selectOption("normal");
        await button(page, "Identify simulated radio").click();
        await expect(page.locator("#results")).toContainText("RL-SIM-01");
        await button(page, "Read simulated configuration summary").click();
        await expect(page.locator("#results")).toContainText("3328");
        expect((await downloadOriginal(page)).equals(file)).toBe(true);
    });
}

test("replacement describes the validated original and candidate before the decision", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    const candidate = Buffer.from(file);
    const timestamp = JSON.parse(file.toString("utf8", 18, 18 + file.readUInt32BE(10))).capturedAt;
    const replacementTime = "2025-01-02T03:04:05.006Z";
    candidate.write(replacementTime, file.indexOf(timestamp));
    createHash("sha256").update(candidate.subarray(0, -32)).digest().copy(candidate, file.length - 32);
    const prompts = [];
    page.on("dialog", async (dialog) => {
        prompts.push(dialog.message());
        await dialog.accept();
    });
    await chooseBackup(page, candidate);
    await expect(page.locator("#image-details")).toContainText(replacementTime);
    expect(prompts).toHaveLength(1);
    for (const value of [timestamp, replacementTime, file.subarray(-32).toString("hex"),
        candidate.subarray(-32).toString("hex")]) expect(prompts[0]).toContain(value);
    expect((await downloadOriginal(page)).equals(candidate)).toBe(true);
});

test("decoded configuration shows exact fixture values and preserves the offline backup", async ({ page }) => {
    await expect(button(page, "Decode original")).toBeDisabled();
    await capture(page);
    await expect(page.locator("#supported")).toContainText("Offline image decoding available");
    const file = await downloadOriginal(page);
    await button(page, "Decode original").click();
    const image = page.locator("#decoded-image");
    await expect(image.locator("dd")).toHaveText([
        "Simulated capture", "Original", "rl-sim-01 · interface v1", "RL-SIM-01", "SIM-1.0 / SIM-A",
        "Format v1 · schema v1", "128 slots · 3 populated · 125 empty",
    ]);
    await expect(page.locator("#memories h4")).toHaveText([
        "Slot 0 · SIM A · FM", "Slot 4 · SIM RX · NFM", "Slot 127 · SIM PAIR · FM",
    ]);
    await expect(page.locator("#memories dd")).toHaveText([
        "11.000001 MHz", "11.000001 MHz", "None", "None", "Clear", "Included",
        "22.000002 MHz", "Receive only", "DCS 123", "Inactive · None", "Inactive · Clear", "Skipped",
        "33.000003 MHz", "44.000004 MHz", "CTCSS 91.5 Hz", "DCS 245", "Set", "Included",
    ]);
    await expect(page.locator("#decoded-settings dt")).toHaveText([
        "Squelch", "Brightness", "Backlight duration", "Keypad sound", "Scan behavior", "Battery saver",
    ]);
    await expect(page.locator("#decoded-settings dd")).toHaveText(["3", "2", "15 seconds", "true", "pause", "false"]);
    await expect(page.locator("#findings")).toContainText("DCS polarity is unknown");
    await disconnect(page).click();
    await expect(image).toContainText("Original");
    await button(page, "Decode working copy").click();
    await expect(image).toContainText("Working copy");
    await button(page, "Clear preview").click();
    await expect(page.locator("#memories")).toBeEmpty();
    await expect(page.locator("#preview")).toBeHidden();
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
    decide(page, true);
    await button(page, "Clear image workspace").click();
    await chooseBackup(page, file);
    await button(page, "Decode original").click();
    await expect(image).toContainText("Imported backup");
    await expect(page.locator("#memories article")).toHaveCount(3);
    await expect(state(page)).toHaveText("Closed");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
});

test("decoded configuration controls and empty slots work by keyboard at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await capture(page);
    await button(page, "Clear image workspace").focus();
    for (const id of ["decode-original", "decode-working", "clear-preview", "show-empty"]) {
        await page.keyboard.press("Tab");
        const control = page.locator("#" + id);
        await expect(control).toBeFocused();
        await expect(control).toHaveCSS("outline-style", "solid");
        if (id === "decode-original") {
            await page.keyboard.press("Enter");
            await expect(page.locator("#preview")).toBeVisible();
        }
    }
    await page.keyboard.press("Space");
    const cards = page.locator("#memories article");
    await expect(cards).toHaveCount(128);
    await expect(cards.nth(126)).toHaveText("Slot 126 · Empty");
    await expect(cards.last()).toContainText("SIM PAIR");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await page.locator("#configuration :is(button, label, article, dt, dd, li)").evaluateAll((nodes) =>
        nodes.every((node) => node.scrollWidth <= node.clientWidth + 1 &&
            node.getBoundingClientRect().left >= 0 && node.getBoundingClientRect().right <= 320))).toBe(true);
    await page.keyboard.press("Space");
    await expect(cards).toHaveCount(3);
});

test("decoded configuration rejects a bad channel even with both checksums valid", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    await button(page, "Decode original").click();
    await expect(page.locator("#preview")).toBeVisible();
    const start = 18 + file.readUInt32BE(10);
    file.writeUInt32LE(0, start + 192 + 24 * 127 + 2);
    let hash = 2166136261;
    for (const byte of file.subarray(start, start + 3324)) hash = Math.imul(hash ^ byte, 16777619);
    file.writeUInt32LE(hash >>> 0, start + 3324);
    createHash("sha256").update(file.subarray(0, -32)).digest().copy(file, file.length - 32);
    decide(page, true);
    await chooseBackup(page, file);
    await expect(page.locator("#image-details")).toContainText("Imported backup");
    await expect(page.locator("#preview")).toBeHidden();
    await button(page, "Decode original").click();
    await expect(page.locator("#decode-message")).toHaveText("Invalid memory at slot 127 (receive_frequency_hz).");
    await expect(page.locator("#memories")).toBeEmpty();
    await expect(state(page)).toHaveText("Open");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
});

test("decoded configuration ignores a delayed digest after identical replacement", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    await page.evaluate(() => {
        const button = document.getElementById("decode-working");
        const start = button.onclick;
        button.onclick = () => { window.oldDecode = start(); };
        const digest = crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest = (...args) => {
            crypto.subtle.digest = digest;
            return new Promise((resolve) => { window.releaseHash = () => resolve(digest(...args)); });
        };
    });
    await button(page, "Decode working copy").click();
    await page.waitForFunction(() => Boolean(window.releaseHash));
    decide(page, true);
    await chooseBackup(page, file);
    await expect(page.locator("#image-details")).toContainText("Imported backup");
    await button(page, "Decode original").click();
    await expect(page.locator("#decoded-image")).toContainText("Original");
    await page.evaluate(() => {
        window.releaseHash();
        return window.oldDecode;
    });
    await expect(page.locator("#decoded-image")).toContainText("Imported backup");
    await expect(page.locator("#decoded-image")).toContainText("Original");
    await button(page, "Reset working copy").click();
    await expect(page.locator("#preview")).toBeHidden();
    await expect(page.locator("#decoded-settings")).toBeEmpty();
});

test("malformed codec tone cannot publish a preview or disturb live identity", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    const identity = await page.locator("#identity").innerText();
    // Bind the real panel to a separate offline workspace with a test-only codec.
    await page.evaluate(async (bytes) => {
        const { createDriverRegistry } = await import("./serial/lab/driver.mjs");
        const { labDriver } = await import("./serial/lab/lab-drivers.mjs");
        const { createImageWorkspace } = await import("./serial/lab/device-image.mjs");
        const { createConfigurationPanel } = await import("./serial/lab/configuration-panel.mjs");
        const registry = createDriverRegistry();
        const forbidden = () => { throw new Error("Unexpected exchange"); };
        let calls = 0;
        registry.register({
            metadata: labDriver.metadata, identify: forbidden, capabilities: forbidden,
            status: forbidden, readConfiguration: forbidden,
            image: { ...labDriver.image, async decode(bytes, metadata) {
                const output = structuredClone(await labDriver.image.decode({ bytes, metadata }));
                if (++calls === 2) output.memories[127].channel.receive_tone.value = null;
                return output;
            } },
        });
        const workspace = createImageWorkspace(registry);
        await workspace.importFile(new File([Uint8Array.from(bytes)], "synthetic.rlimage"));
        window.testWorkspace = workspace;
        createConfigurationPanel(workspace, (list, rows) => {
            list.textContent = rows.map((row) => row.join(" ")).join(" ");
        }).update();
    }, Array.from(file));
    await button(page, "Decode original").click();
    await expect(page.locator("#memories")).toContainText("CTCSS 91.5 Hz");
    await button(page, "Decode working copy").click();
    await expect(page.locator("#decode-message")).toHaveClass(/warning/);
    expect(await page.evaluate(() => window.testWorkspace.preview?.status ?? null)).toBeNull();
    await expect(page.locator("#decode-message")).toContainText("slot 127 (receive_tone)");
    await expect(page.locator("#preview")).toBeHidden();
    await expect(page.locator("#memories")).toBeEmpty();
    await expect(state(page)).toHaveText("Open");
    await expect(page.locator("#identity")).toHaveText(identity);
    expect(await page.evaluate(async () => Array.from(await window.testWorkspace.exportBackup()))).toEqual(Array.from(file));
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories")).toContainText("CTCSS 91.5 Hz");
    expect(await page.evaluate(() => window.testWorkspace.preview.status)).toBe("decoded");
});
