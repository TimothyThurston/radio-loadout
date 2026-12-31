/* Each Builder has its own in-memory channel. Only a random pairing ID
   travels in a link fragment. The channel list never goes in a URL. */
globalThis.AtlasBridge = (() => {
    "use strict";
    function connect() {
        const match = /^#atlas-pair=([0-9a-f-]{36})$/.exec(location.hash);
        if (match) history.replaceState(history.state, "", location.pathname + location.search);
        const id = match?.[1] || crypto.randomUUID();
        const bus = new BroadcastChannel("radio-loadout-atlas-v1-" + id);
        return { bus, paired: Boolean(match), fragment: "#atlas-pair=" + id };
    }

    // Accept only the subset emitted by Atlas. Rebuild from the allowed
    // fields so a draft cannot smuggle in hidden tone or transmit settings.
    function plan(doc, current, pristine, limit) {
        if (doc.version === 2 && (!doc.radio_profile || Object.keys(doc.settings_plan.entries).length)) {
            throw new Error("Atlas cannot import radio settings.");
        }
        const kept = pristine ? [] : current;
        const taken = new Map();
        const hz = row => Math.round(Number(row.receive_frequency_mhz) * 1e6);
        kept.forEach((row, index) => {
            if (!taken.has(hz(row))) taken.set(hz(row), "channel " + (index + 1) + " · " + row.name);
        });
        const additions = [], rows = [];
        for (const row of doc.channels) {
            const key = hz(row);
            if (!row.receive_only || row.transmit_frequency_mhz !== "" || row.tone_mode !== "none"
                || !["FM", "NFM"].includes(row.mode) || !row.name.trim()
                || !Number.isSafeInteger(key) || key <= 0 || key / 1e6 !== Number(row.receive_frequency_mhz)) {
                throw new Error("Atlas requires named, receive-only FM or NFM channels with whole-Hz frequencies.");
            }
            const conflict = taken.get(key);
            rows.push({ row, conflict });
            if (conflict) continue;
            taken.set(key, "earlier selection · " + row.name);
            additions.push({ name: row.name, receive_frequency_mhz: (key / 1e6).toFixed(6),
                receive_only: true, transmit_frequency_mhz: "", tone_mode: "none", mode: row.mode, comment: row.comment });
        }
        const resultingCount = kept.length + additions.length;
        if (resultingCount > limit) throw new Error("The combined loadout exceeds the " + limit + "-channel limit.");
        return { rows, additions, resultingCount, replacePristine: pristine && additions.length > 0 };
    }
    return Object.freeze({ connect, plan });
})();
