import { changeSetVersion } from "./configuration-encoder.mjs";

const el = (id) => document.getElementById(id);
const input = (key) => el("edit-" + key);
const choices = [["", "Choose…"], ["yes", "Yes"], ["no", "No"]];
const toneModes = [["", "Choose…"], ["None", "None"], ["CTCSS", "CTCSS"], ["DCS", "DCS"]];
const selectionChanged = "The selected memory has changed. Review your changes and prepare a new candidate.";
const draftChanged = "Draft changed. Review your changes and prepare a new candidate.";

// Only the explicit first option means settings-only. An unmatched value also
// produces an empty string, but has selectedIndex -1.
function selectedMemory(data) {
    const { value, selectedIndex } = input("slot");
    if (selectedIndex === 0 && value === "") return null;
    const item = data.memories[selectedIndex - 1];
    if (!item || value !== String(item.index)) throw new Error(selectionChanged);
    return item;
}

function options(select, pairs, value = pairs[0][0]) {
    select.replaceChildren(...pairs.map(([key, label]) => new Option(label, key)));
    select.value = value;
}

function loadTone(side, tone) {
    options(input(side + "-tone"), toneModes, tone?.mode ?? "");
    const field = input(side + "-value");
    field.value = tone?.digits ?? tone?.value ?? "";
    field.disabled = !["DCS", "CTCSS"].includes(tone?.mode);
}

function loadTransmit(memory, channel) {
    const enabled = input("transmit").value === "tx";
    el("tx-fields").hidden = !enabled;
    el("tx-note").textContent = enabled ? "Specify TX frequency, tone and power explicitly." :
        memory.empty ? "A new receive-only slot starts with no inactive TX tone and a clear power flag." :
            "Receive only keeps stored TX tone and power inactive.";
    input("tx").value = channel?.transmit_frequency_hz ?? "";
    options(input("high"), choices, channel?.power ? (channel.power.high ? "yes" : "no") : "");
    loadTone("tx", channel?.transmit_tone);
}

function loadMemory(memory) {
    el("operation-label").hidden = !memory;
    el("channel-fields").hidden = !memory || input("operation").value === "clear";
    if (!memory) return;
    const { channel } = memory;
    input("name").value = channel?.name ?? "";
    options(input("mode"), [["", "Choose…"], ["FM", "FM"], ["NFM", "NFM"]], channel?.mode ?? "");
    input("rx").value = channel?.receive_frequency_hz ?? "";
    options(input("scan"), choices, channel ? (memory.scanIncluded ? "yes" : "no") : "");
    loadTone("rx", channel?.receive_tone);
    options(input("transmit"), [["", "Choose…"], ["rx", "Receive only"], ["tx", "Transmit frequency"]],
        channel ? (channel.receive_only ? "rx" : "tx") : "");
    loadTransmit(memory, channel);
}

function choice(key) {
    const value = input(key).value;
    if (value !== "yes" && value !== "no") throw new Error("Choose a value for every active field.");
    return value === "yes";
}

function hz(side) {
    const value = input(side).value;
    if (!/^[0-9]+$/.test(value)) throw new Error("Enter whole frequencies in Hz.");
    const frequency = Number(value);
    if (!Number.isSafeInteger(frequency)) throw new Error("Enter a 32-bit frequency in Hz.");
    return frequency;
}

function tone(side) {
    const mode = input(side + "-tone").value;
    const digits = input(side + "-value").value;
    if (mode === "None") return { mode, value: null };
    if (mode === "DCS" && /^[0-7]{3}$/.test(digits)) return { mode, value: Number(digits), digits, polarity: null };
    if (mode === "CTCSS" && /^[0-9]+(?:\.[0-9])?$/.test(digits)) return { mode, value: Number(digits) };
    throw new Error("Choose a tone and enter valid CTCSS Hz or three DCS digits.");
}

// Compare editor data without stringifying numbers, null or Boolean choices.
function same(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object" ||
        Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
        keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function fieldsFor(memory) {
    const tx = input("transmit").value;
    if (tx !== "tx" && tx !== "rx") throw new Error("Choose receive only or a transmit frequency.");
    const fields = {
        name: input("name").value, mode: input("mode").value, receive_frequency_hz: hz("rx"),
        scanIncluded: choice("scan"), receive_tone: tone("rx"),
        transmit_frequency_hz: tx === "rx" ? null : hz("tx"),
    };
    if (tx === "tx") Object.assign(fields, { high: choice("high"), transmit_tone: tone("tx") });
    if (!memory.empty) {
        const previous = { ...memory.channel, scanIncluded: memory.scanIncluded, high: memory.channel.power?.high };
        for (const key of Object.keys(fields)) {
            if (same(fields[key], previous[key])) delete fields[key];
        }
    }
    return fields;
}

function collect(data, loaded, operation) {
    const memory = selectedMemory(data);
    if (memory !== loaded) throw new Error(selectionChanged);
    const operations = [];
    for (const { id, value, supported } of data.settings) {
        const select = input("global-" + id);
        const i = select.selectedIndex;
        if (i < 0 || i >= supported.length || select.value !== String(i)) throw new Error("Select a valid setting.");
        const next = supported[i];
        if (next !== value) operations.push({ op: "setting", id, value: next });
    }
    if (memory) {
        const op = input("operation").value;
        if (op !== operation || !(memory.empty ? op === "populate" : op === "update" || op === "clear")) {
            throw new Error(draftChanged);
        }
        const index = memory.index;
        if (op === "clear") operations.push({ op, index });
        else {
            const fields = fieldsFor(memory);
            if (Object.keys(fields).length) operations.push({ op, index, fields });
        }
    }
    if (!operations.length) throw new Error("Change a field before preparing a candidate.");
    return {
        changes: { version: changeSetVersion, operations },
        // Bind the displayed inputs too, including a selected but unedited
        // memory and text changes that represent the same numeric value.
        values: Array.from(el("encoding-fields").querySelectorAll("select, input"), (control) => control.value),
    };
}

function describe(value) {
    if (value === null) return "Receive only";
    if (typeof value !== "object") return String(value);
    if (value.mode === "CTCSS") return "CTCSS " + value.value + " Hz";
    return value.mode === "DCS" ? "DCS " + value.digits : "None";
}

function summarize(candidate, data) {
    const labels = {
        name: "Name", mode: "Mode", receive_frequency_hz: "RX Hz", transmit_frequency_hz: "TX Hz",
        receive_tone: "RX tone", transmit_tone: "TX tone", high: "High power", scanIncluded: "Include in scan",
    };
    return candidate.changes.operations.map(({ op, id, value, fields, index }) => {
        if (op === "setting") {
            const setting = data.settings.find((item) => item.id === id);
            return setting.label + " → " + value + (setting.unit ? " " + setting.unit : "");
        }
        const title = "Slot " + index + " · " + op;
        if (!fields) return title;
        return title + " · " + Object.entries(fields).map(([key, field]) =>
            labels[key] + " → " + describe(field)).join(", ");
    });
}

export function createEncodingPanel(workspace, registry, renderImages) {
    const editor = el("editor");
    const message = el("encoding-status");
    const load = el("load-working");
    const apply = el("apply-encoding");
    let source;
    let request;
    let data;
    let memory;
    let operation;

    function status(text, warning = false) {
        message.textContent = text;
        message.classList.toggle("warning", warning);
        message.classList.remove("applied");
        message.style.minBlockSize = "";
    }

    function discard(text = "") {
        request = null;
        workspace.discardEncoding();
        el("proposal").hidden = true;
        el("requested").replaceChildren();
        apply.disabled = true;
        status(text);
    }

    function rejectDraft(error) {
        discard();
        status(error.message, true);
    }

    // The workspace owns the bytes and approval. The panel owns the current
    // editor session and must also re-read it across every asynchronous gap.
    function checkDraft(owner) {
        if (owner !== request || owner.source !== workspace.encodingSource ||
            owner.fields !== el("encoding-fields") || owner.candidate !== workspace.candidate) {
            throw new Error(draftChanged);
        }
        const current = collect(data, memory, operation);
        if (!same(current, owner.draft) || !same(current.changes, owner.candidate.changes)) {
            throw new Error(draftChanged);
        }
    }

    function update() {
        if (source !== workspace.encodingSource) {
            source = workspace.encodingSource;
            data = memory = operation = null;
            editor.replaceChildren();
            discard();
            load.hidden = false;
            el("encoding-source").textContent = !source ? "Capture or import an image to enable editing." :
                source.metadata.model + " · working revision " + source.revision + " · " + source.changed +
                " bytes different from original · encoder " + (workspace.canEncode ? "available" : "unavailable");
        }
        load.disabled = !workspace.canEncode || Boolean(workspace.pending);
        if (data) el("encoding-fields").disabled = Boolean(workspace.pending);
        apply.disabled = !workspace.candidate || request?.candidate !== workspace.candidate || Boolean(workspace.pending);
    }

    function selectSlot() {
        memory = selectedMemory(data);
        if (memory) options(input("operation"), memory.empty ? [["populate", "Populate empty slot"]] :
            [["update", "Update memory"], ["clear", "Clear memory"]]);
        operation = memory ? input("operation").value : null;
        loadMemory(memory);
    }

    load.onclick = async () => {
        const owner = request = Symbol();
        status("Checking the working copy…");
        try {
            const decoded = await registry.get(source.metadata.driver).image.decode(workspace.working());
            if (request !== owner || source !== workspace.encodingSource) return;
            data = decoded;
            editor.replaceChildren(el("editor-template").content.cloneNode(true));
            for (const item of data.settings) {
                const label = document.createElement("label");
                const select = document.createElement("select");
                select.id = "edit-global-" + item.id;
                options(select, item.supported.map((value, i) => [String(i), String(value)]), String(item.rawIndex));
                label.append(item.label + (item.unit ? " (" + item.unit + ")" : ""), select);
                el("edit-settings").append(label);
            }
            options(input("slot"), [["", "Settings only"], ...data.memories.map((item) =>
                [String(item.index), item.index + " · " + (item.empty ? "Empty" : item.channel.name)])]);
            selectSlot();
            load.hidden = true;
            el("prepare-encoding").onclick = prepare;
            update();
            status("Editing a draft. Prepare and review it before applying.");
            el("edit-settings").querySelector("select").focus();
        } catch (error) {
            if (request === owner) status("Unable to load the working copy. " + error.message, true);
        }
    };

    editor.oninput = () => discard(draftChanged);
    editor.onchange = (event) => {
        discard(draftChanged);
        const target = event.target;
        if (target === input("slot")) {
            try {
                selectSlot();
            } catch (error) {
                rejectDraft(error);
            }
        }
        if (target === input("operation")) {
            operation = target.value;
            loadMemory(memory);
        }
        if (target === input("transmit")) loadTransmit(memory);
        for (const side of ["rx", "tx"]) {
            if (target === input(side + "-tone")) loadTone(side, { mode: target.value });
        }
    };

    async function prepare() {
        discard("Validating candidate…");
        const owner = request = { source, fields: el("encoding-fields") };
        try {
            owner.draft = collect(data, memory, operation);
            const candidate = await workspace.prepareEncoding(source, owner.draft.changes, {
                validate() {
                    checkDraft(owner);
                    return true;
                },
            });
            if (request !== owner || !candidate || candidate !== workspace.candidate) return;
            owner.candidate = candidate;
            checkDraft(owner);
            for (const line of summarize(candidate, data)) {
                const item = document.createElement("li");
                item.textContent = line;
                el("requested").append(item);
            }
            status("Candidate validated · " + candidate.changed + " changed bytes from working revision " +
                source.revision + ". Review before applying.");
            el("proposal").hidden = false;
            update();
        } catch (error) {
            if (request === owner) rejectDraft(error);
        }
    }

    el("discard-encoding").onclick = () => {
        discard("Candidate discarded. Working copy unchanged.");
        el("prepare-encoding").focus();
    };

    apply.onclick = async () => {
        const owner = request;
        const candidate = owner?.candidate;
        if (!candidate || apply.disabled) return;
        // Keep the former action area occupied by non-interactive feedback
        // when the editor collapses, even when the two buttons wrap.
        const actionHeight = apply.closest(".image-actions").getBoundingClientRect().height;
        function confirm(review) {
            checkDraft(owner);
            if (review.candidate !== candidate) throw new Error(draftChanged);
            const accepted = window.confirm("Apply these changes to working revision " + review.revision +
                " only?\n\n" + summarize(candidate, data).join("\n"));
            checkDraft(owner);
            if (accepted === true) return review.approve();
        }
        try {
            checkDraft(owner);
            const pending = workspace.applyEncoding(candidate, { confirm });
            renderImages();
            const applied = await pending;
            if (request !== owner || applied === undefined) return;
            if (!applied) return discard("Application cancelled. Prepare again to review.");
            renderImages("Updated the working copy only. Original preserved.");
            status("Applied to working copy. " + candidate.changed + " bytes changed in revision " +
                workspace.revision + ". Decode the working copy to inspect it.");
            message.classList.add("applied");
            message.style.minBlockSize = actionHeight + "px";
            load.focus();
        } catch (error) {
            if (request === owner) rejectDraft(error);
        } finally {
            renderImages();
        }
    };
    return { update };
}
