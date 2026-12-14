import { capabilities, createConnectionController } from "./controller.mjs";
import { createSimulator } from "./simulator.mjs";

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
};

function render({ state, selecting, selected, operation, cleanup }) {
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
    if (operation) errors.push(messages[operation.code] ?? "The simulated operation failed.");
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
const controller = createConnectionController(simulator, { baudRate: 12345 }, render);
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
