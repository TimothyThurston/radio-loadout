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
export function createConnectionController(serial, portOptions, onChange) {
    let port = null;
    let session = null;
    let selecting = false;
    let listener = null;
    let notice = null;

    function snapshot() {
        const state = session?.state ?? "Closed";
        const diagnostics = session?.diagnostics;
        return {
            state, selecting, selected: Boolean(port),
            operation: state === "Opening" ? null : diagnostics?.operation ?? notice,
            cleanup: diagnostics?.cleanup ?? null,
        };
    }

    function publish() {
        onChange(snapshot());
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
            session = createReadSession(createSerialReadTransport(selected, portOptions));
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

    return {
        snapshot, select, connect,
        disconnect: () => disconnect(),
        resetSelection() { if (clearSelection()) publish(); },
    };
}
