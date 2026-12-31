/* Installed only on the local Atlas-enabled Builder. */
(() => {
    "use strict";
    const dialog = document.getElementById("atlas-review");
    if (!dialog || !globalThis.BroadcastChannel || !globalThis.crypto?.randomUUID) return;
    const { bus, fragment, paired } = AtlasBridge.connect();
    document.querySelector(".atlas-launch").href = "/atlas" + fragment;
    const find = name => document.getElementById("atlas-" + name);
    const confirm = find("confirm"), summary = find("summary"), status = find("status");
    const list = find("rows"), issues = find("issues");
    let active = null;

    function finish(type) {
        if (!active) return;
        const count = type === "added" ? active.additionsPlan.additions.length : 0;
        bus.postMessage({ type, id: active.id, count });
        active = null;
        dialog.close();
        list.replaceChildren();
        issues.replaceChildren();
        confirm.disabled = true;
        if (count) showFormMessage("Added " + count + " receive-only Atlas channels. Existing channels and radio settings were kept.", "success");
    }

    function block(reason) {
        confirm.disabled = true;
        status.dataset.state = "error";
        status.textContent = reason;
    }

    function unchanged(review) {
        if (review.before !== loadoutReviewFingerprint()
            || review.savedDraft !== localStorage.getItem(DRAFT_STORAGE_KEY)) {
            throw new Error("Builder or its saved draft changed. Close this preview and send again.");
        }
    }

    function render(plan) {
        const n = plan.additions.length;
        summary.textContent = (plan.resultingCount - n) + " kept · " + n + " to add · "
            + (plan.rows.length - n) + " skipped · " + plan.resultingCount + " total";
        confirm.textContent = n ? "Add " + n + (n === 1 ? " channel" : " channels") : "Nothing to add";
        for (const { row, conflict } of plan.rows) {
            const item = document.createElement("li");
            const badge = document.createElement("strong"), label = document.createElement("div");
            badge.textContent = conflict ? "Skip" : "Add";
            item.dataset.action = conflict ? "skip" : "add";
            label.textContent = row.name + " · " + row.receive_frequency_mhz + " MHz · " + row.mode;
            const note = document.createElement("small");
            note.textContent = conflict ? "Same frequency as " + conflict : row.comment;
            label.append(note);
            item.append(badge, label);
            list.append(item);
        }
    }

    async function preview(review, offer) {
        const limits = getInputLimits();
        checkFileBytes(new Blob([JSON.stringify(offer.draft)]).size, limits.backup_bytes, "Atlas draft");
        const doc = loadoutValidator().validate(offer.draft);
        const current = getChannelCards().map(getCardDraft);
        const empty = createChannelCard(document.createDocumentFragment());
        initializeChannelCard(empty);
        const pristine = current.length === 1 && JSON.stringify(current[0]) === JSON.stringify(getCardDraft(empty));
        review.savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
        review.before = loadoutReviewFingerprint();
        if (pendingSaveTimer !== null || (review.savedDraft === null ? !pristine
            : review.savedDraft !== JSON.stringify(current))) {
            throw new Error("This tab differs from the saved draft. Check your Builder tabs and save your edits before sending again.");
        }
        const plan = AtlasBridge.plan(doc, current, pristine, limits.channels);
        render(plan);
        if (!plan.additions.length) {
            status.textContent = "All frequencies are already present. Existing channels will stay unchanged.";
            return;
        }
        const target = selectedRadioProfileId() || doc.radio_profile?.profile_id || "";
        const profile = JSON.parse(document.querySelector("#settings-catalog").textContent).radio_profile;
        if (target && (target !== profile.profile_id || (doc.radio_profile && doc.radio_profile.profile_id !== target))) {
            throw new Error("Radio profiles differ. Select the same review target and send again.");
        }
        if (target && plan.resultingCount > profile.memory_capacity) {
            throw new Error("The merged list exceeds the profile capacity of " + profile.memory_capacity + " memories.");
        }
        if (offer.limits) {
            const { capacity, free } = offer.limits;
            if (!Number.isInteger(capacity) || !Number.isInteger(free) || free > capacity
                || plan.resultingCount > capacity || plan.additions.length > free) {
                throw new Error("The merged list exceeds the Atlas radio memory budget.");
            }
        }
        find("target").textContent = (target ? profile.model : "CHIRP Generic CSV")
            + (target && !selectedRadioProfileId() ? " · Atlas target for this check only" : "")
            + " · Hardware unverified";
        const proposed = plan.replacePristine ? [] : getChannelCards().map(channelDataFromCard);
        for (const draft of plan.additions) {
            const card = createChannelCard(document.createDocumentFragment());
            applyDraftToCard(card, draft);
            initializeChannelCard(card);
            proposed.push(channelDataFromCard(card));
        }
        const report = await requestCompatibilityReport(proposed, target);
        if (active !== review) return;
        unchanged(review);
        if (target && report.radio_profile.revision !== profile.revision) {
            throw new Error("The radio profile revision changed. Reload Builder and try again.");
        }
        for (const issue of report.issues) {
            const item = document.createElement("li");
            item.dataset.severity = issue.severity;
            const where = Number.isInteger(issue.channel_index) ? "Channel " + (issue.channel_index + 1) : "Loadout";
            item.textContent = where + " · " + issue.severity + " · " + issue.message;
            issues.append(item);
        }
        find("notes").hidden = !report.issues.length;
        find("notes").open = !report.compatible;
        find("notes-count").textContent = "Compatibility notes (" + report.issues.length + ")";
        if (!report.compatible) throw new Error("Compatibility errors in the combined loadout. Correct them before adding channels.");
        status.textContent = "Combined loadout checked. No blocking errors.";
        review.additionsPlan = plan;
        confirm.disabled = false;
    }

    bus.onmessage = ({ data }) => {
        if (data?.type !== "offer" || typeof data.id !== "string" || !["Route", "Explore"].includes(data.source)) return;
        if (active || document.querySelector("dialog[open]")) {
            bus.postMessage({ type: "busy", id: data.id });
            return;
        }
        const review = active = { id: data.id };
        confirm.disabled = true;
        confirm.textContent = "Add channels";
        find("source").textContent = "Atlas / " + data.source;
        find("target").textContent = summary.textContent = "";
        find("notes").hidden = true;
        status.dataset.state = "";
        status.textContent = "Checking the combined loadout…";
        dialog.showModal();
        dialog.scrollTop = 0;
        bus.postMessage({ type: "review", id: data.id });
        preview(review, data).catch(error => {
            if (active === review) block(error.message);
        });
    };
    confirm.onclick = () => {
        if (!active?.additionsPlan || confirm.disabled) return;
        try {
            unchanged(active);
            appendReviewedReceiveOnlyChannels(active);
            finish("added");
        } catch (error) { block("Nothing added. " + error.message); }
    };
    find("cancel").onclick = () => finish("cancelled");
    dialog.addEventListener("cancel", event => { event.preventDefault(); finish("cancelled"); });
    window.addEventListener("storage", event => {
        if (active && (event.key === DRAFT_STORAGE_KEY || event.key === null)) {
            block("Saved draft changed in another tab. Close this preview and check your edits.");
        }
    });
    window.addEventListener("pagehide", () => finish("closed"));
    if (paired) bus.postMessage({ type: "ready" });
})();
