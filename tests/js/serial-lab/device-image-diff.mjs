import { copyBytes, imageMetadata } from "./device-image-backup.mjs";

export const rangeLimit = 32;

/**
 * @typedef {{metadata: import("./device-image-backup.mjs").ImageMetadata, bytes: Uint8Array}} Image
 * @param {Image} left
 * @param {Image} right
 * Compare complete compatible snapshots. Capture time and provenance are independent of target.
 * Offsets start at zero. Ranges describe differing bytes only, with no semantic interpretation.
 */
export function compareImages(left, right) {
    const a = imageMetadata(left.metadata);
    const b = imageMetadata(right.metadata);
    const before = copyBytes(left.bytes);
    const after = copyBytes(right.bytes);
    if (a.length !== before.length || b.length !== after.length || before.length !== after.length) {
        throw new Error("Image length mismatch.");
    }
    if ([...Object.keys(a), ...Object.keys(b)].some((key) => key !== "capturedAt" && a[key] !== b[key])) {
        throw new Error("Incompatible image targets.");
    }
    let changed = 0;
    let rangeCount = 0;
    const ranges = [];
    for (let offset = 0; offset < before.length;) {
        if (before[offset] === after[offset]) {
            offset++;
            continue;
        }
        const start = offset;
        while (offset < before.length && before[offset] !== after[offset]) offset++;
        const length = offset - start;
        changed += length;
        rangeCount++;
        if (rangeCount <= rangeLimit) ranges.push({ offset: start, length });
    }
    return { equal: changed === 0, changed, rangeCount, ranges, truncated: rangeCount > rangeLimit };
}
