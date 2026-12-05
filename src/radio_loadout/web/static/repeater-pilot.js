/* Offline lookup. Only the opted-in builder supplies the fixture. */
globalThis.RadioRepeaterPilot = (() => {
    const warning = "Synthetic test data — not for on-air use.";
    const mhz = (hertz) => (hertz / 1e6).toFixed(6);
    const radians = (degrees) => degrees * Math.PI / 180;
    const earthRadiusMiles = 3958.7613;
    const boundaryToleranceMiles = 1e-9;
    const supportedBands = ["all", "2m", "70cm"];

    function distanceMiles([latitude, longitude], site) {
        const north = radians(site.latitude - latitude);
        const east = radians(site.longitude - longitude);
        const arc = Math.sin(north / 2) ** 2
            + Math.cos(radians(latitude)) * Math.cos(radians(site.latitude)) * Math.sin(east / 2) ** 2;
        return 2 * earthRadiusMiles * Math.asin(Math.sqrt(Math.min(1, arc)));
    }

    function describeTone(tone) {
        if (!tone) return "None";
        if (tone.kind === "ctcss") return `CTCSS ${tone.frequency_hz.toFixed(1)} Hz`;
        return `DCS ${tone.code} (${tone.polarity})`;
    }

    function describeIdentity(row) {
        return `${row.site_name} (${row.callsign})`;
    }

    function search(fixture, zip, radius, band) {
        zip = typeof zip === "string" ? zip.trim() : "";
        if (!/^[0-9]{5}$/.test(zip)) return { rows: [], message: "Invalid ZIP. Enter exactly five digits." };
        const origins = fixture.zip_origins;
        if (!Object.hasOwn(origins, zip)) return { rows: [], message: "ZIP not covered by this pilot. Use a listed ZIP." };
        if (!/^[0-9]{1,3}$/.test(radius) || Number(radius) < 1 || Number(radius) > 100) {
            return { rows: [], message: "Enter a whole-number radius from 1 to 100 miles." };
        }
        if (!supportedBands.includes(band)) return { rows: [], message: "Select a listed band." };
        // Allow floating-point rounding at the inclusive radius boundary.
        const maxDistance = Number(radius) + boundaryToleranceMiles;
        const rows = fixture.catalog.records.filter((row) => band === "all" || row.band === band)
            .map((row) => ({ ...row, distance: distanceMiles(origins[zip], row) }))
            .filter((row) => row.distance <= maxDistance)
            .sort((first, second) => first.distance - second.distance);
        const resultLabel = fixture.local_catalog ? "Local reviewed" : "Synthetic";
        const message = rows.length
            ? `${resultLabel} results for ${zip} (${rows.length}).`
            : `No matches for ${zip} at this radius and band.`;
        return { rows, message };
    }

    function searchRoute(route, records, width, band) {
        if (!/^[0-9]{1,3}$/.test(width) || Number(width) < 1 || Number(width) > 100) {
            return { rows: [], message: "Enter a whole-number corridor width from 1 to 100 miles per side." };
        }
        if (!supportedBands.includes(band)) return { rows: [], message: "Select a listed band." };

        // A local planar projection is sufficient for the short fictional DFW route.
        const [latitude, longitude] = route[0];
        const longitudeScale = Math.cos(radians(latitude));
        const project = ([lat, lon]) => [
            earthRadiusMiles * radians(lon - longitude) * longitudeScale,
            earthRadiusMiles * radians(lat - latitude),
        ];
        const points = route.map(project);
        const segments = [];
        let milesAlong = 0;
        for (let i = 1; i < points.length; i += 1) {
            const [x, y] = points[i - 1];
            const dx = points[i][0] - x;
            const dy = points[i][1] - y;
            const length = Math.hypot(dx, dy);
            if (length === 0) continue;
            segments.push({ x, y, dx, dy, length, milesAlong });
            milesAlong += length;
        }

        const matches = new Map();
        for (const row of records) {
            if (band !== "all" && row.band !== band) continue;
            const [x, y] = project([row.latitude, row.longitude]);
            let closestDistance = Infinity;
            let closestPosition = 0;
            for (const segment of segments) {
                const offsetX = x - segment.x;
                const offsetY = y - segment.y;
                const fraction = Math.max(0, Math.min(1,
                    (offsetX * segment.dx + offsetY * segment.dy) / segment.length ** 2));
                const distance = Math.hypot(offsetX - fraction * segment.dx, offsetY - fraction * segment.dy);
                // Segments run in route order, so a tie keeps the earlier position.
                if (distance < closestDistance) {
                    closestDistance = distance;
                    closestPosition = segment.milesAlong + fraction * segment.length;
                }
            }
            const existing = matches.get(row.id);
            if (closestDistance <= Number(width) + boundaryToleranceMiles
                && (!existing || closestDistance < existing.distance)) {
                matches.set(row.id, { ...row, distance: closestDistance, milesAlong: closestPosition });
            }
        }
        const rows = [...matches.values()].sort((first, second) => first.milesAlong - second.milesAlong);
        const message = rows.length
            ? `Synthetic route results (${rows.length}).`
            : "No matches at this corridor width and band.";
        return { rows, message };
    }

    function plan(selected, existing, channelLimit, localCatalog = false) {
        if (!selected.length) throw new Error("Select at least one row to preview.");
        const comment = localCatalog ? "Local reviewed repeater catalog." : warning;
        const existingFrequencies = new Set(existing.map((channel) => Math.round(Number(channel.receive_frequency_mhz) * 1e6)));
        const plannedFrequencies = new Set();
        const drafts = [];
        const conflicts = [];
        for (const row of selected) {
            if (existingFrequencies.has(row.output_hz)) {
                conflicts.push({ row, reason: "Output frequency already in the loadout. The existing channel is kept." });
                continue;
            }
            if (plannedFrequencies.has(row.output_hz)) {
                conflicts.push({ row, reason: "Another selected row uses this output frequency." });
                continue;
            }
            plannedFrequencies.add(row.output_hz);
            drafts.push({ name: row.site_name, receive_frequency_mhz: mhz(row.output_hz), receive_only: true,
                transmit_frequency_mhz: "", mode: row.mode, tone_mode: "none", comment });
        }
        const resultingCount = existing.length + drafts.length;
        if (resultingCount > channelLimit) {
            throw new Error(`Adding these rows exceeds the ${channelLimit}-channel limit. No channels were changed.`);
        }
        const additions = drafts.length
            ? RadioLoadoutBackup.validate({ format: "radio-loadout", version: 1, channels: drafts })
            : [];
        return { additions, conflicts, skipped: conflicts.length, resultingCount };
    }

    function install(panel, { prefix, findResults, describeDistance, localCatalog = false }) {
        const find = (name) => panel.querySelector(`#${prefix}-${name}`);
        const searchForm = find("search");
        const status = find("search-status");
        const results = find("results");
        const choices = find("choices");
        const review = find("review");
        const summary = find("review-summary");
        const reviewRows = find("review-rows");
        const previewButton = find("preview");
        const addButton = find("add");
        let matches = new Map();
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
            const found = findResults(find);
            matches = new Map(found.rows.map((row) => [row.id, row]));
            status.textContent = found.message;
            results.hidden = !matches.size;
            choices.replaceChildren(...found.rows.map((row) => {
                const label = document.createElement("label");
                label.className = "checkbox-field satellite-choice";
                const input = document.createElement("input");
                input.type = "checkbox";
                input.value = row.id;
                const text = document.createElement("span");
                const offset = (row.input_hz - row.output_hz) / 1e6;
                const sign = offset < 0 ? "−" : "+";
                text.textContent = `Include ${describeIdentity(row)} — ${describeDistance(row)}, ${row.band === "2m" ? "2 m" : "70 cm"}, RX ${mhz(row.output_hz)} MHz. `
                    + `${localCatalog ? "Catalog" : "Illustrative"} offset ${sign}${Math.abs(offset).toFixed(3)} MHz; tone: ${describeTone(row.input_tone)}. `
                    + `Input ${mhz(row.input_hz)} MHz, ${row.mode}, output tone: ${describeTone(row.output_tone)}. `
                    + `Source: ${row.source_ref}. Last verified: ${row.last_verified_on}.`;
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
                const selected = [...choices.querySelectorAll("input:checked")].map((input) => matches.get(input.value));
                const additionsPlan = plan(selected, getChannelCards().map(getCardDraft), getInputLimits().channels, localCatalog);
                checkAdditionCapacity(additionsPlan.resultingCount, "repeater preview");
                for (const draft of additionsPlan.additions) {
                    const item = document.createElement("li");
                    item.textContent = `${draft.name}: RX ${draft.receive_frequency_mhz} MHz ${draft.mode}, TX and tone filtering disabled.`;
                    reviewRows.appendChild(item);
                }
                for (const { row, reason } of additionsPlan.conflicts) {
                    const item = document.createElement("li");
                    item.textContent = `Skipped ${describeIdentity(row)} at ${mhz(row.output_hz)} MHz. ${reason}`;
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
                const addedLabel = localCatalog ? "Local reviewed" : "Synthetic";
                status.textContent = `${addedLabel} receive-only rows added (${reviewed.additionsPlan.additions.length}).`;
            } catch (error) {
                status.textContent = error.message;
            }
            previewButton.focus();
        });
        find("cancel").addEventListener("click", () => {
            resetReview();
            status.textContent = "Repeater preview cancelled. Existing loadout unchanged.";
            previewButton.focus();
        });
        searchForm.querySelector("button").disabled = false;
    }

    return Object.freeze({ search, searchRoute, plan, install });
})();

const repeaterPilotPanel = globalThis.document?.querySelector("#repeater-pilot");
if (repeaterPilotPanel) {
    const fixture = JSON.parse(document.querySelector("#repeater-pilot-fixture").textContent);
    RadioRepeaterPilot.install(repeaterPilotPanel, {
        prefix: "repeater",
        localCatalog: fixture.local_catalog,
        findResults: (find) => RadioRepeaterPilot.search(fixture, find("zip").value, find("radius").value, find("band").value),
        describeDistance: (row) => `approx. ${row.distance.toFixed(1)} mi straight-line`,
    });
    const tripPanel = document.querySelector("#trip-planner");
    if (tripPanel) {
        const records = fixture.local_catalog ? fixture.trip.records : fixture.catalog.records;
        RadioRepeaterPilot.install(tripPanel, {
            prefix: "trip",
            findResults: (find) => RadioRepeaterPilot.searchRoute(fixture.trip.route, records, find("width").value, find("band").value),
            describeDistance: (row) => `approx. ${row.distance.toFixed(1)} mi from route, ${row.milesAlong.toFixed(1)} mi along route`,
        });
    }
}
