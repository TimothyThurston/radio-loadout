// Selection belongs to the explicit caller action, independently of port cleanup.
export async function pickSerialPort(serial, pickerOptions) {
    if (typeof serial?.requestPort !== "function") {
        throw new Error("Serial port selection is unavailable.");
    }
    return serial.requestPort(pickerOptions);
}

// Prototype for an injected, already-selected port. Only the readable side is used.
export function createSerialReadTransport(port, portOptions) {
    if (portOptions === null || typeof portOptions !== "object") {
        throw new TypeError("Explicit port options are required.");
    }
    let active = false;
    let cleanupFailure = null;

    async function cleanup(reader, readPending) {
        try {
            if (readPending) await reader.cancel();
        } catch (error) {
            cleanupFailure = { error };
        }
        try {
            // Port close requires the reader lock to be released.
            reader?.releaseLock();
            await port.close();
        } catch (error) {
            cleanupFailure ??= { error };
        }
        active = false;
        if (cleanupFailure) throw cleanupFailure.error;
    }

    async function open() {
        if (cleanupFailure) throw cleanupFailure.error;
        if (active) throw new Error("The port is already open or changing state.");
        active = true;
        try {
            await port.open(portOptions);
        } catch (error) {
            active = false;
            throw error;
        }

        let reader;
        try {
            const readable = port.readable;
            if (typeof readable?.getReader !== "function") {
                throw new Error("The opened port has no readable stream.");
            }
            reader = readable.getReader();
        } catch (error) {
            await cleanup(null, false);
            throw error;
        }

        let readPending = false;
        let closing = null;
        return {
            async read() {
                if (closing) throw new Error("The port handle is closing or closed.");
                if (readPending) throw new Error("A port read is already pending.");
                readPending = true;
                try {
                    const { done, value } = await reader.read();
                    if (done) return null;
                    if (!(value instanceof Uint8Array)) {
                        throw new TypeError("The port stream did not return a byte chunk.");
                    }
                    return value;
                } finally {
                    readPending = false;
                }
            },
            close() {
                closing ??= Promise.resolve().then(() => cleanup(reader, readPending));
                return closing;
            },
        };
    }

    return { open };
}
