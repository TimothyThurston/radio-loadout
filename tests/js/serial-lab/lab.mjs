import { capabilities, createConnectionController } from "./controller.mjs";
import { createSimulator, resetSimulation } from "./simulator.mjs";
import { labDriver, labRegistry } from "./lab-drivers.mjs";
import { createImagePanel } from "./image-panel.mjs";

const element = (id) => document.getElementById(id);
const simulator = createSimulator();
const browser = capabilities(window);
element("secure").textContent = browser.secure ? "Yes" : "No";
element("api").textContent = browser.api;

const messages = {
    cancelled: "Selection cancelled. Choose a device to continue.",
    "permission-denied": "Permission denied. Select a different simulation scenario.",
    unavailable: "The simulated device is unavailable.",
    "open-failed": "The simulated device could not open.",
    disconnected: "The simulated device disconnected unexpectedly.",
    timeout: "The simulated reply timed out. Reconnect to try again.",
    malformed: "The simulated reply was malformed. Reconnect to try again.",
    "invalid-image": "The simulated radio returned an invalid configuration. Reconnect to try again.",
    "invalid-integrity": "The simulated configuration failed its integrity check.",
    "invalid-identity": "The simulated device identity did not match.",
    "unsupported-firmware": "The simulated firmware is unsupported.",
    "identity-mismatch": "The simulated device does not match the selected driver.",
};

const fields = {
    manufacturer: "Manufacturer", model: "Model", firmware: "Firmware",
    revision: "Hardware revision", type: "Device type", capacity: "Channel capacity",
    modes: "Supported modes", populated: "Populated channels", size: "Configuration bytes",
    integrity: "Integrity",
};
const results = new Map();

const operationNames = {
    identify: "identification", capabilities: "capability discovery", status: "status",
    readConfiguration: "configuration reading", decodeConfiguration: "decoding",
    encodeConfiguration: "encoding", program: "programming", verifyReadback: "readback verification",
    recover: "recovery", liveControl: "live control",
};

function renderRadio(state, exchanging, verifiedIdentity, result) {
    if (state !== "Open" || simulator.scenario !== "radio") {
        results.clear();
        element("radio")?.remove();
        return;
    }
    if (!element("radio")) {
        const template = element("radio-template");
        template.after(template.content.cloneNode(true));
        const { model, interfaceVersion, classification, operations } = labDriver.metadata;
        const names = (list) => list.map((key) => operationNames[key]).join(", ");
        element("driver").textContent = `Selected driver: ${model} · Interface v${interfaceVersion} · ${classification}`;
        const offline = (labDriver.image?.decode ? " Offline image decoding available." : "") +
            (labDriver.image?.encode ? " Offline working-copy encoding available." : "");
        element("supported").textContent = `Driver supports ${names(operations)}.${offline}`;
        element("unsupported").textContent = `Unsupported on device: ${names(labDriver.unsupported)}.`;
        for (const button of element("requests").children) {
            const action = button.dataset.operation;
            button.onclick = () => {
                const fault = element("delivery").value;
                return action === "reset" ? resetSimulation(controller, fault) : labDriver.execute(controller, action, fault);
            };
        }
        element("release").onclick = () => simulator.releaseResponse();
    }
    element("identity").textContent = verifiedIdentity ? "Device identity verified" : "Device identity unverified";
    if (result?.operation === "reset") {
        results.clear();
        element("results").replaceChildren();
        element("delivery").value = "normal";
    }
    element("delivery").disabled = exchanging;
    for (const button of element("requests").children) {
        const action = button.dataset.operation;
        button.disabled = exchanging || (action !== "reset" && !labDriver.metadata.operations.includes(action));
    }
    element("release").hidden = !exchanging || element("delivery").value !== "delayed";
    const progress = element("progress");
    progress.textContent = exchanging ? "Waiting for a simulated reply (30-second deadline)…" : "";
    if (!result) return;
    if (result.operation === "reset") {
        progress.textContent = "Original simulated configuration restored and verified.";
        return;
    }
    const data = result.operation === "readConfiguration" ? result.value.summary : result.value;
    for (const [key, value] of Object.entries(data)) {
        // New drivers can report additional scalar capabilities without UI code.
        const known = Object.hasOwn(fields, key);
        if (!known && (result.operation !== "capabilities" || typeof value === "object")) continue;
        const label = known ? fields[key] : key;
        results.set(label, Array.isArray(value) ? value.join(", ") : String(value));
    }
    element("results").replaceChildren();
    for (const [label, value] of results) {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value;
        row.append(term, description);
        element("results").append(row);
    }
}

function render({ state, selecting, selected, operation, cleanup, exchanging, verifiedIdentity }, result) {
    renderRadio(state, exchanging, verifiedIdentity, result);
    images.update(state === "Open" && simulator.scenario === "radio", exchanging);
    const idle = state === "Closed" && !selecting;
    element("state").textContent = state;
    element("state").dataset.state = state;
    element("selection").textContent = selecting ? "Selecting…" :
        selected ? "Simulated device selected" : "No device selected";
    element("scenario").disabled = !idle;
    element("pick").disabled = !idle;
    element("connect").disabled = !idle || !selected;
    element("disconnect").disabled = state !== "Open" && state !== "Opening";
    element("unplug").disabled = state !== "Open";
    element("pick").className = selected ? "button button-secondary" : "button button-primary";
    element("connect").className = selected && idle ? "button button-primary" : "button button-secondary";
    element("finish").hidden = simulator.scenario !== "delayed" ||
        (state !== "Opening" && state !== "Closing");
    const errors = [];
    if (operation && operation.code !== "closed") {
        errors.push(messages[operation.code] ?? "The simulated operation failed.");
    }
    if (cleanup) errors.push("Cleanup failed. This session is blocked. Reload to start a new simulation.");
    element("errors").textContent = errors.join(" ");

    const history = element("history");
    if (history.lastElementChild?.textContent !== state) {
        const entry = document.createElement("li");
        entry.textContent = state;
        history.append(entry);
        if (history.children.length > 8) history.firstElementChild.remove();
    }
}

// Arbitrary fixture value for the simulator. Native capabilities are informational only.
const controller = createConnectionController(simulator, { baudRate: 12345 }, render, { timeoutMs: 30_000 });
const images = createImagePanel(controller, labRegistry, labDriver.metadata.id);
element("scenario").onchange = (event) => {
    simulator.scenario = event.target.value;
    controller.resetSelection();
};
element("pick").onclick = controller.select;
element("connect").onclick = controller.connect;
element("disconnect").onclick = controller.disconnect;
element("unplug").onclick = () => simulator.unplug();
element("finish").onclick = () => simulator.finishOpen();
render(controller.snapshot());
