import { transportError } from "../helpers/byte-transport.mjs";
import { capabilities, identity, imageSize, summarizeMemory, verifyIdentity } from "./virtual-radio.mjs";

// Local function calls trigger simulated replies. Only the response crosses
// the injected readable stream. There is deliberately no outbound byte path.
const operations = Object.freeze({ identify: 1, capabilities: 2, memory: 3, status: 4, reset: 5 });
const headerSize = 4;

function response(device, operation, fault) {
    let value;
    switch (operation) {
        case "identify":
            value = { ...device.identity };
            if (fault === "invalid-identity") value.model = "RL-MISMATCH";
            if (fault === "unsupported-firmware") value.firmware = "SIM-99";
            break;
        case "capabilities": value = device.capabilities; break;
        case "memory":
            value = device.snapshot();
            if (fault === "invalid-integrity") value[imageSize - 1] ^= 1;
            break;
        case "status": value = device.status(); break;
        case "reset": value = device.reset(); break;
        default: throw new RangeError("Unknown simulated operation.");
    }
    const body = value instanceof Uint8Array ? value : new TextEncoder().encode(JSON.stringify(value));
    const frame = new Uint8Array(headerSize + body.length);
    frame.set([0x53, operations[operation], body.length & 255, body.length >> 8]);
    frame.set(body, headerSize);
    if (fault === "malformed") frame[0] = 0;
    return frame;
}

export function createRadioStream(device, unplug) {
    let stream;
    let release = null;
    const readable = new ReadableStream({ start(controller) { stream = controller; } });

    function request(operation, fault) {
        if (fault === "missing") return;
        const frame = response(device, operation, fault);
        switch (fault) {
            case "delayed":
                release = () => stream.enqueue(frame);
                break;
            case "disconnect":
                stream.enqueue(frame.slice(0, 2));
                queueMicrotask(unplug);
                break;
            case "truncated":
                stream.enqueue(frame.slice(0, -1));
                stream.close();
                break;
            case "fragmented":
                stream.enqueue(frame.slice(0, 2));
                stream.enqueue(frame.slice(2, 9));
                stream.enqueue(frame.slice(9));
                break;
            default: stream.enqueue(frame);
        }
    }

    return {
        readable, request,
        release() {
            release?.();
            release = null;
        },
        retire() { release = null; },
    };
}

function malformed() {
    return transportError("malformed", "Invalid simulated response.");
}

export async function readRadioResponse(operation, readExactly) {
    if (!Object.hasOwn(operations, operation)) throw malformed();
    const header = await readExactly(headerSize);
    const size = header[2] | (header[3] << 8);
    if (header[0] !== 0x53 || header[1] !== operations[operation] ||
        !size || (operation === "memory" ? size !== imageSize : size > 512)) throw malformed();
    const bytes = await readExactly(size);
    if (operation === "memory") return { ...summarizeMemory(bytes), bytes };

    let value;
    try {
        value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
        throw malformed();
    }
    // The lab merges results across requests. Reject fields belonging to other replies.
    const fieldCount = operation === "identify" ? Object.keys(identity).length : 2;
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).length !== fieldCount) throw malformed();
    if (operation === "identify") {
        verifyIdentity(value);
    } else if (operation === "capabilities") {
        if (value?.capacity !== capabilities.capacity || !Array.isArray(value.modes) ||
            value.modes.length !== capabilities.modes.length ||
            !capabilities.modes.every((mode, index) => mode === value.modes[index])) throw malformed();
    } else if (typeof value?.original !== "boolean" || typeof value.integrity !== "boolean" ||
        (operation === "reset" && (!value.original || !value.integrity))) {
        throw malformed();
    }
    return value;
}
