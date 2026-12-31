// Staged values live only in this tab. Closing the dialog discards edits.
const eqDefaults=kind=>({kind,capacity:kind==='bf'?bfPilot.memory_capacity:128,held:0,
 base:kind==='bf'?'site':'call',limit:kind==='bf'?null:6,alphabet:kind==='bf'?'keep':'az',
 rx:'144-148, 420-450',tx:'144-148, 420-450',watts:5,mode:'both',tones:'both'});
const eqSaved={bf:eqDefaults('bf'),custom:eqDefaults('custom')};
const eqKeys=['capacity','held','base','limit','alphabet','rx','tx','watts','mode','tones'];
const eqControl=key=>$('eq'+key[0].toUpperCase()+key.slice(1));
function eqValues(){
 const input={kind:$('eqKind').value};
 for(const key of eqKeys){
  const val=eqControl(key).value;
  input[key]=['capacity','held','limit','watts'].includes(key)?(val.trim()===''?null:Number(val)):val;
 }
 return input;
}
function eqPreview(){
 $('eqTones').disabled=$('eqMode').value==='DMR';
 const e=$('eqError');
 e.hidden=true;$('eqPreview').textContent='';
 try{
  const target=equipmentProfile(eqValues());
  if(target){
   const names=equipmentNames((trip.plan?.used.length?trip.plan.used.map(c=>c.site):disc.book.approved).slice(0,2),target);
   $('eqPreview').textContent=target.free.toLocaleString('en-US')+' free · '+equipmentBudget(disc.budget,target)+' of '+disc.budget+' requested trip channels available. '+
    (target.free?'Sample names · '+names.join(' / '):'Reserve fewer memories to build a loadout.');
  }
  return {target};
 }catch(err){e.hidden=false;e.textContent=err.message;return null}
}
function eqShow(reset=false){
 const kind=$('eqKind').value;
 $('eqGeneric').hidden=kind!=='generic';$('eqLimits').hidden=kind==='generic';
 $('eqPilot').hidden=kind!=='bf';$('eqCustom').hidden=kind!=='custom';
 $('eqCapacity').disabled=kind==='bf';$('eqReset').hidden=kind==='generic';
 const form=reset?eqDefaults(kind):eqSaved[kind]||eqDefaults('custom');
 for(const key of eqKeys)eqControl(key).value=String(form[key]??'');
 eqPreview();
}
$('eqEdit').onclick=()=>{
 $('eqKind').value=disc.device?.kind||'generic';eqShow();$('equipmentDialog').showModal();$('equipmentDialog').scrollTop=0;
};
$('eqClose').onclick=()=>$('equipmentDialog').close();
$('eqReset').onclick=()=>eqShow(true);
$('eqKind').onchange=()=>eqShow();
for(const key of eqKeys)eqControl(key).oninput=eqControl(key).onchange=eqPreview;
$('eqApply').onclick=()=>{
 const draft=eqPreview();
 if(!draft)return;
 disc.device=draft.target;
 if(disc.device)eqSaved[disc.device.kind]=eqValues();
 $('equipmentDialog').close();updateTrip();
};
function eqStart(){
 $('equipmentCard').hidden=!disc.on;$('eqResult').hidden=true;$('eqList').replaceChildren();
 $('eqName').textContent=disc.device?.label||'Generic · no hardware checks';
 $('discSave').textContent='Download RX loadout · JSON'+(disc.device?.kind==='bf'?' v2':'');
}
function eqRender(plan){
 const scan=disc.result,target=disc.device;
 if(!target)return;
 equipmentPlan(plan,target,scan.requested,disc.budget);
 const {names,watts}=plan.equipment;
 $('eqResult').hidden=false;
 $('eqStats').textContent=target.free+' free · '+plan.used.length+' planned · '+(target.free-plan.used.length)+' left · '+scan.rejected.length+' excluded';
 const notes=[];
 if(!target.free)notes.push('No free memory. Reduce the reserved count.');
 else if(scan.budget<disc.budget)notes.push('Limited to '+scan.budget+' of '+disc.budget+' requested.');
 if(scan.pool.some(s=>equipmentPower(s,target,scan.requested)<scan.requested))
  notes.push('Modeled uplink capped below '+scan.requested+' W.');
 notes.push(target.kind==='bf'?'Documented pilot · verify firmware and names.':'Custom limits · verify on your radio.');
 $('eqNotes').textContent=notes.join(' ');
 $('eqSummary').textContent='Review loadout · '+(dmrActive()?'DMR planning':target.kind==='bf'?'Builder v2':'Builder v1');
 const box=$('eqList');box.replaceChildren();
 function entry(title,detail,excluded=false){
  const row=document.createElement('article'),b=document.createElement('b'),span=document.createElement('span');
  b.textContent=title;span.textContent=detail;if(excluded)row.className='excluded';
  row.append(b,span);box.append(row);
 }
 plan.used.forEach(({site:s},i)=>entry(String(i+1).padStart(2,'0')+'  ·  '+names[i]+'  ·  '+mhz(s)+' MHz',
  s.callsign+' · '+s.mode+(s.dmr?' · '+dmrLabel(s):'')+' · '+watts[i]+' W modeled uplink'));
 if(!plan.used.length)entry('No draft channels','No receive-only file will be generated.');
 for(const {site:s,reasons} of scan.rejected.slice(0,24))
  entry(s.callsign+' · '+reasons.join(', '),'RX '+mhz(s)+' / TX '+displayMHz(s.input_hz)+' MHz · '+s.mode,true);
 if(scan.rejected.length>24)entry('More exclusions','Save the radio review for the complete list.');
 if(dmrActive())entry('DMR analysis','Review access in the Channel CSV. No codeplug or Builder transfer.');
 else entry('Receive-only draft','No transmit frequency, access tones or slot assignments are written. Save your existing Builder work before restoring.');
}
$('eqReport').onclick=()=>{
 if(disc.on&&trip.plan?.equipment&&!trip.drawing)discDownload(equipmentReport(trip.plan,disc.result,rf.station),'Atlas-Radio-Review');
};
