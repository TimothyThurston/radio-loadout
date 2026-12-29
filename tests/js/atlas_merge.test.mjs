import assert from "node:assert/strict";
import test from "node:test";
import "../../src/radio_loadout/web/static/backup-format.js";
import "../../src/radio_loadout/web/static/atlas-bridge.js";

const channel = { name: "WEST", receive_frequency_mhz: "147.137000", receive_only: true };
const validate = rows => RadioLoadoutBackup.validate({ format: "radio-loadout", version: 1, channels: rows });
const incoming = rows => ({ version: 1, channels: validate(rows) });

test("Atlas keeps the existing frequency, then the first of each remaining output in order", () => {
    const prior = validate([{ ...channel, name: "ORIGINAL", receive_frequency_mhz: "147.137",
        transmit_frequency_mhz: "147.737", receive_only: false }]);
    const other = { name: "SECOND", receive_frequency_mhz: "444.111", receive_only: true };
    const doc = incoming([channel, other, { ...other, mode: "NFM", name: "ALSO" },
        { ...other, receive_frequency_mhz: "444.111001", name: "THIRD" }]);
    const before = structuredClone([prior, doc]);
    const plan = AtlasBridge.plan(doc, prior, false, 3);
    assert.equal(plan.resultingCount, 3);
    assert.deepEqual(plan.additions.map(row => row.name), ["SECOND", "THIRD"]);
    assert.match(plan.rows[0].conflict, /ORIGINAL/);
    assert.match(plan.rows[2].conflict, /SECOND/);
    assert.deepEqual([prior, doc], before);
    assert.throws(() => AtlasBridge.plan(doc, prior, false, 2), /2-channel limit/);
});

test("Atlas only consumes the untouched starter card and never imports hidden options", () => {
    const blank = validate([{ name: "", receive_frequency_mhz: "" }]);
    const doc = incoming([{ ...channel, transmit_tone_mode: "dcs", scan_behavior: "S" }]);
    const plan = AtlasBridge.plan(doc, blank, true, 1);
    assert.equal(plan.replacePristine, true);
    assert.equal(plan.resultingCount, 1);
    assert.equal(plan.additions[0].transmit_frequency_mhz, "");
    assert.equal(plan.additions[0].receive_only, true);
    assert.equal(plan.additions[0].transmit_tone_mode, undefined);
    assert.equal(plan.additions[0].scan_behavior, undefined);
    assert.throws(() => AtlasBridge.plan(doc, blank, false, 1), /1-channel limit/);
});

test("Atlas rejects an entire offer on a channel outside its RX contract or a settings change", () => {
    for (const invalid of [{ receive_only: false }, { transmit_frequency_mhz: "147.737" },
        { mode: "AM" }, { tone_mode: "tone" }, { name: " " }, { receive_frequency_mhz: "" },
        { receive_frequency_mhz: "147.1370005" }]) {
        assert.throws(() => AtlasBridge.plan(incoming([channel, { ...channel, ...invalid }]), [], false, 2),
            /receive-only/);
    }
    assert.throws(() => AtlasBridge.plan({ ...incoming([channel]), version: 2, radio_profile: {},
        settings_plan: { entries: { squelch: 3 } } }, [], false, 2), /settings/);
});
