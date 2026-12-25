import { createImageWorkspace } from "./device-image.mjs";
import { createConfigurationPanel } from "./configuration-panel.mjs";
import { createEncodingPanel } from "./encoding-panel.mjs";

const element = (id) => document.getElementById(id);

function download(bytes) {
    const link = document.createElement("a");
    link.download = "radio-loadout-original.rlimage";
    link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    try {
        link.click();
    } finally {
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
}

function details(status) {
    const list = element("image-details");
    if (!status) return list.replaceChildren();
    const { metadata, originalDigest, source, changed } = status;
    const rows = [
        ["Source", source === "capture" ? "Simulated capture" : "Imported backup"],
        ["Driver", metadata.driver + " · interface v" + metadata.interfaceVersion],
        ["Target", metadata.manufacturer + " · " + metadata.model],
        ["Firmware / revision", metadata.firmware + " / " + metadata.revision],
        ["Captured", metadata.capturedAt],
        ["Configuration", metadata.length + " bytes · format v" + metadata.imageVersion],
        ["Model integrity", "Passed"],
        ["Original SHA-256", originalDigest],
        ["Working copy", changed ? "Modified" : "Matches original"],
        ["Changed bytes", changed],
    ];
    fillList(list, rows);
}

function fillList(list, rows) {
    list.replaceChildren();
    for (const [label, value] of rows) {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value;
        row.append(term, description);
        list.append(row);
    }
}

export function createImagePanel(controller, registry, driverId) {
    const workspace = createImageWorkspace(registry);
    const configuration = createConfigurationPanel(workspace, fillList);
    const encoding = createEncodingPanel(workspace, registry, render);
    const picker = element("import-image");
    let ready = false;

    function render(message, warning = false) {
        configuration.update();
        encoding.update();
        const { status, pending } = workspace;
        element("capture").disabled = !ready || Boolean(pending);
        picker.disabled = Boolean(pending) && pending !== "import";
        element("export-image").disabled = element("compare").disabled = !status || Boolean(pending);
        element("reset-working").disabled = !status || picker.disabled;
        element("clear-images").disabled = !status && !pending;
        if (message === undefined) return;
        element("image-status").textContent = status ? "Original preserved offline" : "No preserved image";
        element("image-message").textContent = message;
        element("image-message").classList.toggle("warning", warning);
        details(status);
    }

    async function perform(task, success, cancelled = "Replacement cancelled.") {
        render("Validating image…");
        try {
            const result = await task;
            if (result === false) render(cancelled);
            else if (result !== undefined) render(success(result));
        } catch (error) {
            const explanation = {
                "identity-mismatch": "Backup target does not match its driver.",
                "unsupported-firmware": "Unsupported backup firmware.",
            }[error?.code];
            render(explanation ?? error?.message ?? "Image operation failed.", true);
        }
    }

    function confirm({ action, original, candidate, approve }) {
        function describe({ metadata, originalDigest, source }) {
            return [source, metadata.model, metadata.firmware, metadata.revision, metadata.capturedAt,
                "SHA-256 " + originalDigest].join(" · ");
        }
        const prompt = action === "clear" ? "Clear the preserved original and working copy?" :
            action === "reset" ? "Discard working changes and reset to the preserved original?" :
                "Replace the preserved original and its working copy?";
        const lines = [prompt, "Current " + describe(original), "Changed bytes " + original.changed];
        if (candidate) lines.push("Replacement " + describe(candidate));
        if (window.confirm(lines.join("\n\n"))) return approve();
    }

    element("capture").onclick = () => {
        const fault = element("delivery").value;
        return perform(workspace.capture(controller, driverId, { fault, confirm }),
            () => "Captured and verified the simulated configuration.");
    };
    picker.onchange = () => {
        const file = picker.files[0];
        picker.value = "";
        if (!file) return;
        return perform(workspace.importFile(file, { confirm }),
            () => "Backup verified offline. No device identity was established by import.");
    };
    element("export-image").onclick = () => perform(workspace.exportBackup(), (bytes) => {
        download(bytes);
        return "Original backup download initiated.";
    });
    element("compare").onclick = () => perform(workspace.compare(), ({ changed, rangeCount }) =>
        changed + " changed bytes across " + rangeCount + " ranges.");
    element("reset-working").onclick = () => perform(workspace.reset({ confirm }),
        () => "Working copy reset from the preserved original.", "Reset cancelled.");
    element("clear-images").onclick = () => perform(workspace.clear({ confirm }),
        () => "Image workspace cleared.", "Clearing cancelled.");

    render("Connect a virtual radio to capture, or import a backup offline.");
    return {
        update(connected, exchanging) {
            ready = connected && !exchanging;
            if (!connected && workspace.pending === "capture") {
                workspace.cancelPending();
                render("Capture interrupted. Check the connection diagnostics.", true);
            } else {
                render();
            }
        },
    };
}
