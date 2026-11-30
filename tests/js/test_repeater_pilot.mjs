import assert from "node:assert/strict";
import test from "node:test";
import "../../src/radio_loadout/web/static/backup-format.js";
import "../../src/radio_loadout/web/static/repeater-pilot.js";

const { search, plan } = globalThis.RadioRepeaterPilot;
const vhf = { name: "SYNTH VHF", point: [3, 4], band: "2m", receive_hz: 146123000 };
const uhf = { name: "SYNTH UHF", point: [0, 8], band: "70cm", receive_hz: 445237000 };
const fixture = { origins: { "00001": [0, 0], "75201": [0, 10] }, rows: [uhf, vhf] };

test("ZIP accepts exactly five digits as strings and separates invalid, unsupported and empty results", () => {
    for (const zip of ["", "1", 1, "0000x", "00001-1234"]) {
        assert.match(search(fixture, zip, "10", "all").message, /^Invalid ZIP/);
    }
    assert.match(search(fixture, "00002", "10", "all").message, /^Unsupported ZIP/);
    assert.deepEqual(search(fixture, "00001", "4", "all"), {
        rows: [], message: "No matches for 00001 at this radius and band.",
    });
    assert.match(search(fixture, "00001", "10", "all").message, /for 00001/);
});

test("distance is inclusive at the selected radius and results are sorted and filtered by band", () => {
    assert.deepEqual(search(fixture, "00001", "5", "all").rows, [{ ...vhf, distance: 5 }]);
    assert.deepEqual(search(fixture, "00001", "8", "all").rows, [
        { ...vhf, distance: 5 }, { ...uhf, distance: 8 },
    ]);
    assert.deepEqual(search(fixture, "00001", "8", "70cm").rows, [{ ...uhf, distance: 8 }]);
    assert.deepEqual(search(fixture, "75201", "2", "all").rows, [{ ...uhf, distance: 2 }]);
    assert.match(search(fixture, "75201", "2", "am").message, /listed band/);
    for (const radius of ["", "0", "101", "5.5", "1e1"]) {
        assert.match(search(fixture, "00001", radius, "all").message, /whole-number radius/);
    }
});

test("planning skips matching frequencies, leaves existing edits untouched and emits receive-only drafts", () => {
    const edited = Object.freeze({ name: "My edited channel", receive_frequency_mhz: "146.123",
        transmit_frequency_mhz: "147.123", mode: "NFM", tone_mode: "tsql" });
    const current = Object.freeze([edited]);
    const result = plan([vhf, uhf, uhf], current, 2);
    assert.equal(result.skipped, 2);
    assert.equal(result.resultingCount, 2);
    assert.equal(result.additions.length, 1);
    const [draft] = result.additions;
    assert.equal(draft.name, "SYNTH UHF");
    assert.equal(draft.receive_frequency_mhz, "445.237000");
    assert.equal(draft.receive_only, true);
    assert.equal(draft.transmit_frequency_mhz, "");
    assert.equal(draft.tone_mode, "none");
    assert.match(draft.comment, /not for on-air use/);
    assert.strictEqual(current[0], edited);
    assert.throws(() => plan([uhf], current, 1), /1-channel limit/);
    assert.throws(() => plan([], current, 3), /Select at least one/);
});
