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

async function openEditor(page, slot) {
    await button(page, "Load working copy for editing").click();
    await page.locator("#edit-slot").selectOption(String(slot));
}

async function prepareCandidate(page) {
    await button(page, "Prepare candidate").click();
    await expect(page.locator("#encoding-status")).toContainText("Candidate validated");
    await expect(page.locator("#proposal")).toBeVisible();
}

async function acceptCandidate(page) {
    decide(page, true);
    await button(page, "Apply to working copy").click();
    await expect(page.locator("#encoding-status")).toContainText("Applied to working copy");
    await expect(page.locator("#proposal")).toBeHidden();
}

test("encoding offline prepares, applies and resets without changing the original", async ({ page }) => {
    await expect(page.locator("#load-working")).toBeDisabled();
    await capture(page);
    const file = await downloadOriginal(page);
    await disconnect(page).click();
    await button(page, "Decode working copy").click();
    await expect(page.locator("#preview")).toBeVisible();
    await openEditor(page, 0);
    await expect(page.locator("#edit-settings select")).toHaveCount(6);
    await page.locator("#edit-global-squelch").selectOption({ label: "0" });
    await page.getByLabel("Channel name").fill("<b>A</b>");
    await page.locator("#edit-transmit").selectOption("rx");
    await prepareCandidate(page);
    await expect(page.locator("#requested")).toContainText("Squelch → 0");
    await expect(page.locator("#requested")).toContainText("<b>A</b>");
    await expect(page.locator("#requested b")).toHaveCount(0);
    await expect(page.locator("#requested")).toContainText("Receive only");
    await expect(page.locator("#image-details")).toContainText("Matches original");
    await expect(page.locator("#memories")).toContainText("SIM A");
    await acceptCandidate(page);
    await expect(page.locator("#preview")).toBeHidden();
    await expect(page.locator("#image-details")).toContainText("Modified");
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories article").first()).toContainText("Receive only");
    await expect(page.locator("#memories")).toContainText("<b>A</b>");
    await expect(page.locator("#decoded-settings dd").first()).toHaveText("0");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
    decide(page, true);
    await button(page, "Reset working copy").click();
    await expect(page.locator("#image-details")).toContainText("Matches original");
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories")).toContainText("SIM A");
    await expect(state(page)).toHaveText("Closed");
});

test("encoding cancellation, validation and supersession preserve connection and image", async ({ page }) => {
    await capture(page);
    const file = await downloadOriginal(page);
    await openEditor(page, 4);
    const status = page.locator("#encoding-status");
    const proposal = page.locator("#proposal");
    await page.locator("#edit-transmit").selectOption("tx");
    await expect(page.locator("#edit-tx-tone")).toHaveValue("");
    await expect(page.locator("#edit-high")).toHaveValue("");
    await page.locator("#edit-tx").fill("42");
    await page.locator("#prepare-encoding").click();
    await expect(status).toHaveClass(/warning/);
    await expect(proposal).toBeHidden();
    await page.locator("#edit-high").selectOption("no");
    await page.locator("#edit-tx-tone").selectOption("DCS");
    await page.locator("#edit-tx-value").fill("023");
    await prepareCandidate(page);
    await expect(page.locator("#requested")).toContainText("DCS 023");
    await page.locator("#edit-rx").fill("4294967296");
    await expect(proposal).toBeHidden();
    await page.locator("#prepare-encoding").click();
    await expect(status).toContainText("32-bit");
    await page.locator("#edit-rx").fill("123");
    await prepareCandidate(page);
    await button(page, "Discard candidate").click();
    await expect(proposal).toBeHidden();
    await prepareCandidate(page);
    decide(page, false);
    await button(page, "Apply to working copy").click();
    await expect(status).toContainText("cancelled");
    await expect(proposal).toBeHidden();
    await prepareCandidate(page);
    decide(page, true);
    await chooseBackup(page, file);
    await expect(page.locator("#image-details")).toContainText("Imported backup");
    await expect(proposal).toBeHidden();
    await expect(page.locator("#editor")).toBeEmpty();
    await expect(state(page)).toHaveText("Open");
    await expect(page.locator("#identity")).toHaveText("Device identity verified");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
});

test("encoding empty and cleared slots by keyboard at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 812 });
    await capture(page);
    await page.locator("#decode-working").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("#load-working")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#edit-global-squelch")).toBeFocused();
    await expect(page.locator("#edit-global-squelch")).toHaveCSS("outline-style", "solid");
    await page.getByLabel("Memory slot").selectOption("126");
    await page.getByLabel("Channel name").fill("NEW SLOT");
    await page.locator("#edit-mode").selectOption("NFM");
    await page.locator("#edit-rx").fill("12345678");
    await page.locator("#edit-scan").selectOption("yes");
    await page.locator("#edit-rx-tone").selectOption("CTCSS");
    await page.locator("#edit-rx-value").fill("91.5");
    await page.locator("#edit-transmit").selectOption("rx");
    await page.locator("#prepare-encoding").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#proposal")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.locator("#apply-encoding")).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await page.locator("#encoding :is(input,select,button,li):visible").evaluateAll((items) =>
        items.every((item) => item.getBoundingClientRect().left >= 0 && item.getBoundingClientRect().right <= 320)
    )).toBe(true);
    await acceptCandidate(page);
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories")).toContainText("Slot 126 · NEW SLOT · NFM");
    await openEditor(page, 126);
    await page.locator("#edit-operation").selectOption("clear");
    await prepareCandidate(page);
    await acceptCandidate(page);
    await button(page, "Decode working copy").click();
    await expect(page.locator("#decoded-image")).toContainText("3 populated");
    await expect(page.locator("#memories")).not.toContainText("NEW SLOT");
});

async function offlineEditor(page, slot) {
    await capture(page);
    await disconnect(page).click();
    await expect(state(page)).toHaveText("Closed");
    await openEditor(page, slot);
}

async function checkUnchanged(page, file) {
    await expect(page.locator("#encoding-source")).toContainText("working revision 1 · 0 bytes");
    await expect(page.locator("#proposal")).toBeHidden();
    await expect(page.locator("#apply-encoding")).toBeDisabled();
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories h4")).toHaveText([
        "Slot 0 · SIM A · FM", "Slot 4 · SIM RX · NFM", "Slot 127 · SIM PAIR · FM",
    ]);
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
}

// Observe the actual clicks and wait for the UI handler, including any asynchronous approval.
async function observeApplication(page) {
    await page.evaluate(() => {
        window.pointerTargets = [];
        window.clickedButtons = [];
        document.addEventListener("click", (event) => {
            window.pointerTargets.push(event.target.id);
            const button = event.target.closest("button");
            if (button) window.clickedButtons.push(button.id);
        }, true);
        const apply = document.querySelector("#apply-encoding");
        const start = apply.onclick;
        apply.onclick = (event) => { window.application = start(event); };
    });
    const prompts = [];
    page.on("dialog", async (dialog) => {
        prompts.push(dialog.message());
        await dialog.accept();
    });
    return prompts;
}

async function applicationResult(page, prompts) {
    await page.evaluate(() => window.application);
    const result = await page.evaluate(() => ({
        targets: window.pointerTargets,
        buttons: window.clickedButtons,
        source: document.querySelector("#encoding-source").textContent,
        status: document.querySelector("#encoding-status").textContent,
    }));
    return { ...result, confirmations: prompts.length };
}

test("editor integrity rejects a silently changed memory before confirmation", async ({ page }) => {
    await offlineEditor(page, 0);
    const file = await downloadOriginal(page);
    await page.locator("#edit-name").fill("BETA");
    await prepareCandidate(page);
    const prompts = await observeApplication(page);
    await page.evaluate(() => { document.querySelector("#edit-slot").value = "127"; });
    await expect(page.locator("#edit-slot")).toHaveValue("127");
    await button(page, "Apply to working copy").click();
    const result = await applicationResult(page, prompts);
    expect(result).toMatchObject({ confirmations: 0, status: expect.stringMatching(/selected memory has changed/i) });
    await expect(page.locator("#encoding-status")).toHaveAttribute("role", "status");
    await checkUnchanged(page, file);
    await page.selectOption("#edit-slot", "0");
    await expect(page.locator("#apply-encoding")).toBeDisabled();
    await page.fill("#edit-name", "FRESH");
    await prepareCandidate(page);
    await button(page, "Apply to working copy").click();
    await expect(page.locator("#encoding-source")).toContainText("working revision 2");
    expect(prompts).toHaveLength(1);
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories h4").first()).toHaveText("Slot 0 · FRESH · FM");
    await expect(page.locator("#memories h4").last()).toHaveText("Slot 127 · SIM PAIR · FM");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
});

test("editor integrity keeps a 320px double-click from reopening the editor", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 820 });
    await offlineEditor(page, 127);
    await page.fill("#edit-name", "ABC");
    await page.fill("#edit-rx", "112233");
    await prepareCandidate(page);
    await expect(page.locator("#encoding-source")).toContainText("working revision 1");
    const prompts = await observeApplication(page);
    await button(page, "Apply to working copy").dblclick();
    const result = await applicationResult(page, prompts);
    expect(result).toMatchObject({
        confirmations: 1, source: expect.stringContaining("working revision 2"),
        status: expect.stringContaining("Applied to working copy"),
    });
    expect(result.buttons).toEqual(["apply-encoding"]);
    expect(result.targets).not.toContain("load-working");
    await expect(page.locator("#editor")).toBeEmpty();
    await expect(page.locator("#proposal")).toBeHidden();
    await expect(page.locator("#encoding-status")).toBeInViewport();
    await button(page, "Decode working copy").click();
    await expect(page.locator("#memories article").last()).toContainText("Slot 127 · ABC · FM");
    await expect(page.locator("#memories article").last()).toContainText("0.112233 MHz");
    await openEditor(page, 127);
    await expect(page.locator("#edit-name")).toHaveValue("ABC");
});

// Exercise native change events and silent value assignment against the same reviewed controls.
test("editor integrity binds all active controls to the prepared draft", async ({ page }) => {
    await offlineEditor(page, 127);
    const file = await downloadOriginal(page);
    const prompts = await observeApplication(page);
    const controls = {
        "global-squelch": "5", "global-brightness": "3", "global-backlightSeconds": "1",
        "global-keypadSound": "0", "global-scan": "2", "global-batterySaver": "1",
        name: "OTHER", mode: "NFM", rx: "12345678", tx: "12345679", transmit: "rx",
        "rx-tone": "None", "rx-value": "88.5", "tx-tone": "None", "tx-value": "023",
        high: "no", scan: "no", operation: "clear", slot: "4",
    };
    // Batch the interactions in the page so the matrix does not depend on IPC speed.
    await page.evaluate(async (changes) => {
        const field = (key) => document.getElementById("edit-" + key);
        const prepare = document.getElementById("prepare-encoding");
        const apply = document.getElementById("apply-encoding");
        const proposal = document.getElementById("proposal");
        const set = (key, value, notify) => {
            const control = field(key);
            control.value = value;
            if (notify) {
                control.dispatchEvent(new Event("input", { bubbles: true }));
                control.dispatchEvent(new Event("change", { bubbles: true }));
            }
        };
        for (const notify of [false, true]) {
            for (const [key, value] of [...Object.entries(changes), ["rx", "033000003"]]) {
                set("slot", "127", true);
                set("name", "CHECK", true);
                await prepare.onclick();
                if (apply.disabled || proposal.hidden) throw new Error("No proposal for " + key);
                const previous = field(key).value;
                if (previous === value) throw new Error("Expected a different " + key);
                set(key, value, notify);
                if (!notify) {
                    apply.click();
                    await window.application;
                }
                if (!field(key)) throw new Error("Unexpected application for " + key);
                if (!apply.disabled || !proposal.hidden) throw new Error("Stale proposal for " + key);
                set(key, previous, notify);
                if (!apply.disabled || !proposal.hidden) throw new Error("Revived proposal for " + key);
            }
        }
    }, controls);
    expect(prompts).toHaveLength(0);
    await checkUnchanged(page, file);
});

test("editor integrity distinguishes settings-only, empty, invalid and mismatched slots", async ({ page }) => {
    await offlineEditor(page, 0);
    const file = await downloadOriginal(page);
    const prompts = await observeApplication(page);
    const slot = page.locator("#edit-slot");
    await page.selectOption("#edit-global-squelch", "6");
    for (const [from, to] of [["0", ""], ["", "4"], ["", "999"], ["0", "bogus"]]) {
        await slot.selectOption(from);
        await prepareCandidate(page);
        await slot.evaluate((select, value) => { select.value = value; }, to);
        await button(page, "Apply to working copy").click();
        await expect(page.locator("#encoding-status")).toContainText(/selected memory has changed/i);
        await expect(page.locator("#proposal")).toBeHidden();
        await expect(page.locator("#apply-encoding")).toBeDisabled();
        await button(page, "Prepare candidate").click();
        await expect(page.locator("#encoding-status")).toContainText(/selected memory has changed/i);
        await expect(page.locator("#proposal")).toBeHidden();
    }
    await slot.selectOption("1");
    await page.fill("#edit-name", "NEW");
    await page.selectOption("#edit-mode", "FM");
    await page.fill("#edit-rx", "123");
    await page.selectOption("#edit-scan", "yes");
    await page.selectOption("#edit-rx-tone", "None");
    await page.selectOption("#edit-transmit", "rx");
    await prepareCandidate(page);
    await slot.evaluate((select) => { select.value = "2"; });
    await button(page, "Apply to working copy").click();
    await expect(page.locator("#encoding-status")).toContainText(/selected memory has changed/i);
    expect(prompts).toHaveLength(0);
    await checkUnchanged(page, file);
});

async function pauseEncodingDigest(page, id) {
    await page.evaluate((id) => {
        const button = document.getElementById(id);
        const start = button.onclick;
        button.onclick = (event) => {
            button.onclick = start;
            window.pendingEncoding = start(event);
        };
        const digest = crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest = (...args) => {
            crypto.subtle.digest = digest;
            return new Promise((resolve) => { window.resumeEncoding = () => resolve(digest(...args)); });
        };
    }, id);
    await page.locator("#" + id).click();
    await page.waitForFunction(() => Boolean(window.resumeEncoding));
}

async function resumeEncodingDigest(page) {
    await page.evaluate(async () => {
        window.resumeEncoding();
        delete window.resumeEncoding;
        await window.pendingEncoding;
    });
}

test("editor integrity rechecks selection after preparation and immediately before confirmation", async ({ page }) => {
    await offlineEditor(page, 0);
    const file = await downloadOriginal(page);
    const prompts = await observeApplication(page);
    for (const id of ["prepare-encoding", "apply-encoding"]) {
        await page.selectOption("#edit-slot", "0");
        await page.fill("#edit-name", "BETA");
        if (id === "apply-encoding") await prepareCandidate(page);
        await pauseEncodingDigest(page, id);
        await page.evaluate(() => { document.querySelector("#edit-slot").value = "127"; });
        await resumeEncodingDigest(page);
        await expect(page.locator("#encoding-status")).toContainText(/selected memory has changed/i);
        expect(prompts).toHaveLength(0);
        await checkUnchanged(page, file);
    }
    await page.selectOption("#edit-slot", "0");
    await page.fill("#edit-name", "OLD");
    await pauseEncodingDigest(page, "prepare-encoding");
    await page.fill("#edit-name", "REPLACE");
    await prepareCandidate(page);
    await resumeEncodingDigest(page);
    await expect(page.locator("#requested")).toContainText("REPLACE");
    await expect(page.locator("#requested")).not.toContainText("OLD");
    await expect(page.locator("#apply-encoding")).toBeEnabled();
    await button(page, "Discard candidate").click();
    await checkUnchanged(page, file);
});

test("editor integrity rejects a silent change at the approval boundary", async ({ page }) => {
    await offlineEditor(page, 0);
    const file = await downloadOriginal(page);
    await page.fill("#edit-name", "BETA");
    await prepareCandidate(page);
    // Hold the native dialog open until the test accepts it, then change the selection
    // synchronously before its answer reaches the panel. No implementation hook is needed.
    await page.evaluate(() => {
        const confirm = window.confirm;
        window.confirm = (text) => {
            window.confirm = confirm;
            const answer = confirm(text);
            document.querySelector("#edit-slot").value = "127";
            return answer;
        };
    });
    const dialog = page.waitForEvent("dialog");
    const click = button(page, "Apply to working copy").click();
    const prompt = await dialog;
    expect(prompt.message()).toContain("Slot 0");
    await prompt.accept();
    await click;
    await expect(page.locator("#encoding-status")).toContainText(/selected memory has changed/i);
    await checkUnchanged(page, file);
});

test("editor integrity rejects changed slot actions and recovers with an explicit settings-only review", async ({ page }) => {
    await offlineEditor(page, 0);
    const file = await downloadOriginal(page);
    const prompts = await observeApplication(page);
    const action = page.locator("#edit-operation");
    await action.selectOption("clear");
    await prepareCandidate(page);
    await action.evaluate((select) => { select.value = "update"; });
    await button(page, "Apply to working copy").click();
    await expect(page.locator("#encoding-status")).toContainText("Draft changed");
    await action.selectOption("update");
    await page.fill("#edit-name", "NEW");
    await prepareCandidate(page);
    await action.selectOption("clear");
    await expect(page.locator("#proposal")).toBeHidden();
    await page.selectOption("#edit-slot", "1");
    await page.fill("#edit-name", "CREATE");
    await page.selectOption("#edit-mode", "NFM");
    await page.fill("#edit-rx", "1");
    await page.selectOption("#edit-scan", "no");
    await page.selectOption("#edit-rx-tone", "None");
    await page.selectOption("#edit-transmit", "rx");
    await prepareCandidate(page);
    // Only populate is available here. An invalid selection must not default to update.
    await action.evaluate((select) => { select.value = "update"; });
    await button(page, "Apply to working copy").click();
    await expect(page.locator("#encoding-status")).toContainText("Draft changed");
    await checkUnchanged(page, file);
    expect(prompts).toHaveLength(0);
    await page.selectOption("#edit-slot", "");
    await page.selectOption("#edit-global-squelch", "5");
    await prepareCandidate(page);
    await expect(page.locator("#requested li")).toHaveText(["Squelch → 5"]);
    await button(page, "Apply to working copy").press("Enter");
    await expect(page.locator("#encoding-status")).toContainText("Applied to working copy");
    await expect(page.locator("#load-working")).toBeFocused();
    expect(prompts).toHaveLength(1);
    await button(page, "Decode working copy").click();
    await expect(page.locator("#decoded-settings dd").first()).toHaveText("5");
    expect((await downloadOriginal(page)).equals(file)).toBe(true);
});

// Return the native answer first. The edit runs after approval issuance, while
// the workspace is still awaiting the result of the review.
async function editAfterApproval(page, field, value, notify = false) {
    await page.evaluate(({ field, value, notify }) => {
        const nativeConfirm = window.confirm;
        window.confirm = (message) => {
            window.confirm = nativeConfirm;
            const accepted = nativeConfirm(message);
            queueMicrotask(() => {
                const control = document.getElementById("edit-" + field);
                control.value = value;
                if (notify) control.dispatchEvent(new Event("change", { bubbles: true }));
            });
            return accepted;
        };
    }, { field, value, notify });
    await button(page, "Apply to working copy").click();
    await page.evaluate(() => window.application);
}

for (const notify of [false, true]) {
    test("post-approval selector change " + (notify ? "with event" : "without event"), async ({ page }) => {
        await offlineEditor(page, 0);
        const file = await downloadOriginal(page);
        await page.fill("#edit-name", "BETA");
        await prepareCandidate(page);
        const prompts = await observeApplication(page);
        await editAfterApproval(page, "slot", "127", notify);
        expect(prompts).toHaveLength(1);
        expect(prompts[0]).toContain("Slot 0 · update · Name → BETA");
        await checkUnchanged(page, file);
        await expect(page.locator("#edit-slot")).toHaveValue("127");
        await expect(page.locator("#encoding-status")).toHaveAttribute("role", "status");
        await expect(page.locator("#encoding-status")).toContainText(/prepare a new candidate/i);
        await page.selectOption("#edit-slot", "0");
        await expect(page.locator("#apply-encoding")).toBeDisabled();
        await page.fill("#edit-name", "FRESH");
        await prepareCandidate(page);
        await button(page, "Apply to working copy").click();
        const result = await applicationResult(page, prompts);
        expect(result.confirmations).toBe(2);
        expect(result.source).toContain("working revision 2");
        expect(result.status).toContain("Applied to working copy");
        await button(page, "Decode working copy").click();
        await expect(page.locator("#memories h4").first()).toHaveText("Slot 0 · FRESH · FM");
        await expect(page.locator("#memories h4").last()).toHaveText("Slot 127 · SIM PAIR · FM");
        expect((await downloadOriginal(page)).equals(file)).toBe(true);
    });
}

test("post-approval silent changes invalidate settings and memory transactions", async ({ page }) => {
    await offlineEditor(page, 127);
    const file = await downloadOriginal(page);
    const prompts = await observeApplication(page);
    const edits = [
        ["global-squelch", "6"], ["name", "OTHER"], ["rx", "33000004"], ["tx", "44000005"],
        ["rx-tone", "None"], ["tx-tone", "None"], ["transmit", "rx"], ["scan", "no"],
        ["high", "no"], ["operation", "clear"], ["slot", ""],
    ];
    for (const [key, next] of edits) {
        await page.selectOption("#edit-slot", "127");
        await page.fill("#edit-name", "TEST");
        await prepareCandidate(page);
        const field = page.locator("#edit-" + key);
        const old = await field.inputValue();
        expect(old).not.toBe(next);
        await editAfterApproval(page, key, next);
        await expect(field).toHaveValue(next);
        await expect(page.locator("#proposal")).toBeHidden();
        await expect(page.locator("#apply-encoding")).toBeDisabled();
        await expect(page.locator("#encoding-status")).toContainText(/prepare a new candidate/i);
        await expect(page.locator("#encoding-source")).toContainText("working revision 1 · 0 bytes");
        await field.evaluate((control, previous) => { control.value = previous; }, old);
    }
    await page.selectOption("#edit-slot", "");
    await page.selectOption("#edit-global-squelch", "5");
    await prepareCandidate(page);
    await editAfterApproval(page, "slot", "0");
    expect(prompts).toHaveLength(edits.length + 1);
    await checkUnchanged(page, file);
});
