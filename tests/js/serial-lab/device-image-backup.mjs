// Binary v1 layout and canonical metadata order are specified in docs/device-image-format.md.
export const format = "radio-loadout-device-image";
export const version = 1;
const signature = new TextEncoder().encode("RLIMAGE\n");
const header = 18;
const digestSize = 32;
const maxMetadata = 64 * 1024;
export const maxImage = 16 * 1024 * 1024;
export const maxFile = header + maxMetadata + maxImage + digestSize;

/**
 * @typedef {Object} ImageMetadata
 * @property {string} format
 * @property {number} version Container version.
 * @property {string} driver
 * @property {number} interfaceVersion
 * @property {string} manufacturer
 * @property {string} model
 * @property {string} firmware
 * @property {string} revision
 * @property {string} [region]
 * @property {string} [type]
 * @property {number} imageVersion Model-specific binary format.
 * @property {number} length Payload bytes.
 * @property {string} capturedAt UTC with milliseconds.
 * @property {string} algorithm
 */

const fields = ["format", "version", "driver", "interfaceVersion", "manufacturer", "model",
    "firmware", "revision", "region", "type", "imageVersion", "length", "capturedAt", "algorithm"];
const integers = ["version", "interfaceVersion", "imageVersion", "length"];

function check(valid, message = "Invalid device-image metadata.") {
    if (!valid) throw new Error(message);
}

// Project once, in wire order. All values are primitives.
export function imageMetadata(input) {
    check(input && Object.getPrototypeOf(input) === Object.prototype &&
        Object.keys(input).every((key) => fields.includes(key)));
    const metadata = {};
    for (const key of fields) {
        if (!Object.hasOwn(input, key)) {
            check(key === "type" || key === "region");
            continue;
        }
        const value = input[key];
        if (integers.includes(key)) {
            check(Number.isSafeInteger(value) && value > 0);
        } else {
            check(typeof value === "string" && value.length > 0 && value.length <= maxMetadata &&
                value.trim() === value && !/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/u.test(value));
        }
        metadata[key] = value;
    }
    check(metadata.format === format && metadata.version === version, "Unsupported device-image format.");
    check(metadata.algorithm === "SHA-256", "Unsupported integrity algorithm.");
    check(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(metadata.driver));
    check(metadata.length <= maxImage, "Image exceeds 16 MiB.");
    const date = new Date(metadata.capturedAt);
    check(Number.isFinite(date.valueOf()) && metadata.capturedAt.length === 24 &&
        date.toISOString() === metadata.capturedAt);
    return Object.freeze(metadata);
}

// Use typed-array intrinsics before allocating. Ignore overridden length, slice and iterator.
const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
const byteLength = Object.getOwnPropertyDescriptor(typedArray, "byteLength").get;
const tag = Object.getOwnPropertyDescriptor(typedArray, Symbol.toStringTag).get;

export function copyBytes(input, limit = maxImage) {
    check(ArrayBuffer.isView(input) && tag.call(input) === "Uint8Array" &&
        byteLength.call(input) > 0 && byteLength.call(input) <= limit, "Invalid binary image size or type.");
    return new Uint8Array(input);
}

/** @param {Uint8Array} bytes @returns {Promise<Uint8Array>} Raw SHA-256, never a signature. */
export async function sha256(bytes) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    check(digest.length === digestSize, "Invalid SHA-256 result.");
    return digest;
}

function hex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Encode a new snapshot. Checking a preserved reference is the workspace's responsibility. */
export async function encodeBackup(input, payload) {
    const metadata = imageMetadata(input);
    const json = new TextEncoder().encode(JSON.stringify(metadata));
    check(json.length <= maxMetadata, "Image metadata exceeds 64 KiB.");
    const bytes = copyBytes(payload);
    check(bytes.length === metadata.length, "Incorrect image length.");
    const end = header + json.length + bytes.length;
    const file = new Uint8Array(end + digestSize);
    const view = new DataView(file.buffer);
    file.set(signature);
    view.setUint16(8, version);
    view.setUint32(10, json.length);
    view.setUint32(14, bytes.length);
    file.set(json, header);
    file.set(bytes, header + json.length);
    const digest = await sha256(file.subarray(0, end));
    file.set(digest, end);
    return { file, metadata, digest: hex(digest) };
}

/** Strict wire validation only. The workspace must still resolve and validate the model. */
export async function decodeBackup(input) {
    const file = copyBytes(input, maxFile);
    check(file.length >= header && signature.every((byte, i) => file[i] === byte),
        "Invalid device-image header.");
    const view = new DataView(file.buffer);
    check(view.getUint16(8) === version, "Unsupported backup version.");
    const size = view.getUint32(10);
    const length = view.getUint32(14);
    const start = header + size;
    const end = start + length;
    check(size > 0 && size <= maxMetadata && length > 0 && length <= maxImage &&
        end + digestSize === file.length, "Invalid backup boundaries.");
    let text, parsed;
    try {
        text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(file.subarray(header, start));
        parsed = JSON.parse(text);
    } catch {
        throw new Error("Invalid UTF-8 or JSON in device-image metadata.");
    }
    const metadata = imageMetadata(parsed);
    // Also rejects duplicate keys, a BOM, whitespace, and alternate encodings.
    check(JSON.stringify(metadata) === text);
    check(metadata.length === length, "Incorrect image length.");
    const digest = await sha256(file.subarray(0, end));
    check(digest.every((byte, i) => byte === file[end + i]), "Backup SHA-256 mismatch.");
    return { metadata, bytes: file.slice(start, end), digest: hex(digest) };
}

/** @param {File} file Explicit user selection. Bound the read before requesting any bytes. */
export async function readBackup(file) {
    const size = file?.size;
    check(Number.isSafeInteger(size) && size > header + digestSize && size <= maxFile,
        "Invalid backup file size.");
    const buffer = await file.arrayBuffer();
    check(buffer instanceof ArrayBuffer && buffer.byteLength === size, "Incomplete backup file.");
    return decodeBackup(new Uint8Array(buffer));
}
