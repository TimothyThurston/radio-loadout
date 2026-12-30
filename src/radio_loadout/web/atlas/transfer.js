/* A send is a snapshot. Any subsequent edits in Atlas need another review. */
(() => {
    "use strict";
    const status = $("transferStatus");
    let link, pending;
    function message(text) {
        status.hidden = false;
        $("transferText").textContent = text;
    }
    $("transferDismiss").onclick = () => { status.hidden = true; };
    function resetLink() {
        link?.bus.close();
        link = null;
    }
    function send(source, draft, device = null) {
        if (pending) {
            message("A transfer is pending. Switch to Builder to finish or cancel the review.");
            return;
        }
        try {
            atlasValidator.validate(draft);
            if (!link) link = AtlasBridge.connect();
            const id = crypto.randomUUID();
            const offer = { type: "offer", id, source, draft,
                limits: device && { capacity: device.capacity, free: device.free } };
            const { bus, fragment } = link;
            function timeout() {
                pending = null;
                resetLink();
                message("Builder did not respond. Allow new tabs and send again, or reopen Atlas from your Builder.");
            }
            const timer = setTimeout(timeout, 20000);
            pending = id;
            bus.onmessage = ({ data }) => {
                if (pending !== id) return;
                if (data?.type === "ready") {
                    link.paired = true;
                    bus.postMessage(offer);
                    return;
                }
                if (data?.id !== id) return;
                clearTimeout(timer);
                if (data.type === "review") {
                    message("Preview ready in Builder. Switch to the Builder tab to confirm or cancel.");
                    return;
                }
                pending = null;
                if (data.type === "added") message("Builder added " + data.count + " receive-only channels.");
                else if (data.type === "busy") message("Finish the open review in Builder, then send again.");
                else if (data.type === "closed") {
                    resetLink();
                    message("Builder closed. Send again to open a new review.");
                } else message("Review closed. No channels were added.");
            };
            message("Connecting to Builder…");
            if (link.paired) bus.postMessage(offer);
            else window.open("/builder" + fragment, "_blank", "noopener,noreferrer");
        } catch (error) {
            message("Transfer unavailable. " + error.message + " You can still download a route as JSON.");
        }
    }

    function sendSites(chosen) {
        if (chosen.some(site => site.mode === "DMR")) {
            message("DMR planning records cannot be sent to Builder. Remove them from the selection first.");
            return;
        }
        const channels = chosen.map(site => ({
            name: site.site_name, receive_frequency_mhz: (site.output_hz / 1e6).toFixed(6),
            mode: site.mode, receive_only: true, transmit_frequency_mhz: "", tone_mode: "none",
            comment: (site.directory && !site.practice ? "RX draft - verify site and access" : "Fictional practice only - do not program")
                + " | " + (site.rawCall || site.callsign) + " | " + (site.recordId || site.id),
        }));
        send("Explore", { format: "radio-loadout", version: 1, channels });
    }
    $("sendSaved").onclick = () => {
        const byId = new Map(exploreSites().map(site => [site.id, site]));
        sendSites([...stars].map(id => byId.get(id)));
    };
    $("detail").addEventListener("click", event => {
        if (event.target.closest("#sendSite") && selected) sendSites([selected]);
    });
    $("sendRoute").onclick = () => {
        if (!disc.on || !trip.plan?.used.length || trip.drawing || $("discSave").disabled) return;
        try {
            send("Route", directoryDraft(trip.plan), trip.plan.equipment?.device);
        } catch (error) { message(error.message); }
    };
})();
