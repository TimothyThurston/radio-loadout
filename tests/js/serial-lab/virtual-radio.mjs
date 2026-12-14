import { transportError } from "../helpers/byte-transport.mjs";

export const identity = Object.freeze({
    manufacturer: "Radio Loadout Simulation", model: "RL-SIM-01",
    firmware: "SIM-1.0", revision: "SIM-A", type: "Virtual analog handheld",
});
export const capabilities = Object.freeze({ capacity: 128, modes: Object.freeze(["FM", "NFM"]) });
export const imageSize = 3328;
const settingsOffset = 128;
const channelOffset = 192;
const slotSize = 24;
const checkOffset = imageSize - 4;
const fields = [
    ["manufacturer", 8, 32], ["model", 40, 16], ["firmware", 56, 16],
    ["revision", 72, 16], ["type", 88, 32],
];
const settings = {
    squelch: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    brightness: [0, 1, 2, 3, 4],
    backlightSeconds: [0, 5, 15, 30],
    keypadSound: [false, true],
    scan: ["pause", "skip", "stop"],
    batterySaver: [false, true],
};
const defaults = {
    squelch: 3, brightness: 2, backlightSeconds: 15,
    keypadSound: true, scan: "pause", batterySaver: false,
};

// Invented fixture values in Hz. Zero TX means receive only. Each tone is
// independent: zero, tenths of a Hz, or a synthetic DCS number with bit 15 set.
const channels = [
    { slot: 0, name: "SIM A", mode: "FM", rx: 11000001, tx: 11000001,
        rxTone: 0, txTone: 0, high: false, scan: true },
    { slot: 4, name: "SIM RX", mode: "NFM", rx: 22000002, tx: 0,
        rxTone: 0x8000 | 123, txTone: 0, high: false, scan: false },
    { slot: 127, name: "SIM PAIR", mode: "FM", rx: 33000003, tx: 44000004,
        rxTone: 915, txTone: 0x8000 | 245, high: true, scan: true },
];

function checksum(bytes) {
    let hash = 2166136261;
    for (const byte of bytes.subarray(0, checkOffset)) {
        hash = Math.imul(hash ^ byte, 16777619);
    }
    return hash >>> 0;
}

function seal(bytes) {
    new DataView(bytes.buffer).setUint32(checkOffset, checksum(bytes), true);
}

function encodeSettings(values) {
    return Uint8Array.from(Object.keys(settings), (key) => {
        const index = settings[key].indexOf(values[key]);
        if (index < 0) throw new RangeError(`Invalid simulated setting: ${key}`);
        return index;
    });
}

function fixture(device) {
    const bytes = new Uint8Array(imageSize);
    const view = new DataView(bytes.buffer);
    bytes.set([82, 76, 83, 73, 77, 1, capabilities.capacity, slotSize]);
    for (const [key, offset, width] of fields) {
        const text = device[key];
        if (typeof text !== "string" || !/^[ -~]+$/.test(text) || text.length > width) {
            throw new RangeError(`Invalid simulated identity field: ${key}`);
        }
        bytes.set(new TextEncoder().encode(text), offset);
    }
    bytes.set(encodeSettings(defaults), settingsOffset);
    bytes.fill(0xa5, 134, channelOffset);
    for (const channel of channels) {
        const base = channelOffset + slotSize * channel.slot;
        bytes[base] = capabilities.modes.indexOf(channel.mode) + 1;
        bytes[base + 1] = Number(channel.high) | (Number(channel.scan) << 1);
        view.setUint32(base + 2, channel.rx, true);
        view.setUint32(base + 6, channel.tx, true);
        view.setUint16(base + 10, channel.rxTone, true);
        view.setUint16(base + 12, channel.txTone, true);
        bytes.set(new TextEncoder().encode(channel.name), base + 14);
    }
    bytes.fill(0x6b, channelOffset + slotSize * capabilities.capacity, checkOffset);
    seal(bytes);
    return bytes;
}

export function verifyIdentity(device) {
    for (const [key, expected] of Object.entries(identity)) {
        if (device?.[key] !== expected) {
            const code = key === "firmware" ? "unsupported-firmware" : "invalid-identity";
            throw transportError(code, "Unexpected simulated target.");
        }
    }
}

function decodeIdentityField(field) {
    const padding = field.indexOf(0);
    const end = padding === -1 ? field.length : padding;
    const text = field.subarray(0, end);
    if (!end || text.some((byte) => byte < 0x20 || byte > 0x7e) ||
        field.subarray(end).some((byte) => byte !== 0)) {
        throw transportError("invalid-image", "Invalid simulated identity encoding.");
    }
    return String.fromCharCode(...text);
}

export function summarizeMemory(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== imageSize) {
        throw transportError("invalid-image", "Incorrect simulated image size.");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (checksum(bytes) !== view.getUint32(checkOffset, true)) {
        throw transportError("invalid-integrity", "Simulated integrity check failed.");
    }
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "RLSIM" ||
        bytes[5] !== 1 || bytes[6] !== capabilities.capacity || bytes[7] !== slotSize) {
        throw transportError("invalid-image", "Unknown simulated format.");
    }
    const device = {};
    for (const [key, offset, width] of fields) {
        device[key] = decodeIdentityField(bytes.subarray(offset, offset + width));
    }
    verifyIdentity(device);
    for (const [index, values] of Object.values(settings).entries()) {
        if (bytes[settingsOffset + index] >= values.length) {
            throw transportError("invalid-image", "Unsupported simulated setting index.");
        }
    }
    let populated = 0;
    for (let slot = 0; slot < capabilities.capacity; slot++) {
        const mode = bytes[channelOffset + slotSize * slot];
        if (mode > capabilities.modes.length) throw transportError("invalid-image", "Unknown mode.");
        if (mode) populated++;
    }
    return { populated, size: bytes.length, integrity: "Valid" };
}

export function createVirtualRadio(overrides = {}) {
    if (Object.keys(overrides).some((key) => !Object.hasOwn(identity, key))) {
        throw new RangeError("Unknown simulated identity field.");
    }
    const device = Object.freeze({ ...identity, ...overrides });
    const original = fixture(device);
    const memory = original.slice();

    function read(offset, length) {
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
            offset < 0 || length < 1 || offset > imageSize - length) {
            throw new RangeError("Read outside simulated memory.");
        }
        return memory.slice(offset, offset + length);
    }

    function status() {
        return {
            integrity: checksum(memory) === new DataView(memory.buffer).getUint32(checkOffset, true),
            original: memory.every((byte, index) => byte === original[index]),
        };
    }

    function changeSettings(patch, { interrupt = false } = {}) {
        const keys = Object.keys(settings);
        if (!patch || !Object.keys(patch).length || Object.keys(patch).some((key) => !keys.includes(key))) {
            throw new RangeError("Expected supported simulated settings.");
        }
        if (!status().integrity) throw transportError("invalid-integrity", "Restore the fixture first.");
        const next = encodeSettings({ ...readSettings(), ...patch });
        for (const [index, value] of next.entries()) {
            if (memory[settingsOffset + index] === value) continue;
            memory[settingsOffset + index] = value;
            if (interrupt) throw transportError("interrupted", "Simulated change interrupted before sealing.");
        }
        seal(memory);
    }

    function readSettings() {
        return Object.fromEntries(Object.entries(settings).map(([key, values], index) =>
            [key, values[memory[settingsOffset + index]]]));
    }

    return {
        identity: device, capabilities, read, status, readSettings, changeSettings,
        snapshot: () => memory.slice(),
        reset() {
            memory.set(original);
            return status();
        },
    };
}
