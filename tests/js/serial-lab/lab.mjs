import { capabilities, createConnectionController } from "./controller.mjs";
import { createSimulator } from "./simulator.mjs";
import { readRadioResponse } from "./radio-link.mjs";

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
};

const fields = {
    manufacturer: "Manufacturer", model: "Model", firmware: "Firmware",
    revision: "Hardware revision", type: "Device type", capacity: "Channel capacity",
    modes: "Supported modes", populated: "Populated channels", size: "Configuration bytes",
    integrity: "Integrity",
};
const results = new Map();

function renderRadio(state, exchanging, result) {
    if (state !== "Open" || simulator.scenario !== "radio") {
        results.clear();
        element("radio")?.remove();
        return;
    }
    if (!element("radio")) {
        const template = element("radio-template");
        template.after(template.content.cloneNode(true));
        for (const button of element("requests").children) {
            button.onclick = () => controller.exchange(button.dataset.operation, readRadioResponse, element("delivery").value);
        }
        element("release").onclick = () => simulator.releaseResponse();
    }
    if (result?.operation === "reset") {
        results.clear();
        element("results").replaceChildren();
        element("delivery").value = "normal";
    }
    element("delivery").disabled = exchanging;
    for (const button of element("requests").children) button.disabled = exchanging;
    element("release").hidden = !exchanging || element("delivery").value !== "delayed";
    const progress = element("progress");
    progress.textContent = exchanging ? "Waiting for a simulated reply (30-second deadline)…" : "";
    if (!result) return;
    if (result.operation === "reset") {
        progress.textContent = "Original simulated configuration restored and verified.";
        return;
    }
    for (const [key, label] of Object.entries(fields)) {
        if (!Object.hasOwn(result.value, key)) continue;
        const value = result.value[key];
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

function render({ state, selecting, selected, operation, cleanup, exchanging }, result) {
    renderRadio(state, exchanging, result);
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
