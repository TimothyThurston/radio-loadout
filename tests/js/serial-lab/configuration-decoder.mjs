import { copyBytes, imageMetadata } from "./device-image-backup.mjs";

/**
 * @typedef {import("./device-image-backup.mjs").ImageMetadata} Metadata
 * @typedef {{mode: string, value: number|null, digits?: string, polarity?: string|null}} Tone
 * @typedef {{name: string, mode: string, receive_frequency_hz: number,
 *   transmit_frequency_hz: number|null, receive_only: boolean, receive_tone?: Tone,
 *   transmit_tone?: Tone|null, scan_behavior?: string, power?: object|null}} Channel
 * @typedef {{index: number|string, offset: number, length: number, empty: boolean, channel?: Channel}} Memory
 * @typedef {boolean|string|number} Scalar
 * @typedef {{id: string, label: string, value: Scalar, unit?: string,
 *   rawIndex?: number, supported?: Scalar[]}} Setting
 * @typedef {{offset: number, length: number, kind: string, field: string}} Region
 * @typedef {{schemaVersion: number, memories: Memory[]|null, settings: Setting[],
 *   regions: Region[], findings: string[], limitations: string[]}} Interpretation
 * @typedef {(bytes: Uint8Array, target: Metadata) => Interpretation|Promise<Interpretation>} Codec
 * @typedef {Interpretation & {metadata: Metadata, workspace: symbol, revision: number,
 *   source: "capture"|"import", role: "original"|"working", originalDigest: string,
 *   counts: {capacity: number, populated: number, empty: number}|null, status: "decoded"}} Preview
 */

export const schemaVersion = 1;

function requireValid(condition, code = "invalid-configuration", message = "Invalid decoded configuration.") {
    if (!condition) throw Object.assign(new Error(message), { code });
}

export function sameBytes(a, b) {
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// Capture, import, working replacement and offline decoding share the same checks.
export async function validateImage(driver, metadata, bytes) {
    requireValid(metadata.driver === driver.metadata.id, "identity-mismatch", "Incorrect image driver.");
    requireValid(metadata.interfaceVersion === driver.metadata.interfaceVersion,
        "unsupported-driver", "Unsupported driver version.");
    requireValid(metadata.imageVersion === driver.image.version, "unsupported-format", "Unsupported image version.");
    driver.verifyCompatibility(metadata);
    requireValid(metadata.type === driver.metadata.type, "identity-mismatch", "Incorrect device type.");
    requireValid(bytes.length === metadata.length, "invalid-image", "Incorrect image length.");
    const check = bytes.slice();
    requireValid(await driver.image.validate(check, metadata) === true && sameBytes(bytes, check),
        "invalid-image", "Invalid configuration image.");
}

const text = (value) => typeof value === "string" && Boolean(value.trim());
const scalar = (value) => typeof value === "boolean" || typeof value === "string" || Number.isFinite(value);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const record = (value) => value !== null && typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype;

// Only frozen data trees can cross the codec boundary. Copy getters once and
// reject holes, mutable views, exotic objects and cycles, including in extensions.
function immutable(value, copies, invalidScalar, strict = false) {
    if (value === null || scalar(value)) return value;
    // Defer scalar errors until known fields can report a precise location.
    // Still reject invalid scalars in arbitrary extensions before publication.
    if (value === undefined || typeof value === "number") {
        invalidScalar();
        return value;
    }
    if (copies.has(value)) {
        requireValid(copies.get(value) !== null);
        return copies.get(value);
    }
    copies.set(value, null);
    let copy;
    if (Array.isArray(value)) {
        copy = [];
        const length = value.length;
        if (strict) requireValid(Object.keys(value).length === length &&
            Object.getOwnPropertyNames(value).length === length + 1 &&
            Object.getOwnPropertySymbols(value).every((key) => key === Symbol.iterator));
        for (let i = 0; i < length; i++) {
            requireValid(Object.hasOwn(value, i));
            copy.push(immutable(value[i], copies, invalidScalar, strict));
        }
    } else {
        requireValid(record(value));
        if (strict) requireValid(Object.keys(value).length === Reflect.ownKeys(value).length);
        copy = Object.fromEntries(Object.entries(value).map(([key, child]) =>
            [key, immutable(child, copies, invalidScalar, strict)]));
    }
    copies.set(value, copy);
    return Object.freeze(copy);
}

// Change sets must also account for non-enumerable input and reject extra array keys.
export function snapshotChanges(value) {
    return immutable(value, new Map(), () => requireValid(false), true);
}

function checkField(condition, slot, field, reason) {
    if (!condition) throw Object.assign(new Error(reason), { code: "invalid-configuration", slot, field, reason });
}

export function validateTone(tone, slot, field) {
    const check = (condition, reason) => checkField(condition, slot, field, reason);
    check(record(tone), "Expected a tone record.");
    const { mode, value, digits, polarity } = tone;
    const fields = Object.keys(tone);
    const basic = fields.every((key) => key === "mode" || key === "value");
    switch (mode) {
        case "None":
            check(basic && value === null, "None requires a null value and no active tone fields.");
            break;
        case "CTCSS":
            check(basic && Number.isFinite(value) && value > 0 && value === Math.round(value * 10) / 10 &&
                value * 10 <= 0x7fff, "Expected positive CTCSS in representable tenths of a hertz.");
            break;
        case "DCS":
            check(Number.isInteger(value) && typeof digits === "string" && /^[0-7]{3}$/.test(digits) &&
                digits === String(value).padStart(3, "0"), "DCS value and three display digits must agree.");
            check((!Object.hasOwn(tone, "polarity") || polarity === null) &&
                fields.every((key) => ["mode", "value", "digits", "polarity"].includes(key)),
                "Unexpected DCS metadata.");
            break;
        default:
            check(false, "Unknown tone mode.");
    }
}

function validatePower(power, slot, field) {
    if (power == null) return;
    checkField(record(power) && (!Object.hasOwn(power, "high") || typeof power.high === "boolean"),
        slot, field, "Invalid power flag.");
}

function validateChannel(memory) {
    const { channel, index, inactiveTransmit } = memory;
    requireValid(record(channel));
    const { name, mode, receive_frequency_hz: rx, transmit_frequency_hz: tx, receive_only: listen } = channel;
    checkField(text(name), index, "name", "Expected a nonblank channel name.");
    requireValid(text(mode) && positive(rx) && (tx === null || positive(tx)) &&
        listen === (tx === null));
    if (Object.hasOwn(channel, "receive_tone")) validateTone(channel.receive_tone, index, "receive_tone");
    if (listen) {
        checkField(channel.transmit_tone == null && channel.power == null, index, "transmit_tone",
            "Receive-only memory cannot have active transmit settings.");
    } else if (Object.hasOwn(channel, "transmit_tone")) {
        validateTone(channel.transmit_tone, index, "transmit_tone");
    }
    validatePower(channel.power, index, "power");
    if (inactiveTransmit != null) {
        checkField(listen && record(inactiveTransmit), index, "inactiveTransmit",
            "Inactive transmit metadata requires a receive-only memory.");
        if (Object.hasOwn(inactiveTransmit, "tone")) {
            validateTone(inactiveTransmit.tone, index, "inactiveTransmit.tone");
        }
        validatePower(inactiveTransmit.power, index, "inactiveTransmit.power");
    }
    const scan = channel.scan_behavior;
    checkField((scan === undefined || ["", "S", "P"].includes(scan)) &&
        (memory.scanIncluded === undefined || (typeof memory.scanIncluded === "boolean" &&
            (scan === undefined || memory.scanIncluded === (scan !== "S")))),
        index, "scan_behavior", "Invalid or inconsistent scan participation.");
}

function memoryCounts(memories, size) {
    if (memories === null) return null;
    requireValid(Array.isArray(memories));
    const seen = new Set();
    let empty = 0;
    for (const memory of memories) {
        requireValid(record(memory));
        const { index, offset, length, channel } = memory;
        requireValid((text(index) || Number.isSafeInteger(index)) && !seen.has(index) &&
            Number.isSafeInteger(offset) && offset >= 0 && positive(length) && offset <= size - length &&
            typeof memory.empty === "boolean");
        seen.add(index);
        if (memory.empty) {
            requireValid(channel === undefined);
            empty++;
        } else if (channel !== undefined) validateChannel(memory);
        if (channel === undefined) requireValid(memory.inactiveTransmit == null);
    }
    return Object.freeze({ capacity: memories.length, populated: memories.length - empty, empty });
}

function validateInterpretation(result, size) {
    requireValid(record(result));
    const { schemaVersion: version, memories, settings, regions, findings, limitations } = result;
    requireValid(version === schemaVersion, "unsupported-schema", "Unsupported decoded schema.");
    requireValid(Array.isArray(settings) && Array.isArray(regions) &&
        Array.isArray(findings) && findings.every(text) && Array.isArray(limitations) && limitations.every(text));
    const ids = new Set();
    for (const setting of settings) {
        requireValid(record(setting));
        const { id, label, value, unit, supported, rawIndex } = setting;
        requireValid(text(id) && !ids.has(id) && text(label) && scalar(value) &&
            (unit === undefined || text(unit)) &&
            (supported === undefined || (Array.isArray(supported) && supported.every(scalar) && supported.includes(value))) &&
            (rawIndex === undefined || (Number.isSafeInteger(rawIndex) && rawIndex >= 0)));
        ids.add(id);
    }
    let end = 0;
    for (const region of regions) {
        requireValid(record(region) && region.offset === end && positive(region.length) &&
            text(region.kind) && text(region.field));
        end += region.length;
    }
    requireValid(end === size);
    return Object.freeze({ schemaVersion, memories, counts: memoryCounts(memories, size),
        settings, regions, findings, limitations });
}

/** @param {Codec} codec Only the registered driver supplies this function. */
export async function decodeImage(driver, codec, input) {
    const metadata = imageMetadata(input.metadata);
    const bytes = copyBytes(input.bytes);
    await validateImage(driver, metadata, bytes);
    const payload = bytes.slice();
    let validScalars = true;
    const result = immutable(await codec(payload, metadata), new Map(), () => { validScalars = false; });
    requireValid(sameBytes(bytes, payload), "invalid-configuration", "Decoder changed its input.");
    const interpretation = validateInterpretation(result, bytes.length);
    requireValid(validScalars);
    return interpretation;
}
