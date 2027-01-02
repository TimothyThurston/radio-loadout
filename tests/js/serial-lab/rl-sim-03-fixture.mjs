// Fictional in-memory peer. Keep the responder independent of the driver,
// its addressing policy and its decoder so a disagreement can fail a test.
import { transportError } from "../helpers/byte-transport.mjs";

function deny() {
    throw transportError("unsupported-request", "Unsupported test tile request.");
}

function createResponder(variant) {
    if (variant !== "Elm" && variant !== "Ash") deny();
    const elm = variant === "Elm";
    const seed = elm ? 17 : 75;
    const memory = new Uint8Array(512).fill(254);
    const allowed = new Map([
        ["fixture.identity", [0, 0]],
        ["fixture.block.4.8", [4, 8]],
        elm ? ["fixture.block.260.16", [260, 16]] : ["fixture.block.276.16", [276, 16]],
        ["fixture.block.504.8", [504, 8]],
    ]);
    for (const [offset, size] of allowed.values()) {
        for (let i = offset; i < offset + size; i++) memory[i] = (7 * i + 13 * (i >> 8) + seed) % 251;
    }

    return label => {
        if (typeof label !== "string" || label.length > 96) deny();
        const split = label.indexOf(":");
        const name = label.slice(0, split);
        const token = label.slice(split + 1);
        if (!allowed.has(name) || !/^[0-9a-f]{64}$/.test(token)) deny();
        const tag = Uint8Array.from(token.match(/../g), pair => parseInt(pair, 16));
        const [offset, size] = allowed.get(name);
        const body = [82, 51, 1, size ? 66 : 73, 1, 1, 76, elm ? 69 : 65,
            offset >> 8, offset & 255, size, ...memory.subarray(offset, offset + size)];
        const sum = body.reduce((total, b) => total + b, 0);
        const check = body.reduce((total, b, i) => total + b * (body.length - i), 0);
        const frame = Uint8Array.from([...tag.subarray(0, 16), ...body, sum, check, ...tag.subarray(16)]);
        return { name, frame };
    };
}

// A test can fragment, delay, drop or corrupt a reply. No delivery callback
// receives the backing memory. Retired callbacks cannot touch the next open.
export function createSim03Picker(variant, deliver = ({ frame, enqueue }) => enqueue(frame)) {
    const respond = createResponder(variant);
    return Object.freeze({
        async requestPort() {
            let stream;
            const port = Object.assign(new EventTarget(), {
                async open() {
                    if (stream) deny();
                    this.readable = new ReadableStream({ start(controller) { stream = controller; } });
                },
                simulate(label) {
                    const owner = stream;
                    if (!owner) deny();
                    deliver({
                        ...respond(label),
                        enqueue(bytes) { if (owner === stream) owner.enqueue(bytes); },
                        end() { if (owner === stream) owner.close(); },
                        unplug() { if (owner === stream) port.dispatchEvent(new Event("disconnect")); },
                    });
                },
                close() {
                    stream = null;
                    this.readable = null;
                },
            });
            return port;
        },
    });
}
