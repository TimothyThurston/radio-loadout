import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../../src/radio_loadout/web/atlas/emergency.js",import.meta.url),"utf8");
const { analyze, key, parse, hz } = runInNewContext(source+
    "\n({ analyze:emergencyAnalysis, key:emergencyKey, parse:emergencyPlan, hz:emergencyHz })");
const locations = ["Control","One"].map((name,i)=>({name,role:"",lat:32+i,lon:-97}));
const plan = {version:1,title:"Test",period:"",notes:"",locations,fallbacks:[],primary:"",backup:""};
const sites = [1,2,3].map(i=>({id:"s"+i,latitude:32+i,longitude:-96,output_hz:145000000+i,input_hz:144400000+i}));
const [a,b,c] = sites;
const run = (scores,options={},outage="",list=sites)=>analyze({...plan,...options},list,scores,6,outage);

test("both endpoints must clear the two-way threshold on the same repeater",()=>{
    const result=run([[12,0,5.999],[3,22,21]]);
    assert.equal(result.rows[0].state,"single");
    assert.equal(result.rows[1].state,"gap");
    assert.equal(result.counts.gap,1);
    const r=run([[7,10,6],[20,9,14]]).rows[1];
    assert.equal(r.primary.site,b);
    assert.equal(r.primary.margin,9);
    assert.equal(r.backup.site,a);
    assert.equal(run([[6,6,6],[6,6,6]]).rows[1].primary.site,a);
});

test("unresolved data never supplies redundancy or masks a known failure",()=>{
    const field=(one,two)=>run([one,two]).rows[1];
    assert.equal(field([10,12,20],[null,NaN,0]).state,"unknown");
    assert.equal(field([5,null,4],[null,3,6]).state,"gap");
    const single=field([10,null,5],[9,10,7]);
    assert.equal(single.state,"single");
    assert.equal(single.missing,1);
    assert.equal(single.backup,undefined);
    assert.equal(field([8,8,8],[7,6,null]).state,"dual");
});

test("a nominal alternate must differ by site, input and output",()=>{
    const scores=[[10,8],[10,8]];
    for(const other of [{...b,latitude:a.latitude},{...b,input_hz:a.input_hz},{...b,output_hz:a.output_hz}]){
        assert.equal(run(scores,{},"",[a,other]).rows[1].state,"single");
    }
    const r=run(scores,{},key(a),[a,{...b,latitude:a.latitude}]);
    assert.equal(r.counts.gap,2);
    assert.equal(r.active.length,0);
});

test("outage promotes the designated backup and leaves unaffected pairs intact",()=>{
    const scores=[[12,11,8],[12,11,9]];
    const prefs={primary:key(b),backup:key(c)};
    const changed=run(scores,prefs,key(b)).rows[1];
    assert.equal(changed.primary.site,c);
    assert.equal(changed.backup.site,a);
    assert.equal(changed.previous.primary.site,b);
    const same=run(scores,prefs,key(a)).rows[1];
    assert.equal(same.primary.site,b);
    assert.equal(same.previous,null);
    assert.equal(run(scores,{backup:key(a)}).rows[1].backup.site,a);
    assert.equal(run(scores,{primary:key({...b,input_hz:10})}).rows[1].primary.site,a);
    assert.equal(run([[12,5,2],[10,11,10]],{},key(a)).rows[1].state,"gap");
});

test("bounded plan input round-trips without trusting calculated results or executable markup",()=>{
    const f={name:"Example",hz:hz("145.000001"),access:"<demo>"};
    assert.equal(f.hz,145000001);
    const valid={...plan,fallbacks:[f]};
    assert.equal(JSON.stringify(parse(valid)),JSON.stringify(valid));
    for(const patch of [
        {version:2},{locations:[]},{locations:Array(25).fill(locations[0])},
        {locations:[locations[0],{...locations[1],name:" control "}]},
        {locations:[{...locations[0],lat:null}]},{locations:[{...locations[1],lon:181}]},
        {scores:[10]},{primary:key(a),backup:key(a)},{notes:"a".repeat(801)},
        {title:"  "},{period:"one\ntwo"},{fallbacks:[f,f]},{fallbacks:[{...f,hz:1.1}]}
    ])assert.throws(()=>parse({...plan,...patch}));
    for(const value of ["NaN","1e2","146.0000001","145MHz","-5",""])assert.throws(()=>hz(value));
});
