import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";

const root = new URL("../../src/radio_loadout/web/atlas/",import.meta.url);
const read = name => readFileSync(new URL(name,root));
const modules = ["logic","geo","radio","antenna","environment","itm","network","region"];
const source = modules.map(k=>read(k+".js").toString()).join("\n");
const wasm = new WebAssembly.Instance(new WebAssembly.Module(read("itm.wasm")),{env:Math}).exports;
const api = runInNewContext(source+`
 itmRuntime=itmEngine(wasm);
 ({radioDefaults, factoryAntenna,antennaSystem,envDefaults,itmDefaults,networkLayer,networkCombine,netFootprint,
   txModel,makeDEM,rfGrid,regionGrid,position,gridX,gridY,terrainScale,regionKey})
`,{wasm});
const cover=gunzipSync(read("dfw-cover.gz")), dem=api.makeDEM(gunzipSync(read("dfw-dem.gz")));
const site={latitude:32.93,longitude:-97.16,output_hz:145e6,input_hz:144.4e6};
const system=api.antennaSystem(site,{...api.factoryAntenna("mobile"),width:75,cap:20,az:315},api.factoryAntenna("site"));

for (const itm of [null,api.itmDefaults]) {
    test("nonsequential strips preserve all "+(itm?"ITM":"Atlas")+" values, unknowns and classifications",()=>{
        const p={...api.radioDefaults,itm,env:api.envDefaults,system,cover,upAdjust:1.5,downAdjust:-2};
        const tx=api.txModel(site,dem,p),size=35;
        const foot=api.netFootprint([site.latitude,site.longitude],12,size);
        for(const create of [n=>api.rfGrid(tx,12,size,n),n=>api.networkLayer(foot,tx,n)]){
            const reference=create(size),assembled=create(size);
            for(let j=0;j<size;j++)reference.row(j);
            for(const [start,rows] of [[16,16],[32,3],[0,16]]){
                const strip=create(rows);
                for(let j=0;j<rows;j++)strip.row(start+j,j);
                for(const [k,a] of Object.entries(strip))if(ArrayBuffer.isView(a))assembled[k].set(a,start*size);
            }
            for(const [k,a] of Object.entries(reference)){
                if(ArrayBuffer.isView(a))assert.deepEqual(assembled[k],a,k);
            }
            if(reference.scores){
                assert.ok(reference.scores.some(Number.isFinite));
                const expected=api.networkCombine(foot,[reference,reference],10);
                const actual=api.networkCombine(foot,[assembled,reference],10);
                assert.deepEqual(actual,expected);
                assert.ok(actual.totals.unknown>0);
                assert.equal(actual.wins[1],0);
            }
        }
    });
}

test("regional interpolation agrees with direct reads across the DFW eastern boundary",()=>{
    const cache=new Map([[api.regionKey(477,822),{h:new Int16Array(65536).fill(123)}]]);
    const grid=api.regionGrid(dem,cover,cache);
    for(const col of [40,2558,2559]){
        const x=(col+.25-api.gridX)/api.terrainScale,y=(12.5-api.gridY)/api.terrainScale;
        const sample=j=>{
            const i=2560*j+col;
            return dem[i]*.75+(col===2559?123:dem[i+1])*.25;
        };
        assert.ok(Math.abs(grid.height(x,y)-(sample(12)+sample(13))/2)<1e-7);
        if(col===2559)assert.ok(Number.isNaN(api.regionGrid(dem,cover,new Map()).height(x,y)));
    }
});
