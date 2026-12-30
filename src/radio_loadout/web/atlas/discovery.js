// ATL-010. Catalog adapter and route planning are independent of the DOM.
const practiceBook={schema_version:1,records:[...sites,...[
 [32.565,-97.319],[32.224,-97.149],[31.824,-97.098],[31.426,-97.198],
 [31.069,-97.442],[30.6634,-97.6772],[30.413,-97.728]
].map(([latitude,longitude],i)=>{
 const uhf=i%2===1,output_hz=(uhf?444111000:146111000)+i*100000;
 return {id:'practice-south-'+(i+1),callsign:'TEST2'+(i+1),site_name:'SYNTH SOUTH '+(i+1),
  latitude,longitude,output_hz,input_hz:output_hz-(uhf?5000000:600000),band:uhf?'70cm':'2m',
  mode:i%3===1?'NFM':'FM',source_ref:'Atlas synthetic route fixture',review_status:'approved',last_verified_on:'2026-12-28'};
})]};
function directoryRead(book,today=new Date().toISOString().slice(0,10)){
 const only=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k));
 const line=(v,n)=>typeof v==='string'&&v.trim().length&&[...v.trim()].length<=n&&!/[\r\n\0]/.test(v);
 const validTone=t=>t==null||(t.kind==='ctcss'&&only(t,['kind','frequency_hz'])&&Number.isFinite(t.frequency_hz)&&t.frequency_hz>50&&t.frequency_hz<300)||
  (t.kind==='dcs'&&only(t,['kind','code','polarity'])&&typeof t.code==='string'&&/^[0-7]{3}$/.test(t.code)&&['N','R'].includes(t.polarity));
 tripAssert(only(book,['schema_version','records'])&&[1,2].includes(book.schema_version)&&Array.isArray(book.records)&&book.records.length<=10000,'Choose a Radio Loadout v1 or Atlas v2 catalog with at most 10,000 records.');
 const ids=new Set(),approved=[];
 const fields='id callsign site_name source_ref latitude longitude band mode input_hz output_hz input_tone output_tone review_status last_verified_on'.split(' ');
 for(const [i,s] of book.records.entries()){
  const check=(ok,msg)=>tripAssert(ok,'Record '+(i+1)+' · '+msg);
  const digital=book.schema_version===2&&s?.mode==='DMR';
  check(only(s,digital?[...fields,'dmr']:fields),'Check the record fields.');
  if(digital)check(dmrAccess(s.dmr)&&s.input_tone==null&&s.output_tone==null,
   'Check DMR network, talkgroup, color code (0–15) and slot (1 or 2). Leave tones empty.');
  check(typeof s.id==='string'&&s.id.length<=48&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.id)&&!ids.has(s.id),'Use a unique lowercase ID.');ids.add(s.id);
  check(typeof s.callsign==='string'&&/^[A-Z0-9]{1,12}(?:[/][A-Z0-9]{1,6})?$/.test(s.callsign)&&line(s.site_name,32)&&line(s.source_ref,512),'Check callsign, site name and source.');
  check(bounded(s.latitude,-90,90)&&bounded(s.longitude,-180,180),'Check coordinates.');
  const freq=v=>Number.isInteger(v)&&(s.band==='2m'?bounded(v,144000000,148000000):s.band==='70cm'&&bounded(v,420000000,450000000));
  check(freq(s.input_hz)&&freq(s.output_hz)&&s.input_hz!==s.output_hz&&(digital||['FM','NFM'].includes(s.mode)),'Check band, mode and both frequencies in Hz.');
  check(validTone(s.input_tone)&&validTone(s.output_tone),'Check CTCSS or DCS tone fields.');
  const d=s.last_verified_on;
  check(['approved','pending','rejected'].includes(s.review_status)&&(d===null?s.review_status!=='approved':
   typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>='0001-01-01'&&d<=today&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)),'Check review status and verification date.');
  if(s.review_status!=='approved')continue;
  const practice=/synthetic/i.test(s.source_ref)||practiceBook.records.some(p=>p.id===s.id);
  approved.push({...s,site_name:s.site_name.trim(),source_ref:s.source_ref.trim(),recordId:s.id,id:'dir-'+s.id,
   rawCall:s.callsign,directory:true,regional:true,practice,watts:20,tx:45});
 }
 tripAssert(approved.length,'No approved records. The current directory is unchanged.');
 tripAssert(approved.every(s=>s.practice===approved[0].practice),'Keep practice and non-practice records in separate files.');
 const unique=directoryUnique(approved);
 return {version:book.schema_version,records:book.records.filter(s=>s.review_status==='approved'),approved:unique,practice:approved[0].practice,skipped:book.records.length-approved.length,
  duplicates:approved.length-unique.length};
}
// Exact radio/site matches retain all source references. A shared output alone
// is a channel conflict, not evidence that two sites are the same repeater.
function directoryUnique(records){
 const groups=new Map(),calls=new Map(),outputs=new Map();
 const toneKey=t=>!t?null:t.kind==='ctcss'?[t.kind,t.frequency_hz]:[t.kind,t.code,t.polarity];
 for(const s of records){
  const key=JSON.stringify([s.rawCall,s.latitude,s.longitude,s.output_hz,s.input_hz,s.mode,
   toneKey(s.input_tone),toneKey(s.output_tone),s.dmr?.network,s.dmr?.talkgroup,s.dmr?.slot,s.dmr?.color_code]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(s);
 }
 const unique=[];
 for(const group of groups.values()){
  group.sort((a,b)=>b.last_verified_on.localeCompare(a.last_verified_on)||(a.recordId<b.recordId?-1:1));
  const s=group[0],n=(calls.get(s.rawCall)||0)+1;
  calls.set(s.rawCall,n);
  outputs.set(s.output_hz,(outputs.get(s.output_hz)||0)+1);
  const references=group.map(({recordId,source_ref,last_verified_on})=>({recordId,source_ref,last_verified_on}));
  unique.push({...s,references,callsign:s.rawCall+(n===1?'':'-'+n)});
 }
 return unique.map(s=>({...s,sharedOutput:outputs.get(s.output_hz)>1}));
}
// Reject blocks by triangle inequality. Project onto each remaining finite great-circle arc.
function discoverRoute(...args){
 const run=directoryScan(...args);
 let step;
 do{step=run.next()}while(!step.done);
 return step.value;
}
function* directoryScan(g,records,{radius,band,mode,dmr,device=null}){
 const blocks=[],matches=[],rejected=[];
 for(let i=0;i<g.legs.length;){
  const start=i;
  do{i++}while(i<g.legs.length&&i-start<128&&g.miles[i]-g.miles[start]<10);
  blocks.push({start,end:i,span:g.miles[i]-g.miles[start]});
 }
 let checked=0;
 for(const s of records){
  if(++checked%8===0)yield checked;
  if(s.review_status!=='approved'||(band!=='all'&&s.band!==band)||(mode!=='all'&&s.mode!==mode))continue;
  // The existing combined filter covers analog modes only.
  if(s.mode==='DMR'&&(mode!=='DMR'||!dmrMatches(s,dmr)))continue;
  let near=Infinity,mile=0;
  for(const b of blocks){
   if(distance(g.vertices[b.start],s)>Math.min(near,radius)+b.span+1e-8)continue;
   for(let i=b.start;i<b.end;i++){
    const l=g.legs[i],d=distance(l.from,s)/earth,angle=(bearingAngle(l.from,s)-l.heading)*rad;
    const along=earth*Math.atan2(Math.sin(d)*Math.cos(angle),Math.cos(d));
    const dist=along<=0?earth*d:along>=l.mi?distance(g.vertices[i+1],s):earth*Math.asin(Math.min(1,Math.abs(Math.sin(d)*Math.sin(angle))));
    if(dist<near){near=dist;mile=l.start+Math.max(0,Math.min(l.mi,along))}
   }
  }
  if(near<=radius+1e-8){
   const site={...s,near,mile},check=equipmentCheck(s,device);
   if(check.reasons.length)rejected.push({site,reasons:check.reasons});
   else matches.push(site);
  }
 }
 matches.sort((a,b)=>a.near-b.near||a.id.localeCompare(b.id));
 // Round-robin across equal-length route sectors to avoid filling the pool at one end.
 const sectors=Array.from({length:24},()=>[]),pool=[];
 for(const s of matches)sectors[Math.min(23,Math.floor(24*s.mile/g.length))].push(s);
 for(let row=0;pool.length<Math.min(24,matches.length);row++){
  for(const sector of sectors)if(sector[row]&&pool.length<24)pool.push(sector[row]);
 }
 pool.sort((a,b)=>a.mile-b.mile||a.id.localeCompare(b.id));
 return {pool:device?.free===0?[]:pool,total:matches.length+rejected.length,eligible:matches.length,rejected};
}
function chooseDirectory(pool,samples,minimum,budget){
 tripAssert(pool.length<=24&&Number.isInteger(budget)&&bounded(budget,1,8),'Choose one to eight channels.');
 const groups=new Map(),stats=pool.map(site=>({site,pass:0,missing:0,quality:0}));
 // tripSamples has equal spacing and half-weight endpoint cells.
 for(const [k,r] of samples.entries()){
  let good=0,missing=0;
  const weight=k===0||k===samples.length-1?1:2;
  stats.forEach((st,i)=>{
   if(r.excluded[i])return;
   const score=r.links[i]?.score;
   if(!Number.isFinite(score)){missing|=1<<i;st.missing+=r.end-r.start}
   else if(score>=minimum){good|=1<<i;st.pass+=r.end-r.start;st.quality+=weight*score}
  });
  if(!good)continue;
  const key=good*16777216+missing;
  if(!groups.has(key))groups.set(key,{good,missing,w:0});
  groups.get(key).w+=weight;
 }
 const cells=[...groups.values()],conflicts=pool.map(s=>pool.reduce((m,t,i)=>s.output_hz===t.output_hz?m|(1<<i):m,0));
 const viable=stats.flatMap((s,i)=>s.pass?[i]:[]);
 const exact=viable.length<=12&&cells.length*2**viable.length<=6000000;
 let best={mask:0,n:0,covered:0,backup:0,quality:0};
 function consider(mask,n,quality){
  let covered=0,backup=0;
  for(const r of cells){
   const ok=r.good&mask;
   if(!ok||(r.missing&mask))continue;
   covered+=r.w;if(ok&(ok-1))backup+=r.w;
  }
  if(covered!==best.covered?covered>best.covered:backup!==best.backup?backup>best.backup:n!==best.n?n<best.n:quality>best.quality)
   best={mask,n,covered,backup,quality};
 }
 function extend(start,mask,n,q){
  if(n>=budget)return;
  for(let k=start;k<viable.length;k++){
   const i=viable[k];if(mask&conflicts[i])continue;
   const next=mask|(1<<i),quality=q+stats[i].quality;
   consider(next,n+1,quality);
   if(exact)extend(k+1,next,n+1,quality);
  }
 }
 do{
  const before=best.mask;
  extend(0,before,best.n,best.quality);
  if(exact||best.mask===before)break;
 }while(best.n<budget);
 // Greedy additions can become redundant after later choices.
 if(!exact){
  let changed;
  do{
   changed=false;
   for(const i of viable)if(best.mask&(1<<i)){
    const old=best;
    consider(best.mask^(1<<i),best.n-1,best.quality-stats[i].quality);
    if(old!==best)changed=true;
   }
  }while(changed);
 }
 const indices=[];
 stats.forEach((s,i)=>{
  s.selected=!!(best.mask&(1<<i));s.conflict=!!(best.mask&conflicts[i]);
  if(s.selected)indices.push(i);
 });
 // With no usable output, retain measurements for diagnostics only. No channel is exported.
 if(!indices.length)for(let i=0;i<Math.min(pool.length,8);i++)indices.push(i);
 const rows=samples.map(r=>regionReason({...r,links:indices.map(i=>r.links[i]),excluded:indices.map(i=>!!r.excluded[i])}));
 return {indices,rows,stats,exact};
}
function directoryDraft(plan){
 tripAssert(plan.used.length>0,'No qualifying channels.');
 tripAssert(!plan.used.some(c=>c.site.mode==='DMR'),'DMR plans are for analysis only. Use the channel CSV.');
 return equipmentDraft(plan,{format:'radio-loadout',version:1,channels:plan.used.map(({site:s})=>({
  name:s.site_name,receive_frequency_mhz:(s.output_hz/1e6).toFixed(6),receive_only:true,
  transmit_frequency_mhz:'',mode:s.mode,tone_mode:'none',
  comment:(s.practice?'Fictional practice only - do not program':'RX draft - verify site and access')+' | '+(s.rawCall||s.callsign)+' | '+s.recordId
 }))});
}
