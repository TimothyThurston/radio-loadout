import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { runInNewContext } from "node:vm";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const src = ["logic", "hf"].map(n => readFileSync(new URL(n+".js",root),"utf8")).join("\n");
const H = runInNewContext(src+"\natlasHF",{ TextDecoder });
const bytes = gunzipSync(readFileSync(new URL("hf-ccir.gz",root)));
const pack = H.unpack(bytes);
const a = [32.9546,-97.14852], b = [51.5074,-.1278], day = Date.UTC(2026,11,30);
const close = (x,y,eps) => assert.ok(Math.abs(x-y)<=eps, x+" vs "+y);

test("CCIR reference locations match PyIRI across UTC, latitude, season and solar epochs", () => {
    // PyIRI 0.1.7 read_ccir_ursi_coeff, diurnal_functions, set_gl_G at
    // IGRF13 2025.0 inclination, 300 km. Allow for grid quantization.
    for(const [ll,month,hour,r,fo,m] of [
        [[32,-98],1,0,0,3.79225171,3.57568519],
        [[32,-98],1,0,100,8.15514107,3.13627127],
        [[52,0],1,6,100,2.27150620,2.87228340],
        [[36,140],6,12,100,7.59685966,2.74081425],
        [[-34,-58],6,18,0,5.41687345,3.83884850],
        [[-70,160],12,23,100,5.88309577,2.64831080],
        [[-34,-58],12,18,100,10.69057833,2.90829763]
    ]){
        const f = H.layers(pack,ll,month,hour,r);
        close(f.fo,fo,.002);
        close(f.m,m,.0005);
    }
    const mid = H.layers(pack,[32,-98],1,0,50);
    close(mid.fo,(3.79225171+8.15514107)/2,.002);
    close(pack.magnetic([32,-98]).gyro,41413.505*.00002799249,.0001);
    close(pack.magnetic([1,180]).modip,pack.magnetic([1,-180]).modip,1e-9);
});

test("June and December have opposite illumination at the poles and UTC noon is near Greenwich", () => {
    const summer = H.sun(Date.UTC(2026,5,21,12)), winter = H.sun(Date.UTC(2026,11,21,12));
    close(summer.decl,23.44,.03);
    close(winter.decl,-23.44,.03);
    close(summer.lon,0,1);
    close(H.altitude([90,-90],summer),summer.decl,1e-6);
    assert.ok(H.altitude([90,-90],winter)<0);
    const noon = { decl:0,lon:0,sin:0,cos:1 };
    close(H.foE([0,0],noon,66),139**.25,1e-6);
    close(H.foE([0,180],noon,66),(.004*(1+.021*66)**2)**.25,1e-6);
});

test("F2 hop uses the P.533 3000 km identity and imposes the 4000 km cap", () => {
    const f = {fo:6.2,m:3.25,gyro:1.23};
    const h = H.hopMUF(3000,f,3.5);
    assert.equal(h.dmax,4000);
    close(h.height,1490/3.25-176,1e-8);
    const factor = 3.25-.124+(3.25**2-4)*(.0215+.005*Math.sin(7.854/2-1.9635));
    close(h.muf,6.2*factor+1.23/8,1e-8);
    assert.equal(H.hopMUF(2000,{...f,fo:-1},2),null);
    assert.equal(H.hopMUF(2000,{...f,m:NaN},2),null);
});

test("multi-hop ceiling is reciprocal and all recommended samples meet the displayed planning margin", () => {
    const plan = H.forecast(pack,a,b,day,85), reverse = H.forecast(pack,b,a,day,85);
    close(plan.route.km,7648.15,.05);
    close(plan.route.bearing,41.5,.01);
    assert.equal(plan.hours.length,24);
    assert.equal(plan.hours[16].best[0],15);
    assert.equal(plan.hours[0].best[0],40);
    for(const r of plan.hours){
        close(r.muf,reverse.hours[r.hour].muf,.00001);
        assert.equal(r.muf,Math.min(...r.hops.map(p=>p.muf)));
        close(r.length*r.hops.length,plan.route.km,1e-6);
        assert.ok(r.hops.every(p=>p.takeoff>=0 && p.dmax>=r.length));
        close(r.target,.85*r.muf,1e-6);
        assert.equal(r.best,H.bands.findLast(([,f])=>f<=r.target));
    }
});

test("short path crosses the dateline, is defined at a pole and handles a long path", () => {
    const seam=H.path([20,179],[20,-179]);
    close(Math.abs(seam.point(.5)[1]),180,1e-7);
    close(H.path([90,95],[45,23]).point(.5)[1],23,.00001);
    assert.ok(H.forecast(pack,a,[35.6762,139.65],day,0).hours.every(r=>r.hops.length>=3));
    assert.ok(H.forecast(pack,a,[33.6,-97.25],day,0).hours.some(r=>!r.best));
});

test("solar inputs round trip and the band categories preserve cutoff boundaries", () => {
    for(const r of [0,20,85,100,160])close(H.r12(H.flux(r)),r,1e-8);
    const row={muf:10,target:8.5,best:[40,7.1]};
    assert.equal(H.status(row,7.1),"pick");
    assert.equal(H.status(row,8.5),"below");
    assert.equal(H.status(row,10),"edge");
    assert.equal(H.status(row,10.01),"above");
    assert.equal(H.status({muf:null},7.1),"unknown");
});

test("unusable scenarios and incomplete or corrupt packs fail clearly", () => {
    assert.throws(()=>H.forecast(pack,a,b,day,161),/sunspot/);
    assert.throws(()=>H.forecast(pack,a,b,NaN,50),/UTC/);
    assert.throws(()=>H.forecast(pack,[0,181],b,day,50),/longitude/);
    assert.throws(()=>H.path(a,a),/50 km/);
    assert.throws(()=>H.path([0,0],[0,180]),/Antipodes/);
    assert.throws(()=>H.unpack(bytes.subarray(1)),/pack/);
    const bad=Buffer.from(bytes);
    bad.writeDoubleLE(NaN,8);
    assert.throws(()=>H.unpack(bad),/coefficient/);
});
