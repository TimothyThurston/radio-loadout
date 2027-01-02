// Invented reply format for PGM-004-D tests. No physical protocol or I/O.
import { transportError } from "../helpers/byte-transport.mjs";
import { createDeviceCatalog } from "./device-driver.mjs";
import { copyBytes } from "./device-image-backup.mjs";

const overhead = 13;
const tiles = [
    { variant: "Elm", code: 0x45, middle: 260 },
    { variant: "Ash", code: 0x41, middle: 276 },
];

function identity(variant) {
    return {
        manufacturer: "Radio Loadout Simulation", model: "RL-SIM-03", type: "Test tile",
        firmware: "F1", revision: "H1", region: "Lab", variant,
    };
}

function regions(middle) {
    return [
        { offset: 0, length: 4, access: "protected" },
        { offset: 4, length: 8, access: "read" },
        { offset: 12, length: 244, access: "unknown" },
        ...[260, 276].map(offset => ({ offset, length: 16, access: offset === middle ? "read" : "protected" })),
        { offset: 504, length: 8, access: "read" },
    ];
}

function invalid() {
    throw transportError("invalid-reply", "Invalid test tile reply.");
}

function decode(input, kind) {
    let frame;
    try {
        frame = copyBytes(input, overhead + 16);
    } catch {
        invalid();
    }
    const size = frame[10];
    const tile = tiles.find(t => t.code === frame[7]);
    if (frame.length !== overhead + size || frame[0] !== 0x52 || frame[1] !== 0x33 || frame[2] !== 1 ||
        frame[3] !== kind || frame[4] !== 1 || frame[5] !== 1 || frame[6] !== 0x4c || !tile) invalid();

    let sum = 0, check = 0;
    for (const byte of frame.subarray(0, -2)) {
        sum = (sum + byte) & 255;
        check = (check + sum) & 255;
    }
    if (frame.at(-2) !== sum || frame.at(-1) !== check) invalid();

    const offset = frame[8] * 256 + frame[9];
    const result = { identity: identity(tile.variant), valid: true };
    if (kind === 0x49) {
        if (offset || size) invalid();
        return result;
    }
    if (!regions(tile.middle).some(r => r.access === "read" && r.offset === offset && r.length === size)) invalid();
    return { ...result, offset, bytes: frame.slice(11, -2) };
}

export const sim03Protocol = Object.freeze({
    identitySize: overhead, overhead,
    decodeIdentity: frame => decode(frame, 0x49),
    decodeBlock: frame => decode(frame, 0x42),
});

export function createSim03Catalog() {
    return createDeviceCatalog(tiles.map(({ variant, middle }) => ({
        id: "fixture." + variant.toLowerCase(), identity: identity(variant),
        size: 512, regions: regions(middle), protocol: sim03Protocol,
    })));
}
