// ATL-025. Analytical and synthetic checks, deliberately separate from field validation.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const root = new URL("../../src/radio_loadout/web/atlas/", import.meta.url);
const src = ["logic","geo","antenna","radio","environment","field"].map(name =>
    readFileSync(new URL(name+".js",root),"utf8")).join("\n");
const api = runInNewContext(src+ `
    ({radioDefaults, txModel, pathModel, position, linkReadings, antennaPreset, antennaSystem,
      hardwareBudget, fieldAnalysis, environmentLoss, envDefaults})`);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+" vs "+b);

test("flat 1 km path gives the free-space reference in both directions and a 10 dB power step",()=>{
    const site = {latitude:0, longitude:0, output_hz:150000000, input_hz:450000000};
    const radio = {...api.radioDefaults, tx:50, rx:50, watts:1, stationWatts:10, siteGain:0, rxGain:0, extra:0};
    const model = api.txModel(site,{height:()=>100},radio);
    const end = api.position(0,180/(Math.PI*3958.7613*1.609344));
    const link = api.pathModel(model,...end);
    near(link.dif,0);
    near(link.upDif,0);
    // Friis in linear power with wavelengths c/f. Convert the result to dBm once.
    const reference = (mW,hz) => 10*Math.log10(mW*(299792458/hz/(4*Math.PI*1000))**2);
    const result = api.linkReadings(radio,link);
    near(result.down,reference(1000,150e6));
    near(result.up,reference(10000,450e6));
    const more = api.linkReadings({...radio,stationWatts:100},link);
    near(more.up-result.up,10);
    near(more.down,result.down);
    assert.equal(api.pathModel(model,...api.position(0,0)),null);
});

test("Yagi half-power direction, 30.48 m of coax and two connectors debit the proper link",()=>{
    const station = {...api.antennaPreset("yagi",350), cable:"lmr240", unit:"m", length:30.48, count:2, each:.2};
    const system = api.antennaSystem({output_hz:150e6,input_hz:450e6},station,api.antennaPreset("vertical"));
    near(api.hardwareBudget(system,false,0,350),9+3-3-.4);
    near(api.hardwareBudget(system,true,0,20),9+3-5.3-.4-3);
});

test("a fixed loss is applied once and cannot turn into a clutter gain",()=>{
    const p = {...api.radioDefaults,env:{...api.envDefaults,mode:"fixed",fixed:17}};
    const ctx = {siteRoof:0,stationRoof:0,siteDepth:100,stationDepth:100};
    near(api.environmentLoss(p,ctx,146e6,20,0).total,17);
    const clutter = api.environmentLoss({...p,env:api.envDefaults},
        {...ctx,stationRoof:15,siteDepth:0,stationDepth:0},146e6,70,0);
    assert.ok(clutter.total>=0 && clutter.credit<=clutter.stationClutter);
});

test("calibration groups repeats, excludes holdouts near any fit and can expose worse predictions",()=>{
    const row = (lat,residual,role="fit") => ({lat,lon:-97,residual,role});
    const training = [row(32,1),row(32.0007,3),row(32.1,3),row(32.2,4)];
    assert.equal(api.fieldAnalysis(training.slice(0,3)).offset,null);
    const data = api.fieldAnalysis([...training,row(32.0014,99,"check"),row(32.3,-1,"check"),row(32.4,1,"check")]);
    assert.equal(data.fit.n,3);
    near(data.offset,3);
    assert.equal(data.excluded.size,1);
    assert.equal(data.before.n,2);
    near(data.before.rmse,1);
    near(data.after.rmse,Math.sqrt(10));
    near(data.after.bias,-3);
});
