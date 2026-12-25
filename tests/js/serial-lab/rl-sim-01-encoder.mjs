import { validateTone } from "./configuration-decoder.mjs";
import { encodingError } from "./configuration-encoder.mjs";
import { capabilities, channelOffset, checkOffset, seal, settings, settingsOffset, slotSize } from "./virtual-radio.mjs";

// Relative byte offset, width and optional mask. No field covers bits 2–7 or bytes 22–23.
const writable = {
    mode: [0, 1], high: [1, 1, 1], scanIncluded: [1, 1, 2],
    receive_frequency_hz: [2, 4], transmit_frequency_hz: [6, 4],
    receive_tone: [10, 2], transmit_tone: [12, 2], name: [14, 8],
};
const settingIds = Object.keys(settings);
const frequency = (value) => Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff;

function check(condition, slot, field, message) {
    if (!condition) throw encodingError("invalid-memory", message, { slot, field });
}

function canonicalTone(value, slot, field) {
    validateTone(value, slot, field);
    return value.mode === "DCS" ? { ...value, polarity: null } : value;
}

function planMemory(record, change, allow, bytes) {
    const { index, offset, length, empty } = record;
    const { op, fields } = change;
    check(empty === (op === "populate"), index, "op", "Operation does not match slot occupancy.");
    if (op === "clear") {
        allow(offset);
        return { index, offset, length, empty: true };
    }
    for (const key of Object.keys(fields)) {
        check(Object.hasOwn(writable, key), index, key, "Unsupported channel field.");
        const [relative, width, mask] = writable[key];
        allow(offset + relative, width, mask);
    }
    const old = record.channel;
    const next = {
        name: old?.name, mode: old?.mode, receive_frequency_hz: old?.receive_frequency_hz,
        transmit_frequency_hz: old?.transmit_frequency_hz, receive_tone: old?.receive_tone,
        scanIncluded: record.scanIncluded, ...fields,
    };
    const { name, mode, receive_frequency_hz: rx, transmit_frequency_hz: tx, scanIncluded } = next;
    check(typeof name === "string" && /^[ -~]{1,8}$/.test(name) && name.trim().length > 0,
        index, "name", "Use 1–8 printable ASCII characters and a nonblank name.");
    check(capabilities.modes.includes(mode), index, "mode", "Select FM or NFM.");
    check(frequency(rx), index, "receive_frequency_hz", "Enter a positive 32-bit integer RX frequency in Hz.");
    check(tx === null || frequency(tx), index, "transmit_frequency_hz", "Choose receive only or enter valid TX Hz.");
    check(typeof scanIncluded === "boolean", index, "scanIncluded", "Choose scan participation.");
    const receive = canonicalTone(next.receive_tone, index, "receive_tone");
    let active = null;
    let inactive = null;
    if (tx === null) {
        check(!Object.hasOwn(fields, "high") && !Object.hasOwn(fields, "transmit_tone"),
            index, "transmit_tone", "Receive-only slots cannot request transmit settings.");
        if (empty) {
            // Stale data in an empty slot may not even be a valid tone word.
            allow(offset + 1, 1, 1);
            allow(offset + 12, 2);
            inactive = { tone: { mode: "None", value: null }, power: { high: false } };
        } else {
            inactive = record.inactiveTransmit ?? { tone: old.transmit_tone, power: old.power };
        }
    } else {
        // Only an already transmitting channel may inherit active values.
        const high = Object.hasOwn(fields, "high") ? fields.high : old?.power?.high;
        const tone = Object.hasOwn(fields, "transmit_tone") ? fields.transmit_tone : old?.transmit_tone;
        check(typeof high === "boolean", index, "high", "Choose a transmit power flag.");
        active = { tone: canonicalTone(tone, index, "transmit_tone"), power: { high } };
    }
    return {
        index, offset, length, empty: false, unknownFlags: bytes[offset + 1] & 0xfc, scanIncluded,
        channel: {
            name, mode, receive_frequency_hz: rx, transmit_frequency_hz: tx, receive_only: tx === null,
            receive_tone: receive, transmit_tone: active?.tone ?? null, power: active?.power ?? null,
            scan_behavior: scanIncluded ? "" : "S",
        },
        inactiveTransmit: inactive,
    };
}

function plan(source, changes, allow, bytes) {
    const globals = source.settings.slice();
    const memories = source.memories.slice();
    for (const change of changes.operations) {
        const { id, value, index } = change;
        if (change.op === "setting") {
            const position = settingIds.indexOf(id);
            const rawIndex = position < 0 ? -1 : settings[id].indexOf(value);
            if (rawIndex < 0) throw encodingError("invalid-setting", "Unsupported setting or value.", { field: id });
            globals[position] = { ...globals[position], rawIndex, value };
            allow(settingsOffset + position);
        } else {
            check(Number.isInteger(index) && index >= 0 && index < memories.length, index, "index", "Invalid slot.");
            memories[index] = planMemory(memories[index], change, allow, bytes);
        }
    }
    if (changes.operations.length) allow(checkOffset, 4);
    return { settings: globals, memories };
}

// Only called with validated, frozen changes. This routine has no access to
// the permission masks or predicted result used to check its output.
function toneWord(tone) {
    if (tone.mode === "None") return 0;
    if (tone.mode === "DCS") return 0x8000 | tone.value;
    return tone.value * 10;
}

function write(bytes, changes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (const { op, id, value, index, fields } of changes.operations) {
        if (op === "setting") {
            bytes[settingsOffset + settingIds.indexOf(id)] = settings[id].indexOf(value);
            continue;
        }
        const base = channelOffset + index * slotSize;
        if (op === "clear") {
            bytes[base] = 0;
            continue;
        }
        const patch = op === "populate" && fields.transmit_frequency_hz === null
            ? { ...fields, transmit_tone: { mode: "None", value: null }, high: false } : fields;
        for (const [key, field] of Object.entries(patch)) {
            const [relative, width, mask] = writable[key];
            const start = base + relative;
            switch (key) {
                case "name":
                    bytes.fill(0, start, start + width);
                    bytes.set(new TextEncoder().encode(field), start);
                    break;
                case "mode": bytes[start] = capabilities.modes.indexOf(field) + 1; break;
                case "high":
                case "scanIncluded": bytes[start] = (bytes[start] & ~mask) | (field ? mask : 0); break;
                case "receive_frequency_hz":
                case "transmit_frequency_hz": view.setUint32(start, field ?? 0, true); break;
                case "receive_tone":
                case "transmit_tone": view.setUint16(start, toneWord(field), true); break;
            }
        }
    }
    if (changes.operations.length) seal(bytes);
    return bytes;
}

export const sim01Encoding = Object.freeze({ plan, write });
