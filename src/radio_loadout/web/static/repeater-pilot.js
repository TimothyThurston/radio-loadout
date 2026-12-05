/* Offline lookup. Only the opted-in builder supplies the fixture. */
globalThis.RadioRepeaterPilot = (() => {
    const warning = "Synthetic test data — not for on-air use.";
    const mhz = (hertz) => (hertz / 1e6).toFixed(6);
    const radians = (degrees) => degrees * Math.PI / 180;
    const earthRadiusMiles = 3958.7613;
    const boundaryToleranceMiles = 1e-9;
    const supportedBands = ["all", "2m", "70cm"];
    const gpxNamespace = "http://www.topografix.com/GPX/1/1";
    const maxGpxBytes = 1024 * 1024;
    const maxTrackPoints = 5000;
    const schematicWidth = 480;
    const schematicHeight = 240;
    const schematicPadding = 20;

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

    function rejectXmlDeclarations(text) {
        // Consume opaque markup as a whole, leaving the original XML intact for DOMParser.
        const markup = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)|(<!\s*(?:DOCTYPE|ENTITY)\b)/g;
        for (const [, declaration] of text.matchAll(markup)) {
            if (declaration) throw new Error("GPX files with DTD or entity declarations are unsupported.");
        }
    }

    function hasXmlParseError(root) {
        if (!root) return true;
        // Firefox replaces the root. Chromium and WebKit insert an XHTML marker.
        const mozillaError = "http://www.mozilla.org/newlayout/xml/parsererror.xml";
        if (root.localName === "parsererror" && root.namespaceURI === mozillaError) return true;
        const xhtml = "http://www.w3.org/1999/xhtml";
        const container = root.localName === "html" && root.namespaceURI === xhtml
            ? [...root.children].find((child) => child.localName === "body" && child.namespaceURI === xhtml)
            : root;
        const marker = container?.firstElementChild;
        return marker?.localName === "parsererror" && marker.namespaceURI === xhtml;
    }

    function parseGpx(text, regionalOrigin) {
        rejectXmlDeclarations(text);
        const encoding = text.match(/^<\?xml\s+[^?]*\bencoding\s*=\s*["']([^"']+)["']/i);
        if (encoding && encoding[1].toLowerCase() !== "utf-8") {
            throw new Error("Save the GPX file as UTF-8.");
        }
        const root = new DOMParser().parseFromString(text, "application/xml").documentElement;
        if (hasXmlParseError(root)) {
            throw new Error("The GPX file contains malformed XML.");
        }
        if (root.localName !== "gpx" || root.namespaceURI !== gpxNamespace || root.getAttribute("version") !== "1.1") {
            throw new Error("Choose a GPX 1.1 file.");
        }
        const children = (element, name) => [...element.children]
            .filter((child) => child.namespaceURI === gpxNamespace && child.localName === name);
        const tracks = children(root, "trk");
        if (tracks.length !== 1) {
            throw new Error("Choose a GPX file with exactly one track. Waypoint-only, route-only, and multi-track files are unsupported.");
        }
        const coordinate = (point, attribute, limit) => {
            const value = point.getAttribute(attribute)?.trim();
            const number = Number(value);
            if (!value || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)
                || !Number.isFinite(number) || Math.abs(number) > limit) {
                throw new Error("Each track point needs finite latitude and longitude within geographic bounds.");
            }
            return number;
        };
        let pointCount = 0;
        const segments = children(tracks[0], "trkseg").map((segment) =>
            children(segment, "trkpt").map((point) => {
                pointCount += 1;
                if (pointCount > maxTrackPoints) throw new Error("The GPX track exceeds 5,000 points.");
                const latitude = coordinate(point, "lat", 90);
                const longitude = coordinate(point, "lon", 180);
                if (distanceMiles(regionalOrigin, { latitude, longitude }) > 100 + boundaryToleranceMiles) {
                    throw new Error("Every track point must be within 100 miles of the fictional DFW route’s start. This pilot uses a regional synthetic catalog.");
                }
                return [latitude, longitude];
            }));
        const usableSegments = segments.filter((segment) =>
            segment.some(([lat, lon]) => lat !== segment[0][0] || lon !== segment[0][1]));
        if (!usableSegments.length) {
            throw new Error("The GPX track needs at least two distinct consecutive points in one segment.");
        }
        return usableSegments;
    }

    async function readGpx(file, origin) {
        if (file.size > maxGpxBytes) throw new Error("The GPX file exceeds 1 MiB.");
        let text;
        try {
            text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        } catch {
            throw new Error("Could not read the GPX file as UTF-8.");
        }
        return parseGpx(text, origin);
    }

    function searchRoute(routeSegments, records, width, band) {
        if (!/^[0-9]{1,3}$/.test(width) || Number(width) < 1 || Number(width) > 100) {
            return { rows: [], message: "Enter a whole-number corridor width from 1 to 100 miles per side." };
        }
        if (!supportedBands.includes(band)) return { rows: [], message: "Select a listed band." };

        // Use a local planar projection for routes within the DFW pilot region.
        const [latitude, longitude] = routeSegments[0][0];
        const longitudeScale = Math.cos(radians(latitude));
        const project = ([lat, lon]) => [
            earthRadiusMiles * radians(lon - longitude) * longitudeScale,
            earthRadiusMiles * radians(lat - latitude),
        ];
        const projectedSegments = routeSegments.map((segment) => segment.map(project));
        const segments = [];
        let milesAlong = 0;
        for (const points of projectedSegments) {
            for (let i = 1; i < points.length; i += 1) {
                const [x, y] = points[i - 1];
                const dx = points[i][0] - x;
                const dy = points[i][1] - y;
                const length = Math.hypot(dx, dy);
                if (length === 0) continue;
                segments.push({ x, y, dx, dy, length, milesAlong });
                milesAlong += length;
            }
        }

        const matches = new Map();
        for (const row of records) {
            if (band !== "all" && row.band !== band) continue;
            const point = project([row.latitude, row.longitude]);
            const [x, y] = point;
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
                matches.set(row.id, { ...row, point, distance: closestDistance, milesAlong: closestPosition });
            }
        }
        const rows = [...matches.values()].sort((first, second) => first.milesAlong - second.milesAlong);
        const message = rows.length
            ? `Synthetic route results (${rows.length}).`
            : "No matches at this corridor width and band.";
        return { rows, message, projectedSegments };
    }

    function fitSchematic(projectedSegments, rows) {
        const points = [...projectedSegments.flat(), ...rows.map((row) => row.point)];
        const east = points.map(([x]) => x);
        const north = points.map(([, y]) => y);
        const minX = Math.min(...east), maxX = Math.max(...east);
        const minY = Math.min(...north), maxY = Math.max(...north);
        // A zero span on one axis leaves the other axis in charge of the scale.
        const scale = Math.min(
            (schematicWidth - 2 * schematicPadding) / (maxX - minX),
            (schematicHeight - 2 * schematicPadding) / (maxY - minY),
        );
        const fit = ([x, y]) => [
            schematicWidth / 2 + (x - (minX + maxX) / 2) * scale,
            schematicHeight / 2 - (y - (minY + maxY) / 2) * scale,
        ];
        return {
            lines: projectedSegments.map((segment) => segment.map(fit)),
            markers: rows.map(({ id, point }) => ({ id, point: fit(point) })),
        };
    }

    function routeSchematic(figure) {
        const svg = figure.querySelector("svg");
        const layer = svg.querySelector("g");
        const markers = new Map();
        svg.setAttribute("viewBox", `0 0 ${schematicWidth} ${schematicHeight}`);
        const shape = (name, attributes) => {
            const element = document.createElementNS("http://www.w3.org/2000/svg", name);
            for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
            return element;
        };
        function clear() {
            markers.clear();
            layer.replaceChildren();
            figure.hidden = true;
        }
        function render({ projectedSegments, rows }) {
            clear();
            if (!projectedSegments) return;
            const fitted = fitSchematic(projectedSegments, rows);
            for (const line of fitted.lines) {
                layer.append(shape("polyline", { points: line.map((point) => point.join(",")).join(" ") }));
            }
            for (const { id, point: [cx, cy] } of fitted.markers) {
                const marker = shape("circle", { cx, cy, r: 5, "data-repeater-id": id });
                markers.set(id, marker);
                layer.append(marker);
            }
            figure.hidden = false;
        }
        function highlight({ value, checked }) {
            const marker = markers.get(value);
            marker?.setAttribute("r", checked ? 9 : 5);
            marker?.classList.toggle("selected", checked);
            if (checked && marker) layer.append(marker);
        }
        return { clear, render, highlight };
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

    function install(panel, { prefix, findResults, describeDistance, localCatalog = false, schematic }) {
        const find = (name) => panel.querySelector(`#${prefix}-${name}`);
        const searchForm = find("search");
        const searchButton = searchForm.querySelector("button");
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

        function invalidateResults() {
            resetReview();
            schematic?.clear();
            matches.clear();
            choices.replaceChildren();
            reviewRows.replaceChildren();
            summary.textContent = "";
            results.hidden = true;
            status.textContent = "";
        }

        searchForm.addEventListener("input", () => {
            resetReview();
            schematic?.clear();
            results.hidden = true;
            status.textContent = "";
        });
        searchForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (searchButton.disabled) return;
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
            schematic?.render(found);
        });
        choices.addEventListener("change", (event) => {
            resetReview();
            schematic?.highlight(event.target);
        });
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
        searchButton.disabled = false;
        return { invalidateResults, searchButton };
    }

    function installTrip(panel, fictionalRoute, records) {
        let routeSegments = [fictionalRoute];
        let importRevision = 0;
        const picker = panel.querySelector("#trip-gpx");
        const active = panel.querySelector("#trip-active-route");
        const status = panel.querySelector("#trip-import-status");
        const { invalidateResults, searchButton } = install(panel, {
            prefix: "trip",
            schematic: routeSchematic(panel.querySelector("#trip-route-preview")),
            findResults: (find) => searchRoute(routeSegments, records, find("width").value, find("band").value),
            describeDistance: (row) => `approx. ${row.distance.toFixed(1)} mi from route, ${row.milesAlong.toFixed(1)} mi along route`,
        });
        picker.addEventListener("change", async () => {
            const file = picker.files[0];
            picker.value = "";
            if (!file) return;
            const revision = ++importRevision;
            invalidateResults();
            searchButton.disabled = true;
            status.textContent = "Reading GPX track…";
            try {
                const importedRoute = await readGpx(file, fictionalRoute[0]);
                if (revision !== importRevision) return;
                routeSegments = importedRoute;
                active.textContent = "Active route: Imported GPX track.";
                status.textContent = "GPX track ready. Search the route to see synthetic results.";
            } catch (error) {
                if (revision !== importRevision) return;
                status.textContent = `${error.message} The active route is still available. Search again to see results.`;
            } finally {
                if (revision === importRevision) searchButton.disabled = false;
            }
        });
        panel.querySelector("#trip-reset-route").addEventListener("click", () => {
            importRevision += 1;
            routeSegments = [fictionalRoute];
            picker.value = "";
            invalidateResults();
            searchButton.disabled = false;
            active.textContent = "Active route: Fictional DFW route.";
            status.textContent = "Fictional route restored. Search again to see results.";
        });
    }

    return Object.freeze({ search, searchRoute, fitSchematic, plan, install, installTrip });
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
        RadioRepeaterPilot.installTrip(tripPanel, fixture.trip.route, records);
    }
}
