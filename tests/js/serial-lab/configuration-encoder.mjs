import { copyBytes, imageMetadata } from "./device-image-backup.mjs";
import { sameBytes, snapshotChanges } from "./configuration-decoder.mjs";
import { compareImages } from "./device-image-diff.mjs";

export const changeSetVersion = 1;

/**
 * @typedef {{op: "setting", id: string, value: boolean|string|number} |
 *   {op: "update"|"populate", index: string|number, fields: Record<string, unknown>} |
 *   {op: "clear", index: string|number}} Change
 * @typedef {{version: number, operations: Change[]}} ChangeSet
 * @typedef {import("./configuration-decoder.mjs").Interpretation} Decoded
 * @typedef {{memories: Decoded["memories"], settings: Decoded["settings"]}} Semantics
 * @typedef {(offset: number, length?: number, mask?: number) => void} Allow
 * @typedef {Object} Encoding
 * @property {(source: Decoded, changes: ChangeSet, allow: Allow, bytes: Uint8Array) => Semantics} plan
 * Trusted model policy. Validate fields, authorize bits and predict the complete semantic result.
 * @property {(bytes: Uint8Array, changes: ChangeSet) => Uint8Array|Promise<Uint8Array>} write
 * Receives only a disposable byte copy and frozen operations. Cannot grant itself permissions.
 */

export function encodingError(code, message, details = {}) {
    return Object.assign(new Error(message), { code, ...details });
}

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const exact = (value, keys) => record(value) && Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));

function capture(input) {
    let changes;
    try {
        changes = snapshotChanges(input);
    } catch (cause) {
        throw encodingError("invalid-changes", "Invalid change data.", { cause });
    }
    if (!exact(changes, ["version", "operations"]) || !Array.isArray(changes.operations)) {
        throw encodingError("invalid-changes", "Expected a versioned list of operations.");
    }
    if (changes.version !== changeSetVersion) {
        throw encodingError("unsupported-changes", "Unsupported change-set version.");
    }
    const settings = new Set();
    const locations = new Set();
    for (const [position, change] of changes.operations.entries()) {
        const { op, id, index, fields, value } = change ?? {};
        if (op === "setting") {
            if (!exact(change, ["op", "id", "value"]) || typeof id !== "string" || !id.trim() ||
                !["number", "string", "boolean"].includes(typeof value) || settings.has(id)) {
                throw encodingError("invalid-changes", "Invalid or duplicate setting.", { position });
            }
            settings.add(id);
        } else {
            const valid = op === "clear" ? exact(change, ["op", "index"]) :
                (op === "populate" || op === "update") && exact(change, ["op", "index", "fields"]) &&
                record(fields) && Object.keys(fields).length > 0;
            if (!valid || !(Number.isSafeInteger(index) || (typeof index === "string" && index.trim())) ||
                locations.has(index)) {
                throw encodingError("invalid-changes", "Invalid or conflicting memory operation.", { position });
            }
            locations.add(index);
        }
    }
    return changes;
}

// Compare owned record trees without relying on JSON key order or coercion.
function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) {
        return false;
    }
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
        keys.every((key) => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

function semantics({ settings, memories }) {
    return { settings, memories };
}

/** @param {Encoding} encoding @param {ChangeSet} input */
export async function encodeImage(driver, encoding, image, input) {
    let metadata, bytes;
    try {
        metadata = imageMetadata(image.metadata);
        bytes = copyBytes(image.bytes);
    } catch (cause) {
        throw encodingError("invalid-image", "Invalid source image or metadata.", { cause });
    }
    const changes = capture(input);
    const source = await driver.image.decode({ metadata, bytes });
    const masks = new Uint8Array(bytes.length);
    function allow(offset, length = 1, mask = 255) {
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 ||
            length <= 0 || offset > bytes.length - length || !Number.isInteger(mask) || mask < 1 || mask > 255) {
            throw encodingError("invalid-policy", "Invalid writable region.");
        }
        for (let i = offset; i < offset + length; i++) masks[i] |= mask;
    }
    const expected = snapshotChanges(encoding.plan(source, changes, allow, bytes.slice()));
    // Snapshot permissions before any asynchronous encoder work.
    const permitted = masks.slice();
    let candidate;
    try {
        candidate = copyBytes(await encoding.write(bytes.slice(), changes));
    } catch (cause) {
        throw encodingError("encoding-failed", "Unable to construct a binary candidate.", { cause });
    }
    if (candidate.length !== bytes.length) throw encodingError("invalid-image", "Candidate length changed.");
    for (let i = 0; i < bytes.length; i++) {
        if ((bytes[i] ^ candidate[i]) & ~permitted[i]) {
            throw encodingError("protected-change", "Candidate changed a protected bit.", { offset: i });
        }
    }
    const decoded = await driver.image.decode({ metadata, bytes: candidate });
    if (!equal(expected, semantics(decoded)) ||
        (equal(expected, semantics(source)) && !sameBytes(bytes, candidate))) {
        throw encodingError("round-trip", "Candidate does not reproduce the requested configuration.");
    }
    const { changed } = compareImages({ metadata, bytes }, { metadata, bytes: candidate });
    return { bytes: candidate, changes, decoded, changed };
}
