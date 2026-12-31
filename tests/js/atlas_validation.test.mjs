import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = ["logic","geo","antenna","radio","environment","field","validation"].map(name=>
    readFileSync(new URL("../../src/radio_loadout/web/atlas/"+name+".js",import.meta.url),"utf8")).join("\n");
const {validationStudy,fieldEvidence,fieldAnalysis,fieldCSV} = runInNewContext(source+
    "\n({validationStudy,fieldEvidence,fieldAnalysis,fieldCSV})");
const site = {id:"local-A",local:true,output_hz:145e6,input_hz:144.4e6};
const config = {site:site.id,threshold:-100,siteThreshold:-115};
const row = (lat,measured,raw,extra={})=>({config,lat,lon:-97,measured,raw,dir:"down",key:"one",
    role:"check",area:"open",outcome:"unknown",residual:measured===null?null:measured-raw,...extra});
const model = (r,itm)=>itm&&r.short?null:{up:-115,down:-100,twoWay:itm,flags:0};
const fits = [32,32.1,32.2].map(lat=>row(lat,-98,-100,{role:"fit"}));

test("matching respects fit distances and environment, signed errors and threshold ties",()=>{
    const rows=[...fits,row(32.0001,-150,-100),row(32.3,-100,-103,{outcome:"worked"}),
        row(32.4,-104,-100,{outcome:"failed"}),row(32.5,-110,-105,{area:"woods"})];
    const data=validationStudy(rows,site,model,"open");
    assert.equal(data.excluded,1);
    assert.equal(data.offset,2);
    assert.equal(data.paired,2);
    const {atlas,itm,adjusted}=data.scores;
    assert.equal(atlas.paired.bias,-.5);
    assert.equal(atlas.paired.mae,3.5);
    assert.equal(atlas.paired.rmse,Math.sqrt(12.5));
    assert.equal(adjusted.paired.rmse,Math.sqrt(18.5));
    assert.equal(atlas.coverage.falseCoverage,1);
    assert.equal(atlas.coverage.missedCoverage,1);
    assert.equal(itm.coverage.hit,1);
    assert.equal(itm.twoWay.falseCoverage,1);
    assert.equal(atlas.twoWay.missedCoverage,1);
    assert.equal(adjusted.twoWay,null);
    assert.equal(data.observations.at(-1).use,"outside filter");
    assert.throws(()=>validationStudy([...rows,row(32.5,-110,-100,{key:"other"})],site,model));
});

test("unknown dBm is never a zero, a fit, a false negative or a substitute for contact evidence",()=>{
    const rows=[row(33,null,-80,{outcome:"worked"}),row(33.2,-100,-85,{short:true})];
    const data=validationStudy(rows,site,model);
    assert.equal(data.paired,0);
    assert.equal(data.scores.atlas.available.n,1);
    assert.equal(data.scores.atlas.paired,null);
    assert.equal(data.scores.itm.available,null);
    assert.equal(data.scores.itm.coverage.n,0);
    assert.equal(data.scores.itm.twoWay.hit,1);
    assert.equal(data.missingFraction,.5);
    assert.equal(data.itmUnavailable,1);
    assert.equal(data.scores.adjusted,undefined);
    assert.equal(fieldAnalysis(rows).before.n,1);
    assert.equal(validationStudy(fits,site,model).missingFraction,null);
    assert.equal(validationStudy([rows[0]],site,model).scores.atlas.available,null);
});

test("uplink uses site sensitivity and input frequency",()=>{
    const data=validationStudy([row(33,-114,-116,{dir:"up"})],site,model);
    assert.equal(data.frequencyHz,site.input_hz);
    assert.equal(data.threshold,-115);
    assert.equal(data.scores.itm.coverage.hit,1);
    assert.equal(data.scores.atlas.coverage.missedCoverage,1);
});

test("notebook accepts legacy data and checks fix times and reference points",()=>{
    assert.equal(fieldEvidence({}).outcome,"unknown");
    const time="2026-11-01T01:30";
    const gps={timestamp:Date.parse("2026-11-01T07:30:20Z"),offsetMinutes:360,accuracy:5,reference:{lat:33,lon:-97}};
    const data=fieldEvidence({gps,time});
    assert.equal(data.gps.timestamp,gps.timestamp);
    for(const patch of [{accuracy:-1},{accuracy:101},{offsetMinutes:300},{reference:{lat:33}},{timestamp:NaN}]){
        assert.throws(()=>fieldEvidence({time,gps:{...gps,...patch}}));
    }
    assert.throws(()=>fieldEvidence({outcome:"yes"}));
    const stats=validationStudy([row(33,-110,-110,data),row(33.1,-110,-110)],site,model);
    assert.equal(stats.gps.references,1);
    assert.equal(stats.gps.rmsErrorM,0);
    assert.equal(stats.gps.outside,0);
    const csv=fieldCSV([row(33,null,-110,{...data,method:"=A1",note:"Meter"})],[site],new Map());
    assert.match(csv,/"'=A1","unknown","2026-11-01T07:30:20.000Z"/);
    assert.match(csv,/"-110","",""/);
});

test("report identifies the exact bundled inputs and retains Atlas on ITM failure",()=>{
    const data=validationStudy([row(33,-100,-100,{outcome:"worked"})],site,(r,itm)=>{
        if(itm)throw Error("no ITM");
        return model(r,itm);
    });
    assert.equal(data.paired,0);
    assert.equal(data.scores.atlas.allCoverage.hit,1);
    assert.equal(data.scores.atlas.allTwoWay.missedCoverage,1);
    for(const [name,prefix] of Object.entries(data.assetSha256Prefixes)){
        const bytes=readFileSync(new URL("../../src/radio_loadout/web/atlas/"+name,import.meta.url));
        assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0,16),prefix);
    }
});
