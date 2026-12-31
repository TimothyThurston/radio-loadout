// ATL-011. The station supplies the requested link budget. The target radio limits it.
// The only named profile is generated from Radio Loadout's documented pilot.
function equipmentRanges(input,modes,max_power_watts=null){
 const parts=String(input).split(',');
 tripAssert(parts.length<=8,'Use up to eight frequency ranges per direction.');
 return parts.map(part=>{
  const pair=part.trim().split(/\s*[-–]\s*/);
  tripAssert(pair.length===2&&pair.every(x=>/^\d{1,4}(?:\.\d{1,6})?$/.test(x)),'Use MHz ranges such as 144-148, 420-450.');
  const [lower_hz,upper_hz]=pair.map(v=>Math.round(Number(v)*1e6));
  tripAssert(lower_hz>0&&lower_hz<=upper_hz,'Check the lower and upper frequencies.');
  return {lower_hz,upper_hz,modes,max_power_watts};
 });
}
function equipmentProfile(input){
 const kind=input.kind;
 if(kind==='generic')return null;
 tripAssert(['bf','custom'].includes(kind),'Unknown target radio.');
 const pilot=kind==='bf';
 const integer=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
 const capacity=pilot?bfPilot.memory_capacity:input.capacity;
 tripAssert(integer(capacity,1,99999),'Enter a memory capacity from 1 to 99,999.');
 tripAssert(integer(input.held,0,capacity),'Used and reserved memories must fit within capacity.');
 tripAssert(input.limit===null||integer(input.limit,1,32),'Enter a name limit from 1 to 32 or leave it blank.');
 tripAssert(['site','call'].includes(input.base)&&['keep','az','dash'].includes(input.alphabet),'Check naming preferences.');
 const shared={kind,capacity,held:input.held,free:capacity-input.held,limit:input.limit,base:input.base,alphabet:input.alphabet};
 if(pilot)return {...shared,label:'BF-F8HP PRO · US V0.53',id:bfPilot.profile_id,revision:bfPilot.revision,
  rx:bfPilot.receive_bands,tx:bfPilot.transmit_bands,tones:bfPilot.tone_modes};
 const modes=input.mode==='both'?['FM','NFM']:[input.mode];
 tripAssert(modes.every(m=>['FM','NFM','DMR'].includes(m)),'Choose a supported radio mode.');
 tripAssert(['both','CTCSS','DCS','none'].includes(input.tones),'Choose the supported access tones.');
 tripAssert(bounded(input.watts,.1,500),'Use a power ceiling between 0.1 and 500 W.');
 return {...shared,label:input.mode==='DMR'?'Custom DMR':'Custom analog',id:input.mode==='DMR'?'custom-dmr':'custom-analog',revision:null,
  rx:equipmentRanges(input.rx,modes),tx:equipmentRanges(input.tx,modes,input.watts),
  tones:input.mode==='DMR'?[]:input.tones==='both'?['CTCSS','DCS']:input.tones==='none'?[]:[input.tones]};
}
function equipmentCheck(site,device){
 if(!device)return {reasons:[],ceiling:null};
 const inRange=(f,b)=>f>=b.lower_hz&&f<=b.upper_hz;
 const rx=device.rx.filter(b=>inRange(site.output_hz,b));
 const tx=device.tx.filter(b=>inRange(site.input_hz,b));
 const reasons=[];
 if(!rx.length)reasons.push('RX range');
 if(!tx.length)reasons.push('TX range');
 const supports=b=>b.modes.includes(site.mode);
 if((rx.length&&!rx.some(supports))||(tx.length&&!tx.some(supports)))reasons.push(site.mode+' mode');
 // Only the repeater's required input tone affects access. RX tone squelch stays off.
 if(site.input_tone&&!device.tones.includes(site.input_tone.kind.toUpperCase()))reasons.push(site.input_tone.kind.toUpperCase()+' access');
 const ceilings=tx.filter(supports).map(b=>b.max_power_watts);
 return {reasons,ceiling:ceilings.length&&ceilings.every(Number.isFinite)?Math.max(...ceilings):null};
}
function equipmentBudget(budget,device){
 return device?Math.min(budget,device.free):budget;
}
function equipmentPower(site,device,requested){
 const {ceiling,reasons}=equipmentCheck(site,device);
 tripAssert(!reasons.length,'A selected site is outside the active profile.');
 return ceiling===null?requested:Math.min(requested,ceiling);
}
function equipmentNames(list,device){
 const used=new Set();
 return list.map(s=>{
  let base=device.base==='call'?s.rawCall||s.callsign:s.site_name;
  if(device.alphabet!=='keep'){
   base=base.normalize('NFKD').toUpperCase().replace(/[\u0300-\u036f]/g,'')
    .replace(device.alphabet==='az'?/[^A-Z0-9]/g:/[^A-Z0-9 -]/g,'').trim();
  }
  if(!base)base='CH';
  const chars=Array.from(base),max=device.limit??Math.max(32,chars.length);
  // Callsign suffixes often distinguish sites. Preserve both ends when shortening.
  function fit(n){
   if(device.base!=='call'||chars.length<=n||n===0)return chars.slice(0,n).join('').trim();
   return chars.slice(0,Math.floor(n/2)).concat(chars.slice(-Math.ceil(n/2))).join('').trim();
  }
  let name=fit(max);
  // Up to eight route channels. Even one-character names can be made unique.
  for(let n=1;used.has(name.toUpperCase());n++){
   const tail=String(n);
   name=fit(max-tail.length)+tail;
  }
  used.add(name.toUpperCase());return name;
 });
}
function equipmentPlan(plan,device,requested,budget){
 if(!device)return;
 const list=plan.used.map(c=>c.site);
 tripAssert(list.length<=equipmentBudget(budget,device),'Channel allocation exceeds available memories.');
 plan.equipment={device,requested,budget,names:equipmentNames(list,device),
  watts:list.map(s=>equipmentPower(s,device,requested))};
}
function equipmentDraft(plan,base){
 const info=plan.equipment;
 if(!info)return base;
 const {device,names}=info;
 tripAssert(base.channels.length===names.length&&names.length<=equipmentBudget(info.budget,device),'Review the current memory budget.');
 base.channels.forEach((c,i)=>{c.name=names[i]});
 if(device.kind==='bf')Object.assign(base,{version:2,radio_profile:{profile_id:device.id,revision:device.revision},settings_plan:{catalog_revision:bfPilot.catalog_revision,recommendation_id:bfPilot.recommendation_id,entries:{}}});
 return base;
}
function equipmentReport(plan,scan,station){
 const {device,names,watts,requested,budget}=plan.equipment;
 return {format:'atlas-radio-review',version:1,source:plan.directorySource,...(plan.itm?itmColumns(plan.itm):{}),station,requested_watts:requested,
  target:device,hardware_verified:false,unassigned_memories:device.free-plan.used.length,
  ...(plan.dmr?{planning_only:true,dmr:plan.dmr}:{export_receive_only:true}),
  requested_channels:budget,effective_channels:plan.budget,
  radius_mi:plan.radius,minimum_db:plan.minimum,method:plan.method,nearby:scan.total,tested:scan.pool.length,
  miles:{route:plan.length,covered:plan.covered,backup:plan.redundant,gap:plan.gap,unknown:plan.unknown},
  channels:plan.used.map(({site:s,first,primary,backup},i)=>({order:i+1,name:names[i],id:s.recordId,callsign:s.rawCall,references:s.references,
   rx_hz:s.output_hz,mode:s.mode,...(s.dmr?{dmr:s.dmr}:{}),modeled_uplink_watts:watts[i],first_mile:first,primary_mi:primary,backup_mi:backup})),
  excluded:scan.rejected.map(({site,reasons})=>({id:site.recordId,callsign:site.rawCall,reasons}))};
}
