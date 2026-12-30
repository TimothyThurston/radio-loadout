// ATL-024. The net control operator monitors the assignments for every field team.
// Plan files contain user inputs only. Recompute every path against the current Network.
function emergencyPlan(raw){
 const check=(ok,message='Invalid exercise file.')=>{if(!ok)throw Error(message)};
 const shape=(obj,keys)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)));
 const label=(value,max,required=true)=>{
  check(typeof value==='string'&&value.length<=max&&
   !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)&&(max>100||!/[\t\n]/.test(value)),
   'Check the length and characters in the plan.');
  check(!required||value.trim(),'Enter a name for the exercise and each location.');
  return value.trim();
 };
 shape(raw,['version','title','period','notes','locations','fallbacks','primary','backup']);
 check(raw.version===1,'Unsupported emergency plan version.');
 check(Array.isArray(raw.locations)&&raw.locations.length>=1&&raw.locations.length<=24,'Use 1–24 operating locations.');
 const seen=new Set();
 const locations=raw.locations.map(l=>{
  shape(l,['name','role','lat','lon']);
  const name=label(l.name,48),key=name.toLowerCase();
  check(!seen.has(key),'Give each location a distinct name.');seen.add(key);
  check(Number.isFinite(l.lat)&&Math.abs(l.lat)<=85&&Number.isFinite(l.lon)&&Math.abs(l.lon)<=180,
   'Use decimal coordinates within ±85° latitude and ±180° longitude.');
  return {name,role:label(l.role,48,false),lat:l.lat,lon:l.lon};
 });
 check(Array.isArray(raw.fallbacks)&&raw.fallbacks.length<=2);
 const fallbacks=raw.fallbacks.map(f=>{
  shape(f,['name','hz','access']);
  check(Number.isSafeInteger(f.hz)&&f.hz>=1&&f.hz<1e10,'Check the simplex frequency.');
  return {name:label(f.name,32),hz:f.hz,access:label(f.access,64,false)};
 });
 check(fallbacks.length<2||fallbacks[0].hz!==fallbacks[1].hz,'Use different simplex frequencies.');
 const primary=label(raw.primary,96,false),backup=label(raw.backup,96,false);
 check(!backup||backup!==primary,'Choose different preferred repeaters.');
 return {version:1,title:label(raw.title,64),period:label(raw.period,80,false),notes:label(raw.notes,800,false),
  locations,fallbacks,primary,backup};
}
function emergencyHz(value){
 if(!/^\d{1,4}(?:\.\d{1,6})?$/.test(value.trim()))throw Error('Enter simplex MHz with up to six decimal places.');
 return Math.round(Number(value)*1e6);
}
const emergencyKey=s=>[s.id,s.output_hz,s.input_hz,s.latitude,s.longitude].join('/');
const emergencySameSite=(a,b)=>a.latitude===b.latitude&&a.longitude===b.longitude;
function emergencyAnalysis(plan,sites,scores,minimum,outage=''){
 const keys=sites.map(emergencyKey);
 const failed=sites[keys.indexOf(outage)];
 // Preserve planned assignments and promote the designated backup before re-ranking.
 const baseline=failed?emergencyAnalysis(plan,sites,scores,minimum):null;
 const active=sites.map((site,i)=>({site,i,key:keys[i]}))
  .filter(r=>!failed||!emergencySameSite(r.site,failed));
 // A known failure at either end rules out the channel even when the other end is missing.
 const rows=plan.locations.map((location,index)=>{
  let missing=0;
  const usable=[];
  for(const r of active){
   const a=scores[0][r.i],b=scores[index][r.i];
   if([a,b].some(m=>Number.isFinite(m)&&m<minimum))continue;
   if(!Number.isFinite(a)||!Number.isFinite(b)){missing++;continue}
   usable.push({...r,margin:Math.min(a,b)});
  }
  usable.sort((a,b)=>b.margin-a.margin||a.i-b.i);
  const before=baseline?.rows[index];
  const preferred=usable.find(r=>r.key===plan.primary);
  const reserve=usable.find(r=>r.key===plan.backup);
  const distinct=(a,b)=>!emergencySameSite(a.site,b.site)&&
   a.site.output_hz!==b.site.output_hz&&a.site.input_hz!==b.site.input_hz;
  const primary=(before&&usable.find(r=>r.key===before.primary?.key))||preferred||(before&&usable.find(r=>r.key===before.backup?.key))||
   (reserve&&usable.find(r=>distinct(r,reserve)))||usable[0];
  const alternatives=usable.filter(r=>distinct(r,primary));
  const backup=alternatives.find(r=>r.key===plan.backup)||alternatives[0];
  const state=backup?'dual':primary?'single':missing?'unknown':'gap';
  const changed=before&&(before.primary?.key!==primary?.key||before.backup?.key!==backup?.key);
  return {location,primary,backup,state,missing,previous:changed?before:null};
 });
 const counts={dual:0,single:0,gap:0,unknown:0};
 for(const row of rows)counts[row.state]++;
 return {rows,counts,failed,active};
}
