/* Local synthetic lookup. Only the opted-in builder supplies the fixture. */
globalThis.RadioRepeaterPilot = (() => {
    const warning = "Synthetic test data — not for on-air use.";
    const mhz = (row) => (row.receive_hz / 1e6).toFixed(6);

    function search(fixture, zip, radius, band) {
        zip = typeof zip === "string" ? zip.trim() : "";
        if (!/^[0-9]{5}$/.test(zip)) return { rows: [], message: "Invalid ZIP. Enter exactly five digits." };
        if (!Object.hasOwn(fixture.origins, zip)) return { rows: [], message: "Unsupported ZIP. Use a listed test ZIP." };
        if (!/^[0-9]{1,3}$/.test(radius) || Number(radius) < 1 || Number(radius) > 100) {
            return { rows: [], message: "Enter a whole-number radius from 1 to 100 miles." };
        }
        if (!["all", "2m", "70cm"].includes(band)) return { rows: [], message: "Select a listed band." };
        const [east, north] = fixture.origins[zip];
        const rows = fixture.rows.filter((row) => band === "all" || row.band === band)
            .map((row) => ({ ...row, distance: Math.hypot(row.point[0] - east, row.point[1] - north) }))
            .filter((row) => row.distance <= Number(radius))
            .sort((first, second) => first.distance - second.distance);
        return {
            rows,
            message: rows.length ? `Synthetic results for ${zip} (${rows.length}).` : `No matches for ${zip} at this radius and band.`,
        };
    }

    function plan(selected, existing, channelLimit) {
        if (!selected.length) throw new Error("Select at least one test row to preview.");
        const frequencies = new Set(existing.map((channel) => Math.round(Number(channel.receive_frequency_mhz) * 1e6)));
        const drafts = [];
        let skipped = 0;
        for (const row of selected) {
            if (frequencies.has(row.receive_hz)) {
                skipped += 1;
                continue;
            }
            frequencies.add(row.receive_hz);
            drafts.push({ name: row.name, receive_frequency_mhz: mhz(row), receive_only: true,
                transmit_frequency_mhz: "", tone_mode: "none", comment: warning });
        }
        const resultingCount = existing.length + drafts.length;
        if (resultingCount > channelLimit) {
            throw new Error(`Adding these rows exceeds the ${channelLimit}-channel limit. No channels were changed.`);
        }
        const additions = drafts.length
            ? RadioLoadoutBackup.validate({ format: "radio-loadout", version: 1, channels: drafts })
            : [];
        return { additions, skipped, resultingCount };
    }

    function install(panel, fixture) {
        const find = (selector) => panel.querySelector(selector);
        const searchForm = find("#repeater-search");
        const status = find("#repeater-search-status");
        const results = find("#repeater-results");
        const choices = find("#repeater-choices");
        const review = find("#repeater-review");
        const summary = find("#repeater-review-summary");
        const reviewRows = find("#repeater-review-rows");
        const previewButton = find("#repeater-preview");
        const addButton = find("#repeater-add");
        let matches = [];
        let pending = null;

        function resetReview() {
            pending = null;
            review.hidden = true;
            addButton.disabled = true;
        }

        searchForm.addEventListener("input", () => {
            resetReview();
            results.hidden = true;
            status.textContent = "";
        });
        searchForm.addEventListener("submit", (event) => {
            event.preventDefault();
            resetReview();
            const found = search(fixture, find("#repeater-zip").value, find("#repeater-radius").value, find("#repeater-band").value);
            matches = found.rows;
            status.textContent = found.message;
            results.hidden = !matches.length;
            choices.replaceChildren(...matches.map((row, index) => {
                const label = document.createElement("label");
                label.className = "checkbox-field satellite-choice";
                const input = document.createElement("input");
                input.type = "checkbox";
                input.value = String(index);
                const text = document.createElement("span");
                text.textContent = `Include ${row.name} — ${row.distance.toFixed(1)} mi, ${row.band === "2m" ? "2 m" : "70 cm"}, RX ${mhz(row)} MHz. Illustrative offset ${row.offset}; tone: ${row.tone}.`;
                label.append(input, text);
                return label;
            }));
        });
        choices.addEventListener("change", resetReview);
        previewButton.addEventListener("click", () => {
            resetReview();
            reviewRows.replaceChildren();
            review.hidden = false;
            try {
                const selected = [...choices.querySelectorAll("input:checked")].map((input) => matches[Number(input.value)]);
                const additionsPlan = plan(selected, getChannelCards().map(getCardDraft), getInputLimits().channels);
                checkAdditionCapacity(additionsPlan.resultingCount, "repeater preview");
                for (const draft of additionsPlan.additions) {
                    const item = document.createElement("li");
                    item.textContent = `${draft.name}: RX ${draft.receive_frequency_mhz} MHz FM, TX and tone filtering disabled.`;
                    reviewRows.appendChild(item);
                }
                summary.textContent = `Add ${additionsPlan.additions.length} and skip ${additionsPlan.skipped} by frequency. ${additionsPlan.resultingCount} channels after addition.`;
                if (!additionsPlan.additions.length) return;
                pending = { before: loadoutReviewFingerprint(), additionsPlan,
                    savedDraft: window.localStorage.getItem(DRAFT_STORAGE_KEY) };
                addButton.disabled = false;
            } catch (error) {
                summary.textContent = error.message;
            }
        });
        addButton.addEventListener("click", () => {
            const reviewed = pending;
            resetReview();
            try {
                if (!reviewed || reviewed.before !== loadoutReviewFingerprint()) {
                    throw new Error("The loadout, profile or settings changed. Preview again before adding.");
                }
                appendReviewedReceiveOnlyChannels(reviewed);
                status.textContent = `Synthetic receive-only rows added (${reviewed.additionsPlan.additions.length}).`;
            } catch (error) {
                status.textContent = error.message;
            }
            previewButton.focus();
        });
        find("#repeater-cancel").addEventListener("click", () => {
            resetReview();
            status.textContent = "Repeater preview cancelled. Existing loadout unchanged.";
            previewButton.focus();
        });
        searchForm.querySelector("button").disabled = false;
    }

    return Object.freeze({ search, plan, install });
})();

const repeaterPilotPanel = globalThis.document?.querySelector("#repeater-pilot");
if (repeaterPilotPanel) {
    RadioRepeaterPilot.install(repeaterPilotPanel, JSON.parse(document.querySelector("#repeater-pilot-fixture").textContent));
}
