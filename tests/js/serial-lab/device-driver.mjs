// PGM-004-C. Local test definitions only. No browser registration, outbound
// protocol, device image, arbitrary range selection or caller-supplied command.
import { transportError } from "../helpers/byte-transport.mjs";
import { createDriverRegistry, driverInterfaceVersion } from "./driver.mjs";
import { copyBytes } from "./device-image-backup.mjs";

const tagSize = 32;
const frameLimit = 4096 - tagSize;
const regionLimit = 32;
const identityFields = ["manufacturer", "model", "type", "firmware", "revision", "region", "variant"];

function requireSpec(condition) {
    if (!condition) throw transportError("invalid-driver", "Invalid simulation driver policy.");
}

// A local definition is data plus two trusted reply interpreters. Never run
// getters or accept ignored policy fields (for example, a write capability).
function fields(source, names) {
    requireSpec(source && Object.getPrototypeOf(source) === Object.prototype &&
        Reflect.ownKeys(source).length === names.length);
    const result = {};
    for (const name of names) {
        const entry = Object.getOwnPropertyDescriptor(source, name);
        requireSpec(entry?.enumerable && Object.hasOwn(entry, "value"));
        result[name] = entry.value;
    }
    return Object.freeze(result);
}

function identityOf(value) {
    const device = fields(value, identityFields);
    requireSpec(identityFields.every(key => {
        const text = device[key];
        return typeof text === "string" && text.length <= 64 && /^[ -~]+$/.test(text) && text.trim() === text;
    }));
    return device;
}

function compileMap(size, regions, overhead) {
    requireSpec(Number.isSafeInteger(size) && size > 0 && size <= 65536);
    requireSpec(Array.isArray(regions) && regions.length > 0 && regions.length <= regionLimit &&
        Reflect.ownKeys(regions).length === regions.length + 1);
    const spans = [];
    let end = 0;
    let packed = 0;
    for (let i = 0; i < regions.length; i++) {
        const region = Object.getOwnPropertyDescriptor(regions, i)?.value;
        const { offset, length, access } = fields(region, ["offset", "length", "access"]);
        requireSpec(Number.isSafeInteger(offset) && offset >= end && Number.isSafeInteger(length) &&
            length > 0 && length <= size - offset && ["read", "protected", "unknown"].includes(access));
        end = offset + length;
        if (access !== "read") continue;
        requireSpec(length + overhead <= frameLimit);
        spans.push(Object.freeze({ offset, length, packed }));
        packed += length;
    }
    requireSpec(spans.length > 0);
    return Object.freeze({ spans: Object.freeze(spans), size: packed });
}

// A stream may retain bytes from an earlier reply, even across actions.
// Check both ends so stale bytes cannot complete the next truncated payload.
// Only the in-memory label carries the tag to the fixture. No port writes.
async function requestFrame(exchange, name, length, fault) {
    const tag = crypto.getRandomValues(new Uint8Array(tagSize));
    const label = name + ":" + Array.from(tag, b => b.toString(16).padStart(2, "0")).join("");
    const frame = await exchange(label, (_, read) => read(length + tagSize), fault);
    const start = tagSize / 2;
    if (frame.length !== length + tagSize ||
        !tag.every((b, i) => frame[i < start ? i : length + i] === b)) {
        throw transportError("invalid-reply", "Unmatched simulated device reply.");
    }
    return frame.slice(start, start + length);
}

function definition(spec) {
    const { id, identity, size, regions, protocol } = fields(spec, ["id", "identity", "size", "regions", "protocol"]);
    const device = identityOf(identity);
    const { manufacturer, model, type, firmware, revision, region, variant } = device;
    requireSpec(manufacturer === "Radio Loadout Simulation" && /^RL-SIM-[0-9]{2}$/.test(model) &&
        model !== "RL-SIM-01" && typeof id === "string" && id.startsWith("fixture."));
    const { identitySize, overhead, decodeIdentity, decodeBlock } = fields(protocol,
        ["identitySize", "overhead", "decodeIdentity", "decodeBlock"]);
    requireSpec([identitySize, overhead].every(n => Number.isSafeInteger(n) && n > 0 && n <= frameLimit) &&
        typeof decodeIdentity === "function" && typeof decodeBlock === "function");
    const plan = compileMap(size, regions, overhead);

    // Only bytes, never exchange/read callbacks, cross the protocol boundary.
    // A decoder failure must not attach arbitrary upstream details to diagnostics.
    async function interpret(decode, bytes, validate) {
        try {
            return validate(await decode(bytes));
        } catch {
            throw transportError("invalid-reply", "Invalid simulated device reply.");
        }
    }

    async function block(exchange, span, fault) {
        const { offset, length } = span;
        const frame = await requestFrame(exchange, `fixture.block.${offset}.${length}`, length + overhead, fault);
        const response = await interpret(decodeBlock, frame, value => {
            const result = fields(value, ["identity", "offset", "bytes", "valid"]);
            const bytes = copyBytes(result.bytes, length);
            requireSpec(result.valid === true && result.offset === offset && bytes.length === length);
            return { identity: identityOf(result.identity), bytes };
        });
        if (identityFields.some(key => response.identity[key] !== device[key])) {
            throw transportError("identity-mismatch", "Block belongs to a different simulated device.");
        }
        return response.bytes;
    }

    return {
        metadata: {
            id, interfaceVersion: driverInterfaceVersion, manufacturer, model, type,
            targets: [{ firmware, revision, region, variant }],
            classification: "Simulation only", configuration: true,
            limitations: ["Partial inspection only", "No backup, programming or physical support"],
            operations: ["identify", "capabilities", "readConfiguration"],
        },
        async identify(exchange, fault) {
            const frame = await requestFrame(exchange, "fixture.identity", identitySize, fault);
            return interpret(decodeIdentity, frame, value => {
                const reply = fields(value, ["identity", "valid"]);
                requireSpec(reply.valid === true);
                return identityOf(reply.identity);
            });
        },
        async capabilities() {
            return { inspectionOnly: true, readableBytes: plan.size, blocks: plan.spans.length };
        },
        async readConfiguration(exchange, fault, current) {
            const bytes = new Uint8Array(plan.size);
            for (const span of plan.spans) {
                if (!current()) return;
                bytes.set(await block(exchange, span, fault), span.packed);
            }
            return { bytes, summary: { size: plan.size, spans: plan.spans, inspectionOnly: true } };
        },
    };
}

/** Compile a closed catalog. A tie invalidates the catalog before any action. */
export function createDeviceCatalog(specs) {
    requireSpec(Array.isArray(specs) && specs.length > 0 && specs.length <= 32 &&
        Reflect.ownKeys(specs).length === specs.length + 1);
    const registry = createDriverRegistry();
    const drivers = [];
    for (let i = 0; i < specs.length; i++) {
        const spec = Object.getOwnPropertyDescriptor(specs, i)?.value;
        drivers.push(registry.register(definition(spec)));
    }
    for (const { metadata } of drivers) {
        const { manufacturer, model, type, targets } = metadata;
        registry.select({ manufacturer, model, type, ...targets[0] });
    }
    return Object.freeze({ get: registry.get, select: registry.select });
}
