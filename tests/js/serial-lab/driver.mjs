import { transportError } from "../helpers/byte-transport.mjs";
import { decodeImage } from "./configuration-decoder.mjs";
import { encodeImage } from "./configuration-encoder.mjs";

export const driverInterfaceVersion = 1;
const implemented = ["identify", "capabilities", "readConfiguration", "status"];
const operations = [...implemented, "decodeConfiguration", "encodeConfiguration",
    "program", "verifyReadback", "recover", "liveControl"];

/**
 * @typedef {{firmware: string, revision: string, region?: string, variant?: string}} Target
 * @typedef {Target & {manufacturer: string, model: string, type?: string}} Device
 * @typedef {"identify"|"capabilities"|"readConfiguration"|"status"|"decodeConfiguration"|
 * "encodeConfiguration"|"program"|"verifyReadback"|"recover"|"liveControl"} Operation
 * @typedef {Object} DriverMetadata
 * @property {string} id Stable local identifier.
 * @property {number} interfaceVersion Independent of firmware and image format.
 * @property {string} manufacturer
 * @property {string} model
 * @property {string} [type]
 * @property {Target[]} targets Exact tuples, never a cross product.
 * @property {string} classification
 * @property {string[]} limitations
 * @property {boolean} configuration Whether the target has configuration.
 * @property {Operation[]} operations Supported driver actions only.
 *
 * @typedef {(length: number) => Promise<Uint8Array>} ReadExactly
 * @typedef {(name: string, decode: (name: string, read: ReadExactly) => Promise<unknown>,
 *   fault?: string) => Promise<unknown>} Exchange One simulator reply, scoped to the action.
 * @typedef {{bytes: Uint8Array, summary: Record<string, unknown>}} Configuration
 * @typedef {Object} DriverDefinition
 * @property {DriverMetadata} metadata
 * @property {(exchange: Exchange, fault: string|undefined, requested: Operation) => Promise<Device>} identify
 * @property {(exchange: Exchange, fault?: string) => Promise<Record<string, unknown>>} capabilities
 * @property {(exchange: Exchange, fault: string|undefined, current: () => boolean) => Promise<Configuration>} [readConfiguration]
 * @property {{version: number, validate: (bytes: Uint8Array, target: Device) => boolean|Promise<boolean>,
 *   decode?: import("./configuration-decoder.mjs").Codec,
 *   encoding?: import("./configuration-encoder.mjs").Encoding}} [image]
 * Optional offline format. Validation must succeed locally with an explicit true.
 * @property {(exchange: Exchange, fault?: string) => Promise<Record<string, unknown>>} [status]
 */

function record(value) {
    return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

function text(value) {
    return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function requireDefinition(condition) {
    if (!condition) throw transportError("invalid-driver", "Invalid local driver definition.");
}

function strings(values) {
    requireDefinition(Array.isArray(values));
    const copy = [...values];
    requireDefinition(copy.length && copy.every(text) && new Set(copy).size === copy.length);
    return Object.freeze(copy);
}

function copyMetadata(source) {
    requireDefinition(record(source));
    const keys = ["id", "interfaceVersion", "manufacturer", "model", "type", "targets",
        "classification", "configuration", "limitations", "operations"];
    requireDefinition(Object.keys(source).every((key) => keys.includes(key)));
    const { id, interfaceVersion, manufacturer, model, type, targets, classification,
        configuration, limitations, operations: supported } = source;
    requireDefinition(text(id) && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id) &&
        interfaceVersion === driverInterfaceVersion && text(manufacturer) && text(model) &&
        (type === undefined || text(type)) && classification === "Simulation only" &&
        typeof configuration === "boolean" && Array.isArray(targets));
    const exact = [...targets].map((target) => {
        requireDefinition(record(target) &&
            Object.keys(target).every((key) => ["firmware", "revision", "region", "variant"].includes(key)));
        const { firmware, revision, region } = target;
        requireDefinition(text(firmware) && text(revision) && (region === undefined || text(region)));
        if (!Object.hasOwn(target, "variant")) return Object.freeze({ firmware, revision, region });
        const variant = target.variant;
        requireDefinition(text(variant));
        return Object.freeze({ firmware, revision, region, variant });
    });
    requireDefinition(exact.length);
    return Object.freeze({ id, interfaceVersion, manufacturer, model, type, classification, configuration,
        targets: Object.freeze(exact), limitations: strings(limitations), operations: strings(supported) });
}

// Every candidate and target tuple must see the same supplied evidence.
function evidence(device) {
    const { manufacturer, model, type, firmware, revision, region } = device ?? {};
    const fields = { manufacturer, model, type, firmware, revision, region };
    if (device && Object.hasOwn(device, "variant")) fields.variant = device.variant;
    return fields;
}

// The same comparison serves registry selection and the mandatory connected-device check.
function mismatch(metadata, device) {
    if (device?.manufacturer !== metadata.manufacturer || device.model !== metadata.model ||
        (metadata.type !== undefined && device.type !== metadata.type)) return "identity-mismatch";
    const firmware = metadata.targets.filter((target) => target.firmware === device.firmware);
    if (!firmware.length) return "unsupported-firmware";
    if (!firmware.some((target) => target.revision === device.revision && target.region === device.region &&
        Object.hasOwn(target, "variant") === Object.hasOwn(device, "variant") && target.variant === device.variant)) {
        return "identity-mismatch";
    }
    return null;
}

// Driver replies contain data records, arrays, scalars and byte views. Copy
// shared subobjects once per reply, without invoking array iterators or methods.
function copyData(value, copies = new Map()) {
    if (value === null || ["string", "number", "boolean", "undefined"].includes(typeof value)) return value;
    if (copies.has(value)) return copies.get(value);
    if (value instanceof Uint8Array && ArrayBuffer.isView(value)) {
        const bytes = new Uint8Array(value);
        copies.set(value, bytes);
        return bytes;
    }
    if (!record(value) && !Array.isArray(value)) throw transportError("malformed", "Unsupported response data.");
    const copy = Array.isArray(value) ? new Array(value.length) : {};
    copies.set(value, copy);
    for (const [key, field] of Object.entries(value)) {
        Object.defineProperty(copy, key, {
            value: copyData(field, copies), writable: true, configurable: true, enumerable: true,
        });
    }
    return copy;
}

function configurationSnapshot(response) {
    try {
        if (!record(response)) throw new TypeError("Expected a configuration response.");
        const { bytes, summary } = response;
        if (!(bytes instanceof Uint8Array) || !ArrayBuffer.isView(bytes) || !record(summary)) {
            throw new TypeError("Expected image bytes and a summary.");
        }
        // The typed-array constructor copies just the view, even if the source
        // overrides its iterator, slice method or length property.
        const image = new Uint8Array(bytes);
        const hasSize = Object.hasOwn(summary, "size");
        const details = copyData(summary);
        if (!image.length || (hasSize && details.size !== image.length)) {
            throw new RangeError("Empty image or inconsistent summary size.");
        }
        return { bytes: image, summary: details };
    } catch (cause) {
        throw Object.assign(transportError("invalid-image", "Invalid configuration response."), { cause });
    }
}

/** @param {DriverDefinition} definition */
function defineDriver(definition) {
    requireDefinition(record(definition));
    const metadata = copyMetadata(definition.metadata);
    const supported = metadata.operations;
    requireDefinition(supported.includes("identify") && supported.includes("capabilities") &&
        (metadata.configuration || !supported.includes("readConfiguration")) &&
        Object.keys(definition).every((key) => key === "metadata" || key === "image" || supported.includes(key)));
    const format = definition.image;
    let image;
    if (format !== undefined) {
        // Backup v1 has no variant field. Never erase a required part of identity.
        requireDefinition(metadata.targets.every(target => !Object.hasOwn(target, "variant")));
        requireDefinition(record(format) && supported.includes("readConfiguration") &&
            Object.keys(format).every((key) => ["version", "validate", "decode", "encoding"].includes(key)));
        const hasDecoder = Object.hasOwn(format, "decode");
        const hasEncoder = Object.hasOwn(format, "encoding");
        const { version, validate } = format;
        const decode = hasDecoder ? format.decode : undefined;
        requireDefinition(Number.isSafeInteger(version) && version > 0 && typeof validate === "function" &&
            (!hasDecoder || typeof decode === "function"));
        image = { version, validate, decode: decode && ((input) => decodeImage(driver, decode, input)) };
        if (hasEncoder) {
            const policy = format.encoding;
            requireDefinition(hasDecoder && record(policy) && Object.hasOwn(policy, "plan") &&
                Object.hasOwn(policy, "write") && Reflect.ownKeys(policy).length === 2);
            const { plan, write } = policy;
            requireDefinition(typeof plan === "function" && typeof write === "function");
            const encoding = Object.freeze({ plan, write });
            // Copying a validation/decoding definition must never implicitly grant encoding.
            Object.defineProperty(image, "encode", {
                value: (input, changes) => encodeImage(driver, encoding, input, changes),
            });
        }
        Object.freeze(image);
    }
    const handlers = new Map();
    for (const name of supported) {
        requireDefinition(implemented.includes(name));
        const handler = definition[name];
        requireDefinition(typeof handler === "function");
        handlers.set(name, handler);
    }

    /** @param {Device} device Check supplied evidence without opening or probing a connection. */
    function verifyCompatibility(device) {
        const code = mismatch(metadata, evidence(device));
        if (code) throw transportError(code, "The connected device does not match the selected driver.");
        return true;
    }

    /**
     * @param {ReturnType<typeof import("./controller.mjs").createConnectionController>} controller
     * @param {Operation} operation Reserved operations reject before controller access.
     * @param {string} [fault] Local simulation scenario for the requested reply.
     * @param {{signal: AbortSignal, prepare: (identity: Device, bytes: Uint8Array,
     *   current: () => boolean, read: Readonly<{identity: Device, simulated: boolean}>) => Promise<boolean>}}
     *   [capture] Optional verified read preparation.
     * @returns {Promise<Device|Configuration|Record<string, unknown>|undefined>}
     * Undefined means no result was published. The controller owns I/O diagnostics.
     */
    async function execute(controller, operation, fault, capture) {
        const handler = handlers.get(operation);
        if (!handler) throw transportError("unsupported-operation", "Unsupported driver operation.");
        const options = operation === "readConfiguration" && capture ? {
            signal: capture.signal,
            prepare: ({ identity, value }, current, read) =>
                capture.prepare(identity, value.bytes.slice(), current, read),
        } : undefined;
        return controller.run(operation, async (exchange, current) => {
            const device = await handlers.get("identify")(exchange, fault, operation);
            if (!current()) return;
            if (!record(device)) throw transportError("malformed", "Invalid identity response.");
            // A hidden or disappearing identity field must never turn into
            // apparent absence when copying enumerable reply data for v1.
            const supplied = Object.getOwnPropertyNames(device);
            const identity = Object.freeze(copyData(device));
            if (supplied.some(key => !Object.hasOwn(identity, key))) {
                throw transportError("identity-mismatch", "Incomplete identity snapshot.");
            }
            verifyCompatibility(identity);
            if (operation === "identify") return { identity, value: identity };
            if (operation === "readConfiguration") {
                const response = await handler(exchange, fault, current);
                if (!current()) return;
                return { identity, value: configurationSnapshot(response) };
            }
            const value = await handler(exchange, fault);
            if (!record(value)) throw transportError("malformed", "Invalid driver response.");
            return { identity, value: copyData(value) };
        }, options);
    }

    const driver = Object.freeze({ metadata, image, verifyCompatibility, execute,
        unsupported: Object.freeze(operations.filter((name) => !handlers.has(name))) });
    return driver;
}

export function createDriverRegistry() {
    const drivers = new Map();
    return Object.freeze({
        /** @param {DriverDefinition} definition */
        register(definition) {
            const driver = defineDriver(definition);
            const { id } = driver.metadata;
            if (drivers.has(id)) throw transportError("duplicate-driver", "Duplicate local driver ID.");
            drivers.set(id, driver);
            return driver;
        },
        get(id) {
            if (!drivers.has(id)) throw transportError("unknown-driver", "Unknown local driver.");
            return drivers.get(id);
        },
        /** @param {Device} device Select a candidate from supplied metadata only. */
        select(input) {
            const device = evidence(input);
            const candidates = [...drivers.values()].filter(({ metadata }) =>
                metadata.manufacturer === device?.manufacturer && metadata.model === device.model);
            if (!candidates.length) throw transportError("unsupported-device", "No driver for this target.");
            const matches = candidates.filter(({ metadata }) => !mismatch(metadata, device));
            if (matches.length > 1) throw transportError("ambiguous-driver", "Multiple drivers match this target.");
            if (!matches.length) {
                const firmware = candidates.some(({ metadata }) =>
                    metadata.targets.some((target) => target.firmware === device.firmware));
                throw transportError(firmware ? "identity-mismatch" : "unsupported-firmware",
                    "No exact driver match.");
            }
            return matches[0];
        },
    });
}
