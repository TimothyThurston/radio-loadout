const element = (id) => document.getElementById(id);

function mhz(hz) {
    return Math.floor(hz / 1_000_000) + "." + String(hz % 1_000_000).padStart(6, "0") + " MHz";
}

function tone(value) {
    if (!value) return "Unavailable";
    if (value.mode === "CTCSS") return "CTCSS " + value.value.toFixed(1) + " Hz";
    if (value.mode === "DCS") return "DCS " + value.digits;
    return value.mode;
}

function describe(memory) {
    const channel = memory.channel;
    const high = (channel.power ?? memory.inactiveTransmit?.power)?.high;
    const flag = typeof high === "boolean" ? (high ? "Set" : "Clear") : "Unavailable";
    const inactive = channel.receive_only ? "Inactive · " : "";
    return [
        ["Receive", mhz(channel.receive_frequency_hz)],
        ["Transmit", channel.receive_only ? "Receive only" : mhz(channel.transmit_frequency_hz)],
        ["RX tone", tone(channel.receive_tone)],
        ["TX tone", inactive + tone(channel.transmit_tone ?? memory.inactiveTransmit?.tone)],
        ["High-power flag", inactive + flag],
        ["Scan", ({ "": "Included", S: "Skipped", P: "Priority" })[channel.scan_behavior] ?? "Unavailable"],
    ];
}

export function createConfigurationPanel(workspace, fillList) {
    const message = element("decode-message");
    const showEmpty = element("show-empty");
    const clear = element("clear-preview");
    let revision;
    let request;

    function drawMemories() {
        const list = element("memories");
        list.replaceChildren();
        const memories = workspace.preview?.memories;
        if (!memories) return;
        for (const memory of memories) {
            if (memory.empty && !showEmpty.checked) continue;
            const card = document.createElement("article");
            const heading = document.createElement("h4");
            const channel = memory.channel;
            const label = memory.empty ? "Empty" : channel ? channel.name + " · " + channel.mode : "Populated";
            heading.textContent = "Slot " + memory.index + " · " + label;
            card.append(heading);
            if (channel) {
                const list = document.createElement("dl");
                fillList(list, describe(memory));
                card.append(list);
            }
            list.append(card);
        }
    }

    function draw(data) {
        const { metadata, counts } = data;
        fillList(element("decoded-image"), [
            ["Source", data.source === "capture" ? "Simulated capture" : "Imported backup"],
            ["Image", data.role === "original" ? "Original" : "Working copy"],
            ["Driver", metadata.driver + " · interface v" + metadata.interfaceVersion],
            ["Model", metadata.model],
            ["Firmware / revision", metadata.firmware + " / " + metadata.revision],
            ["Configuration", "Format v" + metadata.imageVersion + " · schema v" + data.schemaVersion],
            ["Memories", counts ? counts.capacity + " slots · " + counts.populated + " populated · " +
                counts.empty + " empty" : "Unavailable"],
        ]);
        showEmpty.disabled = !counts?.empty;
        drawMemories();
        fillList(element("decoded-settings"), data.settings.map(({ label, value, unit }) =>
            [label, String(value) + (unit ? " " + unit : "")]));
        for (const line of [...data.findings, ...data.limitations]) {
            const item = document.createElement("li");
            item.textContent = line;
            element("findings").append(item);
        }
        element("preview").hidden = false;
    }

    function reset(text) {
        request = null;
        workspace.clearPreview();
        clear.disabled = true;
        showEmpty.checked = false;
        element("preview").hidden = true;
        for (const id of ["decoded-image", "memories", "decoded-settings", "findings"]) element(id).replaceChildren();
        message.classList.remove("warning");
        message.textContent = text;
    }

    async function decode(role) {
        reset("Validating and decoding…");
        clear.disabled = false;
        const owner = request = Symbol();
        try {
            const result = await workspace.decode(role);
            if (request !== owner || !result || workspace.preview !== result) return;
            draw(result);
            message.textContent = "Validated and decoded offline.";
        } catch (error) {
            if (request !== owner || revision !== workspace.revision) return;
            message.classList.add("warning");
            message.textContent = Number.isSafeInteger(error?.slot)
                ? "Invalid memory at slot " + error.slot + " (" + error.field + ")."
                : "Could not validate and decode this image.";
        }
    }

    element("decode-original").onclick = () => decode("original");
    element("decode-working").onclick = () => decode("working");
    clear.onclick = () => reset("Preview cleared. Images preserved.");
    showEmpty.onchange = drawMemories;

    return {
        update() {
            const enabled = workspace.canDecode;
            element("decode-original").disabled = element("decode-working").disabled = !enabled || Boolean(workspace.pending);
            if (revision === workspace.revision) return;
            revision = workspace.revision;
            if (!workspace.status) reset("Capture or import an image to begin.");
            else reset(enabled ? "Choose an image to decode." : "This driver does not support offline decoding.");
        },
    };
}
