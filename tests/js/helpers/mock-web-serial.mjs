import { createByteTransport, transportError } from "./byte-transport.mjs";

// Selection belongs to the explicit caller action, independently of port cleanup.
export async function pickSerialPort(serial, pickerOptions) {
    if (typeof serial?.requestPort !== "function") {
        throw transportError("picker-unavailable", "Serial port selection is unavailable.");
    }
    return serial.requestPort(pickerOptions);
}

// Prototype for an injected, already-selected port. Only the readable side is used.
export function createSerialReadTransport(port, portOptions) {
    if (portOptions === null || typeof portOptions !== "object") {
        throw transportError("invalid-options", "Explicit port options are required.", TypeError);
    }
    return createByteTransport(async () => {
        await port.open(portOptions);
        let reader;
        return {
            setup() {
                const readable = port.readable;
                if (typeof readable?.getReader !== "function") {
                    throw transportError("unreadable", "The opened port has no readable stream.");
                }
                reader = readable.getReader();
            },
            async read() {
                const { done, value } = await reader.read();
                if (done) return null;
                if (value === null) throw transportError("invalid-chunk", "Unexpected null stream value.", TypeError);
                return value;
            },
            async close(readPending) {
                let failure;
                try {
                    if (readPending) await reader.cancel();
                } catch (error) {
                    failure = { error };
                }
                try {
                    // Port close requires the reader lock to be released.
                    reader?.releaseLock();
                    await port.close();
                } catch (error) {
                    failure ??= { error };
                }
                if (failure) throw failure.error;
            },
        };
    });
}
