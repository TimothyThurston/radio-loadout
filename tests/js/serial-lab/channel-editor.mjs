import { frequency, tone } from "./channel-draft.mjs";

function add(parent, tag, text = "", className = "") {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    parent.append(el);
    return el;
}

function button(parent, label, action, style) {
    const el = add(parent, "button", label, style);
    el.type = "button";
    el.onclick = () => {
        if (el.isConnected && !el.disabled) action();
    };
    return el;
}

function input(parent, label, value = "") {
    const el = add(add(parent, "label", label), "input");
    el.value = value;
    el.autocomplete = "off";
    return el;
}

function choice(parent, label, values, selected = values[0]) {
    const el = add(add(parent, "label", label), "select");
    for (const value of values) el.add(new Option(value, value));
    el.value = selected;
    return el;
}

function destination(parent, slots, selected) {
    const empty = slots.flatMap((channel, i) => channel ? [] : [String(i)]);
    const select = choice(parent, "Destination slot", empty, String(selected ?? empty[0]));
    return () => select.value === "" ? -1 : Number(select.value);
}

function toneControls(parent, direction, active) {
    const mode = choice(parent, direction + " tone", ["None", "CTCSS", "DCS"], active?.mode);
    const field = input(parent, direction + " tone value", active?.digits ?? active?.value ?? "");
    function update() {
        field.parentElement.hidden = mode.value === "None";
        field.placeholder = mode.value === "DCS" ? "023" : "100.0 Hz";
    }
    mode.onchange = () => {
        field.value = "";
        update();
    };
    update();
    return () => {
        try {
            return tone(mode.value, field.value);
        } catch (error) {
            field.focus();
            throw new Error(direction + " tone · " + error.message);
        }
    };
}

function readHz(field, direction) {
    try {
        return frequency(field.value);
    } catch (error) {
        field.focus();
        throw new Error(direction + " · " + error.message);
    }
}

function editChannel(panel, draft, index) {
    const existing = draft.slots[index];
    const target = existing ? () => index : destination(panel, draft.slots, index);
    const basics = add(panel, "div", "", "fields");
    const name = input(basics, "Channel name", existing?.name);
    const mode = choice(basics, "Mode", ["FM", "NFM"], existing?.mode);
    add(panel, "small", "Name · 1–8 printable ASCII characters, no outer spaces.");
    const rx = add(panel, "div", "", "fields");
    const receive = input(rx, "RX frequency (Hz)", existing?.receive_frequency_hz);
    receive.inputMode = "numeric";
    const scan = choice(rx, "Scan", ["On", "Off"], existing?.scanIncluded === false ? "Off" : "On");
    const rxTone = toneControls(rx, "RX", existing?.receive_tone);
    const transmit = choice(panel, "Transmit", ["Receive only", "Enable TX"],
        existing?.transmit_frequency_hz ? "Enable TX" : "Receive only");
    const tx = add(panel, "div", "", "fields");
    const send = input(tx, "TX frequency (Hz)", existing?.transmit_frequency_hz ?? "");
    send.inputMode = "numeric";
    const power = choice(tx, "Power", ["Low", "High"], existing?.high ? "High" : "Low");
    const txTone = toneControls(tx, "TX", existing?.transmit_tone);
    const note = add(panel, "p", "Receive only keeps stored TX tone and power inactive. Any TX edits in this dialog will be ignored.");
    transmit.onchange = () => {
        tx.hidden = transmit.value === "Receive only";
        for (const control of tx.querySelectorAll("input, select")) control.disabled = tx.hidden;
        note.hidden = !tx.hidden;
    };
    transmit.onchange();
    add(panel, "small", "Simulator limits · 1–4294967295 Hz. CTCSS 50–300 Hz in tenths. DCS uses three digits from 0 to 7.");
    return () => {
        const fields = {
            name: name.value, mode: mode.value, scanIncluded: scan.value === "On",
            receive_frequency_hz: readHz(receive, "RX"), receive_tone: rxTone(),
            transmit_frequency_hz: null,
        };
        if (!tx.hidden) {
            fields.transmit_frequency_hz = readHz(send, "TX");
            fields.high = power.value === "High";
            fields.transmit_tone = txTone();
        }
        draft.save(target(), fields, !existing);
        return "Saved slot " + target() + " in the draft.";
    };
}

function bulkEdit(panel, draft, indices) {
    add(panel, "p", "Selected slots · " + indices.join(", "));
    const fields = add(panel, "div", "", "fields");
    const mode = choice(fields, "Mode", ["Unchanged", "FM", "NFM"]);
    const scan = choice(fields, "Scan", ["Unchanged", "On", "Off"]);
    const power = choice(fields, "Power", ["Unchanged", "Low", "High"]);
    add(panel, "small", "Power changes require every selected channel to have TX enabled.");
    return () => {
        const patch = {};
        if (mode.value !== "Unchanged") patch.mode = mode.value;
        if (scan.value !== "Unchanged") patch.scanIncluded = scan.value === "On";
        if (power.value !== "Unchanged") patch.high = power.value === "High";
        draft.bulk(indices, patch);
        return "Updated the selected slots in the draft.";
    };
}

function manage(panel, draft, index, save) {
    const source = draft.slots[index];
    add(panel, "p", "Slot " + index + " · " + source.name + " · " + source.receive_frequency_hz + " Hz");
    const action = choice(panel, "Channel action", draft.slots.includes(null) ? ["Copy", "Move", "Clear"] : ["Clear"]);
    const container = add(panel, "div");
    const target = destination(container, draft.slots);
    const note = add(panel, "p");
    action.onchange = () => {
        container.hidden = action.value === "Clear";
        note.textContent = action.value === "Copy" ? "The original slot stays populated." :
            "This will clear slot " + index + " in the draft. You can undo it before applying.";
        save.textContent = action.value + " slot " + index;
    };
    action.onchange();
    return () => {
        draft.manage(index, action.value, target());
        return action.value === "Clear" ? "Cleared slot " + index + "." :
            (action.value === "Copy" ? "Copied" : "Moved") + " slot " + index + " to " + target() + ".";
    };
}

export function mountChannels(parent, draft, onChange) {
    const selected = new Set();
    let page = 0;
    const size = 8;
    const workspace = add(parent, "div", "", "workspace");
    const top = add(workspace, "div", "", "tools");
    const count = add(top, "h3");
    const create = button(top, "+ Add channel", () => edit(draft.slots.indexOf(null)));
    const filters = add(workspace, "div", "", "filters");
    const search = input(filters, "Search channels");
    search.type = "search";
    search.placeholder = "Name, #slot or frequency in Hz";
    const filter = choice(filters, "Show", ["Populated", "All slots", "Empty", "Changed"]);
    const tools = add(workspace, "div", "", "tools");
    const bulk = button(tools, "Bulk edit", () => {
        const indices = [...selected].sort((a, b) => a - b);
        dialog("Edit selected channels", "Apply to draft", panel => bulkEdit(panel, draft, indices));
    });
    const deselect = button(tools, "Deselect all", () => {
        selected.clear();
        updateSelection();
        list.querySelectorAll("input").forEach(box => { box.checked = false; });
        search.focus();
    });
    const undo = button(tools, "Undo channel edit", () => {
        draft.undo();
        refresh("Undid the last channel edit.");
    });
    const list = add(workspace, "div", "", "channels");
    const pager = add(workspace, "div", "", "tools");
    const prev = button(pager, "Previous", () => { page--; render(); });
    const range = add(pager, "span");
    const next = button(pager, "Next", () => { page++; render(); });
    const status = add(workspace, "p", "", "notice");
    status.setAttribute("role", "status");

    function updateSelection() {
        bulk.disabled = !selected.size;
        bulk.textContent = "Bulk edit (" + selected.size + ")";
        deselect.hidden = !selected.size;
    }

    function refresh(message) {
        onChange();
        const previous = document.activeElement?.getAttribute("aria-label");
        selected.clear();
        render(message);
        if (document.activeElement === document.body) {
            const button = [...list.querySelectorAll("button")].find(el => el.getAttribute("aria-label") === previous);
            (button ?? search).focus();
        }
    }

    function dialog(title, label, build) {
        const modal = add(workspace, "dialog");
        modal.setAttribute("aria-labelledby", "channel-title");
        add(modal, "h2", title).id = "channel-title";
        const panel = add(modal, "div");
        const issue = add(modal, "p", "", "issue");
        issue.setAttribute("role", "alert");
        const actions = add(modal, "div", "", "actions");
        const save = button(actions, label, () => {
            if (!modal.open) return;
            try {
                const message = submit();
                modal.close();
                refresh(message);
            } catch (error) {
                issue.textContent = error.message;
                issue.scrollIntoView({ block: "nearest" });
            }
        }, "primary");
        button(actions, "Cancel", () => modal.close());
        const submit = build(panel, save);
        modal.onclose = () => modal.remove();
        modal.showModal();
    }

    function edit(index) {
        const title = draft.slots[index] ? "Edit slot " + index : "Add channel";
        dialog(title, "Save to draft", panel => editChannel(panel, draft, index));
    }

    function render(message = "") {
        const changed = new Set(draft.operations().map(op => op.index));
        const used = draft.slots.filter(Boolean).length;
        count.textContent = "Channels · " + used + " / " + draft.slots.length;
        create.disabled = used === draft.slots.length;
        undo.disabled = !draft.canUndo;
        updateSelection();
        const query = search.value.trim().toLowerCase();
        const exactSlot = /^#[0-9]+$/.test(query) ? Number(query.slice(1)) : null;
        const results = draft.slots.flatMap((channel, i) => {
            if (filter.value === "Changed" && !changed.has(i)) return [];
            if (filter.value === "Populated" && !channel) return [];
            if (filter.value === "Empty" && channel) return [];
            if (exactSlot !== null) return i === exactSlot ? [i] : [];
            const matches = !query || String(i) === query || channel?.name.toLowerCase().includes(query) ||
                [channel?.receive_frequency_hz, channel?.transmit_frequency_hz].some(hz => hz && String(hz).includes(query));
            return matches ? [i] : [];
        });
        page = Math.max(0, Math.min(page, Math.ceil(results.length / size) - 1));
        const start = page * size;
        list.replaceChildren();
        for (const index of results.slice(start, start + size)) {
            const channel = draft.slots[index];
            const row = add(list, "div", "", "channel");
            const slot = "slot " + index;
            if (channel) {
                const box = add(row, "input");
                box.type = "checkbox";
                box.setAttribute("aria-label", "Select " + slot);
                box.checked = selected.has(index);
                box.onchange = () => {
                    if (box.checked) selected.add(index);
                    else selected.delete(index);
                    updateSelection();
                };
            }
            const info = add(row, "div", "", "identity");
            add(info, "span", String(index).padStart(3, "0"), "number");
            add(info, "strong", channel?.name ?? "Empty");
            if (changed.has(index)) add(info, "small", "Changed", "modified");
            if (channel) {
                const tx = channel.transmit_frequency_hz === null ? "RX only" :
                    "TX " + channel.transmit_frequency_hz + " Hz · " + (channel.high ? "High" : "Low");
                add(info, "small", channel.mode + " · RX " + channel.receive_frequency_hz + " Hz · " +
                    tx + (channel.scanIncluded ? " · Scan" : ""), "radio-data");
            }
            button(row, channel ? "Edit" : "Add", () => edit(index))
                .setAttribute("aria-label", (channel ? "Edit " : "Add ") + slot);
            if (channel) {
                button(row, "Manage", () => dialog("Manage channel", "Copy", (panel, save) =>
                    manage(panel, draft, index, save))).setAttribute("aria-label", "Manage " + slot);
            }
        }
        if (!results.length) add(list, "p", "No matching slots. Try another search or filter.");
        pager.hidden = results.length <= size;
        prev.disabled = page === 0;
        next.disabled = start + size >= results.length;
        range.textContent = (start + 1) + "–" + Math.min(start + size, results.length) + " of " + results.length;
        status.textContent = (message ? message + " " : "") + changed.size +
            (changed.size === 1 ? " slot changed" : " slots changed") + " since capture.";
    }

    search.oninput = filter.onchange = () => { page = 0; render(); };
    render();
}
