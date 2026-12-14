import { diagnostic } from "../helpers/byte-transport.mjs";
import { createSerialReadTransport, pickSerialPort } from "../helpers/mock-web-serial.mjs";
import { createReadSession } from "../helpers/read-only-transport.mjs";

export function capabilities(environment) {
    const secure = environment.isSecureContext === true;
    try {
        const available = typeof environment.navigator?.serial?.requestPort === "function";
        return { secure, api: available ? "Available" : "Unavailable" };
    } catch {
        return { secure, api: "Access restricted" };
    }
}

function selectionFailure(error) {
    if (error?.name === "NotFoundError") return diagnostic(error, "cancelled");
    if (error?.name === "SecurityError" || error?.name === "NotAllowedError") {
        return diagnostic(error, "permission-denied");
    }
    return diagnostic(error, "selection-failed");
}

// The injected picker is used only by select(). Each selected port gets one
// session, including across successful close/reopen cycles.
export function createConnectionController(serial, portOptions, onChange, readOptions) {
    let port = null;
    let session = null;
    let selecting = false;
    let listener = null;
    let notice = null;
    let exchanging = false;

    function snapshot() {
        const state = session?.state ?? "Closed";
        const diagnostics = session?.diagnostics;
        return {
            state, selecting, selected: Boolean(port), exchanging,
            operation: state === "Opening" ? null : notice ?? diagnostics?.operation ?? null,
            cleanup: diagnostics?.cleanup ?? null,
        };
    }

    function publish(result) {
        onChange(snapshot(), result);
    }

    function clearSelection() {
        if (selecting || listener || snapshot().state !== "Closed") return false;
        port = null;
        session = null;
        notice = null;
        return true;
    }

    async function select() {
        if (!clearSelection()) return;
        selecting = true;
        publish();
        try {
            const selected = await pickSerialPort(serial);
            if (typeof selected?.addEventListener !== "function" ||
                typeof selected.removeEventListener !== "function" || typeof selected.open !== "function" ||
                typeof selected.close !== "function") {
                throw new TypeError("The selected device lacks connection support.");
            }
            session = createReadSession(createSerialReadTransport(selected, portOptions), readOptions);
            port = selected;
        } catch (error) {
            notice = selectionFailure(error);
        } finally {
            selecting = false;
            publish();
        }
    }

    function detach() {
        port.removeEventListener("disconnect", listener);
        listener = null;
    }

    async function disconnect(unexpected = false) {
        if (!listener) return;
        detach();
        exchanging = false;
        if (unexpected) {
            notice = diagnostic(new Error("Device disconnected."), "disconnected");
        }
        const closed = session.close();
        publish();
        try {
            await closed;
        } catch {
            // The session latches the original cleanup failure for the final snapshot.
        }
        publish();
    }

    async function connect() {
        if (!session || session.state !== "Closed" || listener) return;
        notice = null;
        const onDisconnect = () => {
            if (listener === onDisconnect) void disconnect(true);
        };
        listener = onDisconnect;
        port.addEventListener("disconnect", onDisconnect);
        const opened = session.open();
        publish();
        try {
            await opened;
        } catch {
            if (listener !== onDisconnect) return;
            detach();
            publish();
            return;
        }
        if (listener === onDisconnect) publish();
    }

    // Only the simulator provides this in-memory hook. Each read, including a
    // second read after a frame header, belongs to the same connection attempt.
    async function exchange(operation, decode, fault) {
        if (session?.state !== "Open" || !listener || exchanging) return;
        const owner = listener;
        exchanging = true;
        publish();
        let value;
        try {
            port.simulate(operation, fault);
            value = await decode(operation, (length) => {
                if (owner !== listener) throw new Error("Retired simulation.");
                return session.readExactly(length);
            });
        } catch (error) {
            if (owner !== listener) return;
            notice = diagnostic(error, "response-failed");
            await disconnect();
            return;
        }
        if (owner !== listener) return;
        exchanging = false;
        publish({ operation, value });
        return value;
    }

    return {
        snapshot, select, connect, exchange,
        disconnect: () => disconnect(),
        resetSelection() { if (clearSelection()) publish(); },
    };
}
