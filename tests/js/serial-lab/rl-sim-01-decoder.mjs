import {
    capabilities, channelOffset, checkOffset, decodeText, settings, settingsOffset, slotSize,
} from "./virtual-radio.mjs";

const labels = {
    squelch: "Squelch", brightness: "Brightness", backlightSeconds: "Backlight duration",
    keypadSound: "Keypad sound", scan: "Scan behavior", batterySaver: "Battery saver",
};

function invalid(slot, field) {
    throw Object.assign(new Error("Invalid simulated memory field."), { code: "invalid-memory", slot, field });
}

function tone(raw, slot, field, findings) {
    if (!raw) return { mode: "None", value: null };
    if (raw & 0x8000) {
        const value = raw & 0x7fff;
        // The decimal spelling carries the code digits. Never convert from base eight.
        const digits = String(value).padStart(3, "0");
        if (!/^[0-7]{3}$/.test(digits)) invalid(slot, field);
        return { mode: "DCS", value, digits, polarity: null };
    }
    const value = raw / 10;
    if (value < 50 || value > 300) {
        findings.push("Slot " + slot + " " + field + " is outside the universal CTCSS range.");
    }
    return { mode: "CTCSS", value };
}

function memory(bytes, index, regions, findings) {
    const offset = channelOffset + index * slotSize;
    // A bounded view cannot read into the next record, even at the final slot.
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, slotSize);
    const marker = view.getUint8(0);
    const location = { index, offset, length: slotSize, empty: marker === 0 };
    const field = "Slot " + index;
    regions.push({ offset, length: 1, kind: "interpreted", field: field + " mode" });
    if (!marker) {
        regions.push({ offset: offset + 1, length: 23, kind: "unused", field });
        return location;
    }

    const flags = view.getUint8(1);
    const rx = view.getUint32(2, true);
    const tx = view.getUint32(6, true);
    if (!rx) invalid(index, "receive_frequency_hz");
    const receive = tone(view.getUint16(10, true), index, "receive_tone", findings);
    const transmit = tone(view.getUint16(12, true), index, "transmit_tone", findings);
    const name = decodeText(bytes.subarray(offset + 14, offset + 22), "name", index);
    if (!name.trim()) invalid(index, "name");
    const power = { high: Boolean(flags & 1) };
    const scan = Boolean(flags & 2);
    regions.push(
        { offset: offset + 1, length: 1, kind: "mixed", field: field + " flags", knownMask: 3, unknownMask: 252 },
        { offset: offset + 2, length: 20, kind: "interpreted", field: field + " frequencies, tones and name" },
        { offset: offset + 22, length: 2, kind: "reserved", field },
    );
    return {
        ...location, unknownFlags: flags & 0xfc, scanIncluded: scan,
        channel: {
            name, mode: capabilities.modes[marker - 1],
            receive_frequency_hz: rx, transmit_frequency_hz: tx || null, receive_only: tx === 0,
            receive_tone: receive, transmit_tone: tx ? transmit : null,
            power: tx ? power : null, scan_behavior: scan ? "" : "S",
        },
        inactiveTransmit: tx ? null : { tone: transmit, power },
    };
}

// Internal codec. The registered image.decode boundary checks length, version,
// integrity, identity, every mode and all setting indices before invoking it.
/** @type {import("./configuration-decoder.mjs").Codec} */
export function interpretSim01(bytes) {
    const findings = ["Reserved, unknown and unused bytes remain in the source image."];
    const regions = [
        { offset: 0, length: 8, kind: "interpreted", field: "Header" },
        { offset: 8, length: 112, kind: "interpreted", field: "Identity" },
        { offset: 120, length: 8, kind: "reserved", field: "Before settings" },
        { offset: settingsOffset, length: 6, kind: "interpreted", field: "Setting indices" },
        { offset: 134, length: 58, kind: "reserved", field: "After settings" },
    ];
    const globals = Object.entries(settings).map(([id, supported], index) => {
        const offset = settingsOffset + index;
        const rawIndex = bytes[offset];
        return { id, label: labels[id], offset, rawIndex, supported, value: supported[rawIndex],
            ...(id === "backlightSeconds" ? { unit: "seconds" } : {}) };
    });
    const memories = Array.from({ length: capabilities.capacity },
        (_, index) => memory(bytes, index, regions, findings));
    const end = channelOffset + capabilities.capacity * slotSize;
    regions.push(
        { offset: end, length: checkOffset - end, kind: "unknown", field: "Trailing data" },
        { offset: checkOffset, length: 4, kind: "integrity", field: "FNV-1a" },
    );
    if (memories.some((item) => item.unknownFlags)) findings.push("Unknown flag bits were preserved.");
    return {
        schemaVersion: 1, memories, settings: globals, regions, findings,
        limitations: [
            "DCS polarity is unknown. Power flags do not specify watts.",
            "Tuning steps are unavailable. Comments are absent.",
            "Receive-only slots have no active transmit tone or power.",
        ],
    };
}
