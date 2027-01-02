import assert from "node:assert/strict";
import test from "node:test";
import { createConnectionController, currentSimulationRead } from "./serial-lab/controller.mjs";
import { createImageWorkspace } from "./serial-lab/device-image.mjs";
import { labRegistry } from "./serial-lab/lab-drivers.mjs";
import { createSim03Catalog, sim03Protocol } from "./serial-lab/rl-sim-03.mjs";
import { createSim03Picker } from "./serial-lab/rl-sim-03-fixture.mjs";

// Fixed answers from the documented address formula and weighted sums.
// No fixture calls, decoder results or driver metadata generate these values.
const vectors = {
    Elm: [
        "5233014901014c450000006272",
        "5233014201014c450004082d343b424950575e9322",
        "5233014201014c450104105d646b727980878e959ca3aab1b8bfc68855",
        "5233014201014c4501f8082c333a41484f565d8091",
    ],
    Ash: [
        "5233014901014c410000005e62",
        "5233014201014c41000408676e757c838a91985f1a",
        "5233014201014c410114100c131a21282f363d444b525960676e75841d",
        "5233014201014c4101f808666d747b828990974c89",
    ],
};
const fromHex = hex => Uint8Array.from(Buffer.from(hex, "hex"));
const who = "fixture.identity";
const first = "fixture.block.4.8";
const middle = "fixture.block.260.16";
const last = "fixture.block.504.8";
const invalid = { code: "invalid-reply" };
const denied = { code: "unsupported-request" };

function target(variant) {
    return {
        manufacturer: "Radio Loadout Simulation", model: "RL-SIM-03", type: "Test tile",
        firmware: "F1", revision: "H1", region: "Lab", variant,
    };
}

function expected(variant) {
    const spans = [
        { offset: 4, length: 8, packed: 0 },
        { offset: variant === "Elm" ? 260 : 276, length: 16, packed: 8 },
        { offset: 504, length: 8, packed: 24 },
    ];
    const payload = vectors[variant].slice(1).map(hex => hex.slice(22, -4)).join("");
    return { bytes: fromHex(payload), summary: { inspectionOnly: true, spans, size: 32 } };
}

const send = ({ frame, enqueue }) => enqueue(frame);

async function open(t, { variant = "Elm", connected = variant, deliver = send, clock } = {}) {
    const calls = [], published = [];
    const catalog = createSim03Catalog();
    const driver = catalog.select(target(variant));
    const serial = createSim03Picker(connected, response => {
        calls.push(response.name);
        deliver(response);
    });
    const controller = createConnectionController(serial, {}, (_, result) => {
        if (result) published.push(result);
    }, { clock });
    t.after(() => controller.disconnect());
    await controller.select();
    await controller.connect();
    assert.equal(controller.snapshot().state, "Open");
    const read = capture => driver.execute(controller, "readConfiguration", undefined, capture);
    return { catalog, driver, controller, calls, published, read };
}

for (const variant of ["Elm", "Ash"]) {
    const plan = [who, first, variant === "Elm" ? middle : "fixture.block.276.16", last];

    test("D2/D3: " + variant + " peer and decoders each match all four reference vectors", async () => {
        const tag = Uint8Array.from({ length: 32 }, (_, i) => i);
        const token = Buffer.from(tag).toString("hex");
        const frames = [];
        const port = await createSim03Picker(variant, ({ frame }) => frames.push(frame)).requestPort();
        await port.open();
        for (const name of plan) port.simulate(name + ":" + token);
        port.close();
        assert.equal(frames.length, 4);
        const { bytes, summary } = expected(variant);
        for (const [i, hex] of vectors[variant].entries()) {
            const body = fromHex(hex);
            assert.deepEqual(frames[i], Uint8Array.from([...tag.slice(0, 16), ...body, ...tag.slice(16)]));
            const reply = { identity: target(variant), valid: true };
            if (!i) {
                assert.deepEqual(sim03Protocol.decodeIdentity(body), reply);
            } else {
                const { offset, length, packed } = summary.spans[i - 1];
                const decoded = sim03Protocol.decodeBlock(body);
                body.fill(0);
                assert.deepEqual(decoded, { ...reply, offset, bytes: bytes.slice(packed, packed + length) });
            }
        }
    });

    test("D3: " + variant + " rejects every single bit change, prefix truncation and trailing byte", () => {
        for (const [i, hex] of vectors[variant].entries()) {
            const frame = fromHex(hex);
            const decode = i ? sim03Protocol.decodeBlock : sim03Protocol.decodeIdentity;
            for (let j = 0; j < frame.length; j++) {
                assert.throws(() => decode(frame.slice(0, j)), invalid);
                for (let bit = 1; bit <= 128; bit <<= 1) {
                    const damaged = frame.slice();
                    damaged[j] ^= bit;
                    assert.throws(() => decode(damaged), invalid);
                }
            }
            assert.throws(() => decode(Uint8Array.of(...frame, 0)), invalid);
            assert.throws(() => (i ? sim03Protocol.decodeIdentity : sim03Protocol.decodeBlock)(frame), invalid);
        }
    });

    for (const mode of ["whole", "fragmented"]) {
        test("D2/D4: " + variant + " · " + mode + " · identify, inspect and repeat in isolation", async t => {
            const { controller, driver, calls, read, published } = await open(t, {
                variant, deliver({ frame, enqueue }) {
                    if (mode === "whole") enqueue(frame);
                    else for (const byte of frame) enqueue(Uint8Array.of(byte));
                },
            });
            assert.deepEqual(await driver.execute(controller, "identify"), target(variant));
            assert.deepEqual(await driver.execute(controller, "capabilities"),
                { inspectionOnly: true, readableBytes: 32, blocks: 3 });
            const result = await read();
            assert.deepEqual(result, expected(variant));
            assert.equal(result.bytes.buffer.byteLength, 32);
            assert.equal(result.bytes.includes(254), false);
            result.bytes.fill(0);
            result.summary.spans[0].offset = 0;
            const other = await open(t, { variant });
            const both = await Promise.all([read(), other.read()]);
            assert.deepEqual(both, [expected(variant), expected(variant)]);
            assert.deepEqual(calls, [who, who, ...plan, ...plan]);
            assert.equal(published.length, 4);
            assert.deepEqual(controller.snapshot().verifiedIdentity, target(variant));
            assert.equal(currentSimulationRead(controller), undefined);
        });
    }

    test("D4: " + variant + " peer accepts only complete canonical requests for its own spans", async () => {
        const sent = [];
        const port = await createSim03Picker(variant, ({ name }) => sent.push(name)).requestPort();
        const tag = ":" + "ab".repeat(32);
        const label = who + tag;
        assert.throws(() => port.simulate(label), denied);
        await port.open();
        for (const bad of [null, {}, who, label + "a", label.slice(0, -1), label + "\n", who + tag.toUpperCase(),
            "fixture.block.04.8" + tag, "fixture.write.4.8" + tag, "fixture.block.4.8:extra" + tag]) {
            assert.throws(() => port.simulate(bad), denied);
        }
        for (let address = 0; address <= 512; address++) {
            for (const length of [0, 1, 4, 8, 16, 512]) {
                const name = "fixture.block." + address + "." + length;
                if (plan.includes(name)) port.simulate(name + tag);
                else assert.throws(() => port.simulate(name + tag), denied);
            }
        }
        assert.deepEqual(sent, plan.slice(1));
        port.close();
        assert.throws(() => port.simulate(label), denied);
    });
}

test("D1/D4: no lab registration, capture, live control or programming path", async t => {
    for (const bad of ["", "elm", "Unknown", null, 1]) assert.throws(() => createSim03Picker(bad), denied);
    const { catalog, driver, controller, calls } = await open(t);
    for (const variant of ["Ash", "Elm"]) {
        assert.throws(() => labRegistry.select(target(variant)), { code: "unsupported-device" });
    }
    const workspace = createImageWorkspace(catalog);
    await assert.rejects(workspace.capture(controller, driver.metadata.id), /lacks configuration image/);
    assert.equal(workspace.status, null);
    for (const op of [...driver.unsupported, "write", "restore", "readRange", "reset"]) {
        await assert.rejects(driver.execute(controller, op), { code: "unsupported-operation" });
    }
    assert.deepEqual(calls, []);
});

// Recompute both check bytes so these cases exercise structure and ownership.
function repair(body) {
    const data = body.slice(0, -2);
    body[body.length - 2] = data.reduce((sum, b) => sum + b, 0);
    body[body.length - 1] = data.reduce((sum, b, i) => sum + b * (data.length - i), 0);
    return body;
}

test("D3: a consistent check cannot excuse invalid identity, address, size or kind", () => {
    for (const i of [0, 1, 2, 3]) {
        const decode = i ? sim03Protocol.decodeBlock : sim03Protocol.decodeIdentity;
        const frame = fromHex(vectors.Elm[i]);
        for (let index = 0; index <= 10; index++) {
            const bad = frame.slice();
            bad[index] ^= 0x80;
            assert.throws(() => decode(repair(bad)), invalid);
        }
        for (const input of [null, [], new DataView(frame.buffer), new Uint16Array(8), new Uint8Array(4097)]) {
            assert.throws(() => decode(input), invalid);
        }
    }
    const switched = fromHex(vectors.Elm[2]);
    switched[7] = 0x41;
    assert.throws(() => sim03Protocol.decodeBlock(repair(switched)), invalid);
});

function noResult(harness, code, calls) {
    const state = harness.controller.snapshot();
    assert.equal(state.operation.code, code);
    assert.equal(state.state, "Closed");
    assert.equal(state.verifiedIdentity, null);
    assert.equal(state.exchanging, false);
    assert.deepEqual(harness.published, []);
    assert.deepEqual(harness.calls, calls);
    assert.equal(currentSimulationRead(harness.controller), undefined);
}

test("D4/D5: wrong connected variant fails before the first range", async t => {
    const h = await open(t, { connected: "Ash" });
    assert.equal(await h.read(), undefined);
    noResult(h, "identity-mismatch", [who]);
});

for (const [scenario, stop, code] of [
    ["foreign owner", first, "identity-mismatch"],
    ["wrong span", middle, "invalid-reply"],
    ["bad payload", last, "invalid-reply"],
    ["bad header tag", who, "invalid-reply"],
    ["bad trailer tag", last, "invalid-reply"],
    ["truncation", last, "disconnected"],
    ["unplug", middle, "disconnected"],
]) {
    test("D5: discard the whole inspection on " + scenario, async t => {
        const h = await open(t, {
            deliver(response) {
                const { name, frame, enqueue, end, unplug } = response;
                if (name !== stop) return send(response);
                const body = frame.subarray(16, -16);
                switch (scenario) {
                    case "foreign owner": body.set(fromHex(vectors.Ash[1])); break;
                    case "wrong span": body.set(fromHex(vectors.Ash[2])); break;
                    case "bad payload": body[11] ^= 1; break;
                    case "bad header tag": frame[0] ^= 1; break;
                    case "bad trailer tag": frame[frame.length - 1] ^= 1; break;
                    case "truncation": enqueue(frame.slice(0, -1)); return end();
                    case "unplug": enqueue(frame.slice(0, 3)); return queueMicrotask(unplug);
                }
                enqueue(frame);
            },
        });
        assert.equal(await h.read(), undefined);
        await new Promise(setImmediate);
        const plan = [who, first, middle, last];
        noResult(h, code, plan.slice(0, plan.indexOf(stop) + 1));
        if (code === "invalid-reply") {
            assert.match(h.controller.snapshot().operation.error.message,
                /^(Invalid simulated device reply|Unmatched simulated device reply)\.$/);
        }
        assert.equal(await h.read(), undefined);
        assert.equal(h.calls.at(-1), stop);
    });
}

test("D5: a valid block delivered out of order cannot replace one of equal length", async t => {
    // Deliver a valid last block in place of the first. The tag, size,
    // integrity and variant all match, leaving only the offset to reject.
    const h = await open(t, {
        deliver(response) {
            if (response.name === first) response.frame.set(fromHex(vectors.Elm[3]), 16);
            send(response);
        },
    });
    assert.equal(await h.read(), undefined);
    noResult(h, "invalid-reply", [who, first]);
});

test("D5: a previous response with the right payload cannot satisfy the next inspection", async t => {
    let prior;
    const h = await open(t, {
        deliver(response) {
            if (response.name === middle) {
                if (prior) return response.enqueue(prior);
                prior = response.frame.slice();
            }
            send(response);
        },
    });
    assert.deepEqual(await h.read(), expected("Elm"));
    assert.equal(await h.read(), undefined);
    assert.equal(h.controller.snapshot().operation.code, "invalid-reply");
    assert.equal(h.controller.snapshot().verifiedIdentity, null);
    assert.equal(h.published.length, 1);
    assert.deepEqual(h.calls, [who, first, middle, last, who, first, middle]);
});

for (const action of ["timeout", "cancel", "reconnect"]) {
    test("D5: delayed delivery across " + action + " cannot publish or resume stale work", async t => {
        const timers = new Set();
        const clock = {
            setTimeout(fn) { timers.add(fn); return fn; },
            clearTimeout(fn) { timers.delete(fn); },
        };
        const waiting = Promise.withResolvers();
        let held;
        const h = await open(t, {
            clock,
            deliver(response) {
                if (response.name === middle && !held) {
                    held = response;
                    waiting.resolve();
                } else send(response);
            },
        });
        const abort = new AbortController();
        const pending = h.read({ signal: abort.signal, prepare() { assert.fail("stale publication"); } });
        await waiting.promise;
        assert.equal(timers.size, 1);
        assert.equal(await h.read(), undefined);
        if (action === "timeout") {
            const [expire] = timers;
            expire();
        } else if (action === "cancel") {
            abort.abort();
            send(held);
        } else {
            await h.controller.disconnect();
            await h.controller.connect();
        }
        assert.equal(await pending, undefined);
        assert.equal(timers.size, 0);
        assert.deepEqual(h.published, []);
        assert.deepEqual(h.calls, [who, first, middle]);
        if (action === "timeout") {
            noResult(h, "timeout", [who, first, middle]);
            await h.controller.connect();
        }
        if (action !== "cancel") {
            send(held);
            held.end();
            held.unplug();
        }
        assert.equal(h.controller.snapshot().state, "Open");
        assert.deepEqual(await h.read(), expected("Elm"));
        assert.equal(h.published.length, 1);
        assert.deepEqual(h.calls, [who, first, middle, who, first, middle, last]);
    });
}
