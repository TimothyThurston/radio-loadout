// Editor state contains only active typed fields. Original bytes and inactive
// transmit fields stay with the image workspace and its model-specific encoder.
export function frequency(text) {
    if (!/^[0-9]+$/.test(text) || Number(text) < 1 || Number(text) > 0xffffffff) {
        throw new Error("Enter a whole frequency from 1 to 4294967295 Hz.");
    }
    return Number(text);
}

export function tone(mode, text) {
    if (mode === "None") return { mode, value: null };
    if (mode === "DCS" && /^[0-7]{3}$/.test(text)) {
        return { mode, digits: text, value: Number(text), polarity: null };
    }
    if (mode === "CTCSS" && /^[0-9]+(?:\.[0-9])?$/.test(text) && Number(text) >= 50 && Number(text) <= 300) {
        return { mode, value: Number(text) };
    }
    throw new Error(mode === "CTCSS" ? "Use 50–300 Hz with at most one decimal place." :
        "Use three DCS digits from 0 to 7, such as 023.");
}

export function activeFields(memory) {
    if (memory.empty) return null;
    const { name, mode, receive_frequency_hz, receive_tone, transmit_frequency_hz, transmit_tone, power } = memory.channel;
    const fields = { name, mode, receive_frequency_hz, receive_tone, transmit_frequency_hz, scanIncluded: memory.scanIncluded };
    if (transmit_frequency_hz !== null) Object.assign(fields, { transmit_tone, high: power.high });
    return fields;
}

function same(a, b) {
    // Only tone records are non-scalar. The model has no configurable polarity.
    return a === b || (a?.mode !== undefined && a.mode === b?.mode && a.value === b.value && a.digits === b.digits);
}

export function operation(memory, next) {
    const { index } = memory;
    if (!next) return memory.empty ? null : { op: "clear", index };
    if (memory.empty) return { op: "populate", index, fields: next };
    const prior = activeFields(memory);
    const fields = Object.fromEntries(Object.entries(next).filter(([key, value]) => !same(prior[key], value)));
    return Object.keys(fields).length ? { op: "update", index, fields } : null;
}

export function channels(original) {
    const history = [];
    const current = () => history.at(-1);
    history.push(original.map(activeFields));

    function commit(next) {
        const changed = next.some((item, index) => {
            const prior = current()[index];
            if (!prior || !item) return prior !== item;
            return Object.keys(item).some(key => !same(item[key], prior[key]));
        });
        if (!changed) throw new Error("Change at least one channel field.");
        history.push(next);
    }

    function requireSlot(index, occupied) {
        if (!Number.isInteger(index) || index < 0 || index >= original.length ||
            Boolean(current()[index]) !== occupied) {
            throw new Error(occupied ? "Select a populated slot." : "Choose an empty destination slot.");
        }
    }

    return {
        get slots() { return current(); },
        get canUndo() { return history.length > 1; },
        undo() { if (history.length > 1) history.pop(); },
        operations() {
            return original.map((memory, i) => operation(memory, current()[i])).filter(Boolean);
        },
        save(index, fields, adding) {
            requireSlot(index, !adding);
            if (!/^[ -~]{1,8}$/.test(fields.name) || fields.name !== fields.name.trim()) {
                throw new Error("Use 1–8 printable ASCII characters without outer spaces for the name.");
            }
            const next = current().slice();
            next[index] = fields;
            commit(next);
        },
        manage(index, action, destination) {
            requireSlot(index, true);
            if (!["Copy", "Move", "Clear"].includes(action)) throw new Error("Choose a channel action.");
            const next = current().slice();
            if (action !== "Clear") {
                requireSlot(destination, false);
                next[destination] = { ...next[index] };
            }
            if (action !== "Copy") next[index] = null;
            commit(next);
        },
        bulk(indices, patch) {
            if (!indices.length) throw new Error("Select populated slots first.");
            const next = current().slice();
            for (const index of indices) {
                requireSlot(index, true);
                if (Object.hasOwn(patch, "high") && next[index].transmit_frequency_hz === null) {
                    throw new Error("Slot " + index + " is receive-only. Leave power unchanged or deselect it.");
                }
                next[index] = { ...next[index], ...patch };
            }
            commit(next);
        },
    };
}

function describeTone(value) {
    if (value.mode === "DCS") return "DCS " + value.digits;
    if (value.mode === "CTCSS") return "CTCSS " + value.value.toFixed(1) + " Hz";
    return "None";
}

function describe(memory) {
    if (memory.empty) return { occupancy: "Empty" };
    const c = memory.channel;
    const inactive = memory.inactiveTransmit;
    return {
        occupancy: "Populated", name: c.name, mode: c.mode, scan: memory.scanIncluded,
        RX: c.receive_frequency_hz + " Hz", "RX tone": describeTone(c.receive_tone),
        TX: c.receive_only ? "Receive only" : c.transmit_frequency_hz + " Hz",
        "TX tone": (inactive ? "Inactive · " : "") + describeTone(inactive?.tone ?? c.transmit_tone),
        power: (inactive ? "Inactive · " : "") + ((inactive?.power ?? c.power).high ? "High" : "Low"),
    };
}

// Use decoded images in both directions, including changes to slot occupancy.
export function channelDifferences(before, after, difference) {
    for (const memory of before.memories) {
        const a = describe(memory);
        const b = describe(after.memories[memory.index]);
        for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
            const prev = a[field] ?? "—";
            const next = b[field] ?? "—";
            if (prev !== next) difference("Slot " + memory.index + " " + field, prev, next);
        }
    }
}
