import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./browser.fixture.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const click = (page, name) => button(page, name).click();
const heading = (page, name) => expect(page.locator("#title")).toHaveText(name);
const picker = page => page.getByLabel("Reopen saved backup");
const write = "Authorize simulated write";
const restore = "Authorize simulated restore";

test.beforeEach(async ({ page, baseURL }) => {
    const unexpected = [];
    page.unexpected = unexpected;
    page.on("pageerror", error => unexpected.push(error.message));
    let loading = true;
    page.on("request", request => {
        const url = new URL(request.url());
        if (!loading || url.origin !== baseURL || request.method() !== "GET" ||
            !/^\/dev\/programming(\/|$)/.test(url.pathname)) unexpected.push(request.url());
    });
    await page.addInitScript(() => {
        window.serialAccess = 0;
        Object.defineProperty(navigator, "serial", { get() { window.serialAccess++; throw Error("Device access"); } });
    });
    await page.goto("/dev/programming");
    loading = false;
    await heading(page, "Connect a virtual radio");
});

test.afterEach(async ({ page }) => {
    expect(page.unexpected).toEqual([]);
    expect(await page.evaluate(() => [window.serialAccess, localStorage.length, sessionStorage.length])).toEqual([0, 0, 0]);
    await fits(page);
});

async function fits(page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

async function accessible(page) {
    await fits(page);
    const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.map(v => [v.id, v.nodes.map(node => node.target)])).toEqual([]);
}

async function download(page, name) {
    const pending = page.waitForEvent("download");
    await click(page, name);
    const result = await pending;
    expect(result.suggestedFilename()).toBe("RL-SIM-01-original.rlimage");
    return readFile(await result.path());
}

async function capture(page) {
    await button(page, "Connect simulator").press("Enter");
    await expect(page.locator("#title")).toBeFocused();
    await expect(picker(page)).toHaveCount(0);
    await click(page, "Read radio");
    await expect(page.locator("#summary")).toContainText("SIM-1.0 · SIM-A");
    await expect(picker(page)).toHaveCount(0);
    return download(page, "Download backup");
}

async function reopen(page, buffer) {
    await picker(page).setInputFiles({ name: "backup.rlimage", mimeType: "application/octet-stream", buffer });
}

async function ready(page) {
    const file = await capture(page);
    await reopen(page, file);
    await page.getByLabel("Squelch").selectOption("7");
    await click(page, "Review edits");
    await click(page, "Apply to working copy");
    return file;
}

async function approve(page, action) {
    const confirmation = page.getByRole("checkbox");
    await expect(confirmation).not.toBeChecked();
    await confirmation.press("Space");
    await button(page, action).press("Enter");
}

test("keyboard approval, offline diff, verified programming and separate reversal", async ({ page }) => {
    await accessible(page);
    const file = await capture(page);
    await reopen(page, file);
    await heading(page, "Edit the configuration");
    await accessible(page);
    await click(page, "Review edits");
    await expect(page.getByRole("alert")).toContainText("Change at least one");
    await button(page, "Edit slot 0").press("Enter");
    await field(page, "Channel name").fill("TOO LONG!");
    await click(page, "Save to draft");
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("ASCII");
    await field(page, "Channel name").fill("<TEST>");
    await click(page, "Save to draft");
    await expect(page.locator("#error")).toBeEmpty();
    await click(page, "Edit slot 4");
    await field(page, "Mode").selectOption("FM");
    await click(page, "Save to draft");
    await click(page, "Edit slot 127");
    await field(page, "Scan").selectOption("Off");
    await click(page, "Save to draft");
    await page.getByLabel("Battery saver").selectOption("true");
    await click(page, "Review edits");
    await expect(page.locator("tbody tr")).toHaveCount(4);
    await expect(button(page, write)).toHaveCount(0);
    await click(page, "Back to editing");
    await expect(page.locator(".channels")).toContainText("<TEST>");
    await page.getByLabel("Squelch").selectOption("9");
    await click(page, "Review edits");
    await click(page, "Apply to working copy");
    await page.getByLabel("Programming scenario").selectOption("fragmented");
    await click(page, "Review programming");
    await expect(page.locator("tbody tr").first().locator("td")).toHaveText(["3", "9"]);
    await expect(page.locator("table")).toContainText("<TEST>");
    await expect(page.locator("section")).toContainText("Fragmented readback");
    await page.locator("summary").click();
    await accessible(page);
    const hashes = await page.locator("code").allTextContents();
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).not.toBe(hashes[1]);
    await click(page, write);
    await expect(page.getByRole("alert")).toContainText("Confirm");
    await approve(page, write);
    await heading(page, "Programming verified");
    await expect(page.locator("section")).toContainText("3328 / 3328 bytes");
    await click(page, "Review restoration");
    await expect(page.locator("code")).toHaveText(hashes.reverse());
    await expect(page.locator("tbody tr").first().locator("td")).toHaveText(["9", "3"]);
    await page.getByRole("checkbox").check();
    await click(page, "Cancel");
    await click(page, "Review restoration");
    await approve(page, restore);
    await heading(page, "Restoration verified");
    await expect(page.locator("section")).toContainText("3328 / 3328 bytes");
    expect(await download(page, "Download original")).toEqual(file);
    await click(page, "New session");
    await heading(page, "Connect a virtual radio");
});

test("reject altered, truncated and foreign backups without replacing the original", async ({ page }) => {
    const foreign = await capture(page);
    await click(page, "Disconnect");
    const current = await capture(page);
    const altered = Buffer.from(current);
    altered[altered.length - 1] ^= 1;
    for (const file of [foreign, current.subarray(1), altered]) {
        await reopen(page, file);
        await expect(page.getByRole("alert")).toContainText("unmodified");
        await expect(button(page, "Review edits")).toHaveCount(0);
    }
    expect(await download(page, "Download again")).toEqual(current);
    await reopen(page, current);
    await heading(page, "Edit the configuration");
});

test("cancel and disconnect retire reviews and stale controls", async ({ page }) => {
    await ready(page);
    await click(page, "Review programming");
    await page.getByRole("checkbox").check();
    const stale = await button(page, write).elementHandle();
    await click(page, "Cancel");
    await click(page, "Review programming");
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    await stale.evaluate(el => el.click());
    await heading(page, "Authorize programming");
    await page.getByRole("checkbox").check();
    await click(page, "Disconnect");
    await heading(page, "Connect a virtual radio");
    await expect(button(page, write)).toHaveCount(0);
    await expect(page.locator("#summary")).toContainText("Not created");
});

for (const [fault, reason, message] of [
    ["before-write", "interrupted", "No bytes were written"],
    ["partial-write", "interrupted", "uncertain"],
    ["reserved-mismatch", "byte-mismatch", "uncertain"],
]) {
    test("stop safely on " + fault, async ({ page }) => {
        const file = await ready(page);
        await page.getByLabel("Programming scenario").selectOption(fault);
        await click(page, "Review programming");
        await page.getByRole("checkbox").check();
        await button(page, write).evaluate(el => { el.click(); el.click(); });
        await heading(page, "Programming stopped");
        await expect(page.locator("section")).toContainText(message);
        await expect(page.locator("section")).toContainText(reason);
        await expect(page.locator("#connection")).toHaveText("Disconnected");
        await expect(button(page, "Review restoration")).toHaveCount(0);
        expect(await download(page, "Download original")).toEqual(file);
        await click(page, "New session");
        await heading(page, "Connect a virtual radio");
    });
}

test("failed restoration readback never reports success or allows retry", async ({ page }) => {
    const file = await ready(page);
    await click(page, "Review programming");
    await approve(page, write);
    await page.getByLabel("Restore scenario").selectOption("reserved-mismatch");
    await click(page, "Review restoration");
    await approve(page, restore);
    await heading(page, "Restore stopped");
    await expect(page.locator("section")).toContainText("byte-mismatch");
    await expect(page.locator("section")).toContainText("uncertain");
    await expect(button(page, restore)).toHaveCount(0);
    expect(await download(page, "Download original")).toEqual(file);
});

function field(page, name) {
    const role = /name|frequency|value/.test(name) ? "textbox" : "combobox";
    return page.getByRole("dialog").getByRole(role, { name, exact: true });
}

test("create a split channel and verify tones, exact Hz and power through restoration", async ({ page }) => {
    const file = await capture(page);
    await reopen(page, file);
    await click(page, "+ Add channel");
    await field(page, "Destination slot").selectOption("126");
    await field(page, "Channel name").fill("TEST 126");
    await field(page, "RX frequency (Hz)").fill("100.1");
    await click(page, "Save to draft");
    const alert = page.getByRole("dialog").getByRole("alert");
    await expect(alert).toContainText("whole frequency");
    await field(page, "RX frequency (Hz)").fill("145123456");
    await field(page, "RX tone").selectOption("DCS");
    await field(page, "RX tone value").fill("028");
    await click(page, "Save to draft");
    await expect(alert).toContainText("three DCS digits");
    await field(page, "RX tone value").fill("023");
    await expect(field(page, "TX frequency (Hz)")).toBeHidden();
    await field(page, "Transmit").selectOption("Enable TX");
    await field(page, "TX frequency (Hz)").fill("144523456");
    await field(page, "Power").selectOption("High");
    await field(page, "TX tone").selectOption("CTCSS");
    await field(page, "TX tone value").fill("88.55");
    await click(page, "Save to draft");
    await expect(alert).toContainText("one decimal");
    await field(page, "TX tone value").fill("88.5");
    await accessible(page);
    await click(page, "Save to draft");
    await expect(page.locator(".workspace .notice")).toContainText("1 slot changed");
    await click(page, "Review edits");
    const after = page.locator("tbody td:last-child");
    const expected = ["Populated", "TEST 126", "FM", "On", "145123456 Hz", "DCS 023",
        "144523456 Hz", "CTCSS 88.5 Hz", "High"];
    await expect(after).toHaveText(expected);
    await fits(page);
    await click(page, "Apply to working copy");
    await click(page, "Review programming");
    await expect(after).toHaveText(expected);
    await approve(page, write);
    await click(page, "Review restoration");
    await expect(page.locator("tbody td:first-of-type")).toHaveText(expected);
    await expect(after.first()).toHaveText("Empty");
    await approve(page, restore);
    await heading(page, "Restoration verified");
    expect(await download(page, "Download original")).toEqual(file);
});

test("search, page, copy, move, clear and undo without losing settings", async ({ page }) => {
    await reopen(page, await capture(page));
    await click(page, "Review edits");
    await expect(page.locator("#error")).toContainText("Change at least one");
    await page.getByLabel("Brightness").selectOption("4");
    await expect(page.locator("#error")).toBeEmpty();
    const filter = page.getByRole("combobox", { name: "Show", exact: true });
    await filter.selectOption("All slots");
    await expect(page.getByText("1–8 of 128")).toBeVisible();
    await click(page, "Next");
    await click(page, "Add slot 15");
    await expect(field(page, "Destination slot")).toHaveValue("15");
    await page.keyboard.press("Escape");
    await click(page, "Previous");
    await page.getByLabel("Search channels").fill("#000");
    await expect(page.locator(".channel")).toHaveCount(1);
    await page.getByLabel("Search channels").fill("");
    await click(page, "Manage slot 0");
    const target = field(page, "Destination slot");
    await expect(target.locator("option")).toHaveCount(125);
    await expect(target.locator("option[value='127']")).toHaveCount(0);
    await target.selectOption("15");
    await click(page, "Copy slot 0");
    await filter.selectOption("Changed");
    await click(page, "Manage slot 15");
    await field(page, "Channel action").selectOption("Move");
    await target.selectOption("126");
    await click(page, "Move slot 15");
    await expect(button(page, "Manage slot 15")).toHaveCount(0);
    await filter.selectOption("Populated");
    await page.getByLabel("Search channels").fill("sim pair");
    await click(page, "Manage slot 127");
    await field(page, "Channel action").selectOption("Clear");
    await click(page, "Clear slot 127");
    await expect(page.locator(".channels")).toContainText("No matching");
    await click(page, "Undo channel edit");
    await expect(button(page, "Manage slot 127")).toBeVisible();
    await page.getByLabel("Search channels").fill("11000001");
    await expect(page.locator(".channel")).toHaveCount(2);
    await click(page, "Review edits");
    await expect(page.locator("table")).toContainText("Brightness");
    await expect(page.locator("table")).toContainText("Slot 126 name");
    await expect(page.locator("table")).not.toContainText("Slot 15");
    await click(page, "Back to editing");
    await expect(page.getByLabel("Brightness")).toHaveValue("4");
    await click(page, "Undo channel edit");
    await expect(button(page, "Edit slot 15")).toBeVisible();
    await click(page, "Undo channel edit");
    await expect(page.locator(".workspace .notice")).toContainText("0 slots changed");
});

test("bulk edits are atomic across filtered selections and receive-only transitions", async ({ page }) => {
    await reopen(page, await capture(page));
    await page.getByLabel("Select slot 0").check();
    await page.getByLabel("Search channels").fill("SIM RX");
    await page.getByLabel("Select slot 4").check();
    await click(page, "Bulk edit (2)");
    await expect(page.getByRole("dialog")).toContainText("Selected slots · 0, 4");
    await field(page, "Mode").selectOption("NFM");
    await field(page, "Power").selectOption("High");
    await click(page, "Apply to draft");
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("receive-only");
    await click(page, "Cancel");
    await expect(page.locator(".workspace .notice")).toContainText("0 slots changed");
    await click(page, "Bulk edit (2)");
    await field(page, "Mode").selectOption("NFM");
    await field(page, "Scan").selectOption("On");
    await click(page, "Apply to draft");
    await page.getByLabel("Search channels").fill("");
    await click(page, "Edit slot 127");
    await field(page, "Transmit").selectOption("Receive only");
    await expect(field(page, "Power")).toBeHidden();
    await click(page, "Save to draft");
    await click(page, "Review edits");
    await expect(page.locator("tbody td:last-child")).toHaveText([
        "NFM", "On", "Receive only", "Inactive · DCS 245", "Inactive · High",
    ]);
    await click(page, "Apply to working copy");
    await click(page, "Review programming");
    await approve(page, write);
    await heading(page, "Programming verified");
});
