import { sameBytes } from "./configuration-decoder.mjs";
import { labDriver } from "./lab-drivers.mjs";
import { openProgrammingSimulation } from "./simulated-programming.mjs";

const get = id => document.getElementById(id);
const content = get("content");
const actions = get("actions");
const error = get("error");
const scenarios = new Map([
    ["normal", "Normal operation"], ["fragmented", "Fragmented readback"],
    ["before-write", "Interrupt before writing"], ["partial-write", "Interrupt during write"],
    ["lost-ack", "Lose acknowledgement"], ["reserved-mismatch", "Readback mismatch"],
]);
let lab, original, decoded, backup, checked, written;
let busy = false;
let retired = false;

function add(parent, tag, text = "") {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
}

function facts(list, rows) {
    for (const [label, value] of rows) {
        add(list, "dt", label);
        add(list, "dd", value);
    }
}

// Only controls on the current screen can initiate a transaction.
function bind(el, event, action) {
    el.addEventListener(event, async () => {
        if (!el.isConnected || retired || busy) return;
        busy = true;
        error.textContent = "";
        const controls = document.querySelectorAll("button, input, select");
        controls.forEach(control => { control.disabled = true; });
        try {
            await action();
        } catch (cause) {
            await stop("Session stopped", "Verification is incomplete. Start a fresh simulation.",
                [["Phase", cause.phase ?? "Workflow"], ["Reason", cause.code ?? "Unable to continue"]]);
        } finally {
            controls.forEach(control => { control.disabled = false; });
            busy = false;
        }
    });
}

function button(name, action, parent = actions) {
    const el = add(parent, "button", name);
    el.type = "button";
    if (parent === actions && el === parent.firstChild) el.className = "primary";
    bind(el, "click", action);
}

function screen(step, title, description) {
    const connected = Boolean(lab);
    document.body.classList.toggle("live", connected);
    get("connection").textContent = connected ? "Connected" : "Disconnected";
    document.querySelectorAll("li").forEach((item, index) => {
        item.classList.toggle("done", index < step - 1);
        if (index === step - 1) item.setAttribute("aria-current", "step");
        else item.removeAttribute("aria-current");
    });
    get("step").textContent = step === 7 ? "Complete" : step ? "Step 0" + step + " / 06" : "Stopped";
    get("title").textContent = title;
    get("title").focus();
    content.replaceChildren();
    add(content, "p", description);
    actions.replaceChildren();
    get("summary").replaceChildren();
    const meta = original?.metadata;
    facts(get("summary"), [
        ["Firmware", meta ? meta.firmware + " · " + meta.revision : "Awaiting read"],
        ["Image", meta ? meta.length + " bytes" : "Not read"],
        ["Backup", checked ? "Verified" : backup ? "Captured" : "Not created"],
    ]);
    get("session").replaceChildren();
    if (connected) button("Disconnect", reset, get("session"));
}

async function reset() {
    await lab?.disconnect();
    lab = original = decoded = backup = checked = written = null;
    start();
}

function start() {
    screen(1, "Connect a virtual radio", "Practice programming RL-SIM-01 in your browser. No cable or physical radio is needed.");
    const guide = add(content, "div");
    guide.className = "guide";
    for (const [path, heading, description] of [
        ["M12 3l8 3v6q0 5-8 9-8-4-8-9V6z M8 12l3 3 5-6", "Protect the original", "Read the image and verify your backup file."],
        ["M4 7h7m4 0h5M4 17h2m4 0h10M11 4v6h4V4zM6 14v6h4v-6z", "Review your changes", "Edit a working copy and check each difference."],
        ["M4 10a8 8 0 1 1 1 7M4 4v6h6M9 13l2 2 5-5", "Program and restore", "Verify both operations with a full readback."],
    ]) {
        const row = add(guide, "div");
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        const line = document.createElementNS(icon.namespaceURI, "path");
        line.setAttribute("d", path);
        line.setAttribute("fill", "none");
        line.setAttribute("stroke", "currentColor");
        line.setAttribute("stroke-width", "1.8");
        icon.append(line);
        row.append(icon);
        const note = add(row, "div");
        add(note, "strong", heading);
        add(note, "p", description);
    }
    button("Connect simulator", async () => {
        lab = await openProgrammingSimulation();
        if (retired) return lab.disconnect();
        screen(2, "Read the configuration", "Capture the original device image before making changes. Disconnecting clears the session.");
        button("Read radio", async () => {
            await lab.capture();
            original = await lab.original();
            decoded = await labDriver.image.decode(original);
            backup = await lab.exportBackup();
            backupScreen();
        });
    });
}

function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([backup], { type: "application/octet-stream" }));
    link.download = "RL-SIM-01-original.rlimage";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function backupScreen(reopen = false) {
    screen(3, "Back up the original", "Download the original image, then select the saved file to verify it locally. The file stays on this device.");
    facts(add(content, "dl"), [
        ["Populated slots", decoded.counts.populated + " of " + decoded.counts.capacity],
        ["Captured (UTC)", original.metadata.capturedAt], ["Backup file", backup.length + " bytes"],
    ]);
    if (reopen) {
        const file = add(add(content, "label", "Reopen saved backup"), "input");
        file.type = "file";
        bind(file, "change", async () => {
            const selected = file.files[0];
            if (!selected) return;
            let bytes;
            try {
                if (selected.size === backup.length) bytes = new Uint8Array(await selected.arrayBuffer());
            } catch {
                // A missing or unreadable file cannot establish backup eligibility.
            }
            if (!bytes || !sameBytes(bytes, backup)) {
                file.value = "";
                error.textContent = "Choose the unmodified backup from this session. Download it again if needed.";
                return;
            }
            checked = bytes;
            edit(decoded);
        });
    }
    button(reopen ? "Download again" : "Download backup", () => {
        download();
        if (!reopen) backupScreen(true);
    });
}

function format(value, unit) {
    if (typeof value === "boolean") return value ? "On" : "Off";
    return String(value) + (unit ? " " + unit : "");
}

function choice(parent, label, options, current, describe = format) {
    const select = add(add(parent, "label", label), "select");
    for (const value of options) {
        const option = add(select, "option", describe(value));
        option.value = String(value);
        option.selected = value === current;
    }
    return () => options[select.selectedIndex];
}

function edit(values) {
    screen(4, "Edit the configuration", "Backup verified. Edit the six radio settings or change a populated slot. Frequencies stay fixed.");
    const settings = add(content, "div");
    settings.className = "fields";
    const fields = values.settings.map(setting => choice(settings, setting.label, setting.supported,
        setting.value, value => format(value, setting.unit)));
    add(content, "h3", "Channel memories");
    add(content, "small", "Use 1–8 printable ASCII characters per name, without leading or trailing spaces.");
    const slots = values.memories.filter(memory => !memory.empty).map(memory => {
        const row = add(content, "div");
        row.className = "memory";
        const slot = "Slot " + memory.index;
        const name = add(add(row, "label", slot + " name"), "input");
        name.addEventListener("input", () => {
            name.removeAttribute("aria-invalid");
            name.removeAttribute("aria-describedby");
        });
        name.value = memory.channel.name;
        const mode = choice(row, "Mode", ["FM", "NFM"], memory.channel.mode);
        const scan = choice(row, "Scan", [true, false], memory.scanIncluded);
        const selects = row.querySelectorAll("select");
        selects[0].setAttribute("aria-label", slot + " mode");
        selects[1].setAttribute("aria-label", slot + " scan");
        return { index: memory.index, name, mode, scan };
    });
    button("Review edits", async () => {
        const operations = [];
        decoded.settings.forEach(({ id, value }, i) => {
            if (fields[i]() !== value) operations.push({ op: "setting", id, value: fields[i]() });
        });
        for (const { index, name, mode, scan } of slots) {
            if (!/^[ -~]{1,8}$/.test(name.value) || name.value !== name.value.trim()) {
                error.textContent = "Check the name in slot " + index + ". Use 1–8 printable ASCII characters without outer spaces.";
                name.setAttribute("aria-invalid", "true");
                name.setAttribute("aria-describedby", "error");
                return;
            }
            const prior = decoded.memories[index];
            const fields = {};
            if (name.value !== prior.channel.name) fields.name = name.value;
            if (mode() !== prior.channel.mode) fields.mode = mode();
            if (scan() !== prior.scanIncluded) fields.scanIncluded = scan();
            if (Object.keys(fields).length) operations.push({ op: "update", index, fields });
        }
        if (!operations.length) {
            error.textContent = "Change at least one value before review.";
            return;
        }
        const draft = await lab.prepareEncoding({ version: 1, operations });
        screen(4, "Review offline edits", "Applying these changes updates only the working copy. Programming requires separate approval.");
        differences(decoded, draft.decoded);
        button("Apply to working copy", async () => {
            await lab.applyEncoding(draft, decision => decision.approve());
            const candidate = await labDriver.image.decode(lab.working());
            prepare(candidate, false);
        });
        button("Back to editing", () => {
            lab.discardEncoding();
            edit(draft.decoded);
        });
    });
}

function differences(before, after) {
    const table = add(content, "table");
    const header = add(add(table, "thead"), "tr");
    for (const label of ["Field", "Before", "After"]) add(header, "th", label);
    const body = add(table, "tbody");
    function difference(name, a, b, unit) {
        if (a === b) return;
        const row = add(body, "tr");
        add(row, "th", name);
        add(row, "td", format(a, unit));
        add(row, "td", format(b, unit));
    }
    before.settings.forEach(({ label, value, unit }, i) =>
        difference(label, value, after.settings[i].value, unit));
    for (const prev of before.memories) {
        if (prev.empty) continue;
        const next = after.memories[prev.index];
        const slot = "Slot " + prev.index;
        difference(slot + " name", prev.channel.name, next.channel.name);
        difference(slot + " mode", prev.channel.mode, next.channel.mode);
        difference(slot + " scan", prev.scanIncluded, next.scanIncluded);
    }
}

function receiptRows(result) {
    return [["Phase", result.phase], ["Result", result.code], ["Changed bytes planned", result.planned],
        ["Attempted", result.attempted], ["Acknowledged", result.acknowledged],
        ["Readback compared", result.compared + " / " + original.metadata.length + " bytes"]];
}

function prepare(candidate, restoring) {
    if (restoring) {
        screen(6, "Programming verified", "Every byte matched the working copy. You can now restore the original backup or disconnect.");
        facts(add(content, "dl"), receiptRows(written));
    } else {
        screen(5, "Working copy ready", "Choose a simulation scenario for the programming review. The virtual radio is still unchanged.");
        differences(decoded, candidate);
    }
    const scenario = choice(content, restoring ? "Restore scenario" : "Programming scenario",
        [...scenarios.keys()], "normal", key => scenarios.get(key));
    button(restoring ? "Review restoration" : "Review programming", async () => {
        const review = restoring ? await lab.reviewRestore(checked, scenario()) : await lab.review(checked, scenario());
        screen(restoring ? 6 : 5, restoring ? "Authorize restoration" : "Authorize programming",
            restoring ? "Replace the programmed values with the verified original backup." :
                "Write these changes to the virtual radio. A fresh read will check every byte.");
        differences(restoring ? candidate : decoded, restoring ? decoded : candidate);
        const { target } = review;
        facts(add(content, "dl"), [
            ["Target", [target.model, target.firmware, target.revision].join(" · ")],
            ["Scenario", scenarios.get(review.scenario)], ["Changed bytes", review.changed],
        ]);
        const detail = add(content, "details");
        add(detail, "summary", "Image fingerprints · SHA-256");
        add(detail, "p", "Before");
        add(detail, "code", restoring ? review.currentDigest : review.originalDigest);
        add(detail, "p", "After");
        add(detail, "code", review.candidateDigest);
        const consent = add(content, "label");
        consent.className = "consent";
        const check = add(consent, "input");
        check.type = "checkbox";
        check.autocomplete = "off";
        consent.append(restoring ? "I reviewed the restoration to the original image." :
            "I reviewed the changes to RL-SIM-01.");
        button(restoring ? "Authorize simulated restore" : "Authorize simulated write", async () => {
            if (!check.checked) {
                error.textContent = "Confirm that you reviewed the changes before authorizing.";
                return;
            }
            const grant = await lab.authorize(review, decision => restoring ?
                decision.authorizeSimulatedRestore() : decision.authorizeSimulatedWrite());
            if (retired) return;
            const result = restoring ? await lab.restore(grant) : await lab.execute(grant);
            if (!result.verified || result.compared !== target.length || result.candidateDigest !== review.candidateDigest) {
                const unchanged = result.status === "unchanged";
                return stop((restoring ? "Restore" : "Programming") + " stopped",
                    (unchanged ? "No bytes were written." : "The simulated radio state is uncertain.") +
                    " The session ended without automatic retry or recovery.", receiptRows(result));
            }
            if (restoring) {
                screen(7, "Restoration verified", "Every byte matched the original image. The simulation is complete.");
                facts(add(content, "dl"), receiptRows(result));
                button("New session", reset);
                button("Download original", download);
            } else {
                written = result;
                prepare(candidate, true);
            }
        });
        button("Cancel", async () => {
            await lab.cancel();
            prepare(candidate, restoring);
        });
    });
}

async function stop(title, message, rows) {
    const session = lab;
    lab = null;
    screen(0, title, message);
    facts(add(content, "dl"), rows);
    try {
        await session?.disconnect();
    } finally {
        button("New session", reset);
        if (backup) button("Download original", download);
    }
}

window.addEventListener("pagehide", () => {
    retired = true;
    void lab?.disconnect();
});
window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
});
start();
