import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const satellite = createRequire(import.meta.url)(fileURLToPath(new URL("satellite.min.js", root)));
const src = ["orbit.js", "orbit-map.js"].map(n => readFileSync(new URL(n, root), "utf8")).join("\n");
const { atlasOrbit: A, orbitCurve } = runInNewContext(src + "\n({atlasOrbit,orbitCurve})", { satellite, Date });
const orbit = A.catalog(A.demo)[0].read();
const site = A.station(32.95, -97.15, 200);
const epoch = Date.UTC(2026, 11, 30);
const omm = { OBJECT_NAME: "TEST", NORAD_CAT_ID: 123456, EPOCH:"2026-12-30T00:00:00.000000",
    MEAN_MOTION:15.5, MEAN_MOTION_DOT:0, MEAN_MOTION_DDOT:0, BSTAR:0,
    INCLINATION:51.64, RA_OF_ASC_NODE:45, ECCENTRICITY:.0005, ARG_OF_PERICENTER:35, MEAN_ANOMALY:25 };
const close = (x, y, eps) => assert.ok(Math.abs(x-y) <= eps, x + " vs " + y);
const look = t => A.look(A.state(orbit, t), site);

test("SGP4 matches Vallado case 00005 at six hours in TEME", () => {
    // SGP4-VER.TLE and tcppver.out from AIAA 2006-6753.
    const tle = "1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753\n" +
        "2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667";
    const { rec } = A.catalog(tle)[0].read();
    const r = satellite.sgp4(rec, 360);
    [-7154.03120202, -3783.17682504, -3536.19412294].forEach((n, i) => close(Object.values(r.position)[i], n, 1e-5));
    [4.741887409, -4.151817765, -2.093935425].forEach((n, i) => close(Object.values(r.velocity)[i], n, 1e-7));
});

test("station angles, slant range and range rate agree with independent Skyfield 1.55 calculations", () => {
    const s = look(epoch);
    close(s.az, 51.8075561, .002);
    close(s.el, -31.739693, .002);
    close(s.range, 7455.186475, .05);
    close(s.rate, 2.9754274, .0001);
    close(s.rate, (look(epoch+1000).range - look(epoch-1000).range)/2, .0001);
});

test("daily passes agree with Skyfield find_events at 10 degrees, including a short grazing pass", () => {
    const list = A.passes(orbit,site,epoch,10);
    assert.equal(list.length,4);
    const expected = [
        ["04:30:23","04:33:36","04:36:51",50.680], ["06:08:31","06:10:33","06:12:36",15.113],
        ["11:04:06","11:05:22","11:06:38",11.637], ["12:39:09","12:42:30","12:45:50",83.156]
    ];
    for(const [i,p] of list.entries()){
        [p.rise,p.peak.t,p.set].forEach((t,j)=>close(t,Date.parse("2026-12-30T"+expected[i][j]+"Z"),1100));
        close(p.peak.el,expected[i][3],.01);
        close(look(p.rise).el,10,.01);
        close(look(p.set).el,10,.01);
        assert.ok(look(p.rise-100).el < 10 && look(p.set+100).el < 10);
    }
    const grazing = A.passes(orbit, site, epoch, list[3].peak.el - .001);
    assert.equal(grazing.length,1);
    assert.ok(grazing[0].set - grazing[0].rise < 30000);
    assert.equal(A.passes(orbit, site, epoch, 89).length,0);
    const cut = A.passes(orbit,site,list[0].peak.t,10)[0];
    assert.ok(cut.partialStart);
    assert.equal(cut.rise,list[0].peak.t);
    assert.ok(A.passes(orbit,site,list[0].peak.t-A.day,10).at(-1).partialEnd);
});

test("Doppler signs reverse for ground transmit compensation and change across a pass", () => {
    const down = 435500000, up = 145900000;
    for(const sign of [-1,1]){
        const { rx,tx } = A.tuning(7*sign,down,up);
        assert.equal(Math.sign(rx-down),-sign);
        assert.equal(Math.sign(tx-up),sign);
        close(rx,down-sign*10168.7,1);
        close(tx,up+sign*3406.7,1);
    }
    assert.equal(A.tuning(0,down,up).tx,up);
    assert.ok(look(epoch+16224000).rate < 0 && look(epoch+16609000).rate > 0);
});

test("WGS84 footprint samples satisfy the mask and antimeridian crossings remain continuous", () => {
    const s = A.state(orbit,epoch);
    const ring = A.footprint(s, 15);
    for(const [lon,lat] of ring){
        const o = A.station(lat,(lon+540)%360-180,0);
        close(A.look(s,o).el,15,.001);
    }
    assert.equal(orbitCurve([[179,10],[-179,11]])[1][0],181);
    assert.equal(orbitCurve([[-178,10],[179,11]])[1][0],-181);
    const polar = orbitCurve([[0,80],[120,80],[-120,80],[0,80]],90);
    assert.equal(polar.at(-1)[1],90);
});

test("GP JSON supports six-digit IDs, multiple objects and the same UTC orbit as TLE", () => {
    const list = A.catalog(JSON.stringify([omm, { ...omm, NORAD_CAT_ID: 123457 }]));
    assert.equal(list.length,2);
    assert.match(list[1].label,/123457/);
    assert.equal(list[1].practice,false);
    const other = list[0].read();
    assert.equal(other.epoch,epoch);
    close(A.look(A.state(other,epoch+2700000),site).range,look(epoch+2700000).range,.001);
    assert.equal(A.catalog(A.demo)[0].practice,true);
    assert.equal(A.catalog(A.demo.split("\n").slice(1).join("\r\n"))[0].practice,true);
});

test("reject bad checksums, invalid epochs, unsuitable elements, stale windows and invalid locations", () => {
    const read = s => A.catalog(s)[0].read();
    assert.throws(()=>read(A.demo.slice(0,-1)+"0"),/checksum/);
    assert.throws(()=>read("[]"));
    assert.throws(()=>read(" ".repeat(524289)));
    for(const bad of [{EPOCH:"2026-02-30T00:00:00Z"},{ECCENTRICITY:1},{INCLINATION:null},{TIME_SYSTEM:"TAI"},
        {MEAN_ELEMENT_THEORY:"OTHER"},{BSTAR:""},{MEAN_MOTION:0},{NORAD_CAT_ID:"abc"}]){
        assert.throws(()=>read(JSON.stringify({...omm,...bad})));
    }
    assert.throws(()=>A.passes(orbit,site,epoch+14*A.day,10),/14 days/);
    assert.throws(()=>A.station(91,0,0));
    assert.throws(()=>A.station(0,"",0));
});
