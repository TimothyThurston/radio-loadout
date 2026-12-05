import assert from "node:assert/strict";
import test from "node:test";
import "../../src/radio_loadout/web/static/backup-format.js";
import "../../src/radio_loadout/web/static/repeater-pilot.js";

const { search, searchRoute, fitSchematic, plan } = globalThis.RadioRepeaterPilot;
const degrees = (miles) => miles * 180 / (Math.PI * 3958.7613);
const vhf = { id: "test-vhf", callsign: "TEST1", site_name: "SYNTH VHF", latitude: degrees(4.99),
    longitude: 0, band: "2m", mode: "FM", output_hz: 146123000 };
const uhf = { id: "test-uhf", callsign: "TEST2", site_name: "SYNTH UHF", latitude: degrees(7.99),
    longitude: 0, band: "70cm", mode: "FM", output_hz: 445237000 };
const fixture = {
    zip_origins: { "00001": [0, 0], "75201": [degrees(9.98), 0] },
    catalog: { schema_version: 1, records: [uhf, vhf] },
};

test("ZIP accepts exactly five digits as strings and separates invalid, unsupported and empty results", () => {
    for (const zip of ["", "1", 1, "0000x", "00001-1234"]) {
        assert.match(search(fixture, zip, "10", "all").message, /^Invalid ZIP/);
    }
    assert.match(search(fixture, "00002", "10", "all").message, /^ZIP not covered/);
    assert.deepEqual(search(fixture, "00001", "4", "all"), {
        rows: [], message: "No matches for 00001 at this radius and band.",
    });
    assert.match(search(fixture, "00001", "10", "all").message, /for 00001/);
});

test("distance is computed from synthetic origins and results are sorted and filtered by radius and band", () => {
    const results = (zip, radius, band) => search(fixture, zip, radius, band).rows
        .map(({ id, distance }) => [id, Number(distance.toFixed(2))]);
    assert.deepEqual(results("00001", "5", "all"), [["test-vhf", 4.99]]);
    assert.deepEqual(results("00001", "8", "all"), [["test-vhf", 4.99], ["test-uhf", 7.99]]);
    assert.deepEqual(results("00001", "8", "70cm"), [["test-uhf", 7.99]]);
    assert.deepEqual(results("75201", "2", "all"), [["test-uhf", 1.99]]);
    assert.match(search(fixture, "75201", "2", "am").message, /listed band/);
    for (const radius of ["", "0", "101", "5.5", "1e1"]) {
        assert.match(search(fixture, "00001", radius, "all").message, /whole-number radius/);
    }
});

test("planning skips matching frequencies, leaves existing edits untouched and emits receive-only drafts", () => {
    const edited = Object.freeze({ name: "My edited channel", receive_frequency_mhz: "146.123",
        transmit_frequency_mhz: "147.123", mode: "NFM", tone_mode: "tsql" });
    const current = Object.freeze([edited]);
    const other = { ...uhf, id: "other-uhf", callsign: "TEST3", site_name: "SYNTH OTHER UHF" };
    const result = plan([vhf, uhf, other], current, 2);
    assert.equal(result.skipped, 2);
    assert.equal(result.resultingCount, 2);
    assert.equal(result.additions.length, 1);
    const [draft] = result.additions;
    assert.equal(draft.name, "SYNTH UHF");
    assert.equal(draft.receive_frequency_mhz, "445.237000");
    assert.equal(draft.receive_only, true);
    assert.equal(draft.transmit_frequency_mhz, "");
    assert.equal(draft.tone_mode, "none");
    assert.deepEqual(result.conflicts.map(({ row }) => row.id), ["test-vhf", "other-uhf"]);
    assert.match(result.conflicts[0].reason, /already in the loadout/);
    assert.match(result.conflicts[1].reason, /Another selected row/);
    assert.match(draft.comment, /not for on-air use/);
    assert.strictEqual(current[0], edited);
    assert.throws(() => plan([uhf], current, 1), /1-channel limit/);
    assert.throws(() => plan([], current, 3), /Select at least one/);
});

test("search keeps different stable IDs at one output frequency", () => {
    const other = { ...vhf, id: "other-vhf", callsign: "TEST3", latitude: degrees(5.01) };
    const local = { ...fixture, catalog: { schema_version: 1, records: [vhf, other] } };
    assert.deepEqual(search(local, "00001", "5", "2m").rows.map((row) => row.id), ["test-vhf"]);
    const rows = search(local, "00001", "6", "2m").rows;
    assert.deepEqual(rows.map(({ id, output_hz }) => [id, output_hz]), [
        ["test-vhf", 146123000], ["other-vhf", 146123000],
    ]);
});

test("radius includes a site on the boundary and excludes one just beyond it", () => {
    const edge = { ...vhf, id: "edge", latitude: degrees(5) };
    const outside = { ...edge, id: "outside", latitude: degrees(5.000001) };
    const local = { ...fixture, catalog: { schema_version: 1, records: [outside, edge] } };
    assert.deepEqual(search(local, "00001", "5", "all").rows.map(({ id }) => id), ["edge"]);
});

test("bent route measures segment interiors, includes the boundary, and sorts by route position", () => {
    const point = (east, north) => [degrees(north), degrees(east)];
    const route = [[point(0, 0), point(20, 0), point(20, 20)]];
    const site = (row, id, east, north) => ({ ...row, id, latitude: degrees(north), longitude: degrees(east) });
    const middle = site(vhf, "middle", 10, -5);
    const later = site(uhf, "later", 21, 12);
    const sharedOutput = site(vhf, "shared-output", 20, 8);
    const outside = site(vhf, "outside", 10, -5.000001);
    const pastEnd = site(uhf, "past-end", 20, 26);
    const records = [later, outside, middle, pastEnd, sharedOutput, middle];
    const hits = searchRoute(route, records, "5", "all").rows;
    assert.deepEqual(hits.map(({ id, distance, milesAlong }) =>
        [id, Math.round(distance), Math.round(milesAlong)]), [
        ["middle", 5, 10], ["shared-output", 0, 28], ["later", 1, 32],
    ]);
    assert.deepEqual(searchRoute(route, records, "5", "70cm").rows.map(({ id }) => id), ["later"]);
    assert.deepEqual(searchRoute(route, records, "4", "2m").rows.map(({ id }) => id), ["shared-output"]);
    assert.match(searchRoute(route, records, "5.5", "all").message, /whole-number corridor width/);
    assert.match(searchRoute(route, records, "5", "am").message, /listed band/);

    const preview = plan(hits, [], 4);
    assert.deepEqual(preview.additions.map(({ receive_frequency_mhz }) => receive_frequency_mhz), [
        "146.123000", "445.237000",
    ]);
    assert.deepEqual(preview.conflicts.map(({ row }) => row.id), ["shared-output"]);
});

test("disconnected track segments leave a gap out of both the corridor and along-track distance", () => {
    const point = (east) => [0, degrees(east)];
    const segments = [[point(0), point(10)], [point(30), point(40)]];
    const site = (id, east) => ({ ...vhf, id, latitude: 0, longitude: degrees(east) });
    const records = [site("second", 35), site("gap", 20), site("first", 5)];
    const { rows, projectedSegments } = searchRoute(segments, records, "1", "all");
    assert.deepEqual(rows.map(({ id, milesAlong }) => [id, Math.round(milesAlong)]),
        [["first", 5], ["second", 15]]);
    const { lines, markers } = fitSchematic(projectedSegments, rows);
    assert.deepEqual(lines.map((line) => line.map(([x, y]) => [Math.round(x), Math.round(y)])),
        [[[20, 120], [130, 120]], [[350, 120], [460, 120]]]);
    assert.deepEqual(markers.map(({ id, point }) => [id, point.map(Math.round)]),
        [["first", [75, 120]], ["second", [405, 120]]]);
});

test("schematic fits horizontal and vertical routes and pads matching markers", () => {
    assert.deepEqual(fitSchematic([[[0, 0], [10, 0]]], []), {
        lines: [[[20, 120], [460, 120]]], markers: [],
    });
    assert.deepEqual(fitSchematic([[[0, 0], [0, 10]]], []), {
        lines: [[[240, 220], [240, 20]]], markers: [],
    });
    assert.deepEqual(fitSchematic([[[0, 0], [10, 0]]], [{ id: "north", point: [5, 10] }]), {
        lines: [[[140, 220], [340, 220]]], markers: [{ id: "north", point: [240, 20] }],
    });
});
