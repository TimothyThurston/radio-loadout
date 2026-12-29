const gearForm=$('gearForm'),gearDialog=$('gearDialog');
const field=k=>gearForm.elements.namedItem(k);
let editing='station',draft;
for(const [k,[label]] of Object.entries(antennas))field('type').add(new Option(label,k));
for(const [k,[label]] of Object.entries(cableTypes))field('cable').add(new Option(label,k));
const heading=az=>wrapAz(Math.round(az*10)/10).toFixed(1)+'°';
const gainText=n=>(n>=0?'+':'')+n.toFixed(2);
function showGearLabel(){
 const short=a=>antennas[a.type][0]+(isBeam(a)?' '+heading(a.az):'');
 $('gearLabel').textContent=short(stationGear(rf.station))+' ↔ '+short(siteGear());
}
function hardwareRow(label,d,u,net=false){
 return '<tr'+(net?' class="totalGain"':'')+'><th>'+label+'</th><td>'+d+'</td><td>'+u+'</td></tr>';
}
function renderAntennaReadings(r){
 const {station,repeater}=rf.p.system;
 const st=endpointReport(station,r.stationAz),rp=endpointReport(repeater,r.siteAz);
 const details=(label,e)=>hardwareRow(label+' peak · dBi',gainText(e.a.peak),gainText(e.a.peak))+
   hardwareRow('Off-axis · dB',e.pattern.toFixed(2),e.pattern.toFixed(2))+
   hardwareRow('Coax · dB',e.down.coax.toFixed(2),e.up.coax.toFixed(2))+
   hardwareRow('Connections · dB',e.down.connectors.toFixed(2),e.up.connectors.toFixed(2))+
   hardwareRow(label+' net · dBi',gainText(e.downNet),gainText(e.upNet),true);
 $('antRows').innerHTML=details('Station',st)+details('Repeater',rp);
 $('aimReport').textContent='True bearing to repeater '+heading(st.az)+' · to station '+heading(rp.az)+'. Losses are shown as positive deductions.';
}
function polarPlot(a,target){
 const point=(b,r)=>[148+r*Math.sin(b*rad),107-r*Math.cos(b*rad)].map(v=>v.toFixed(2)).join(' ');
 const ray=(angle,color,dash='')=>'<path d="M148 107L'+point(angle,82)+'" stroke="'+color+'" stroke-width="1.6" stroke-dasharray="'+dash+'"/>';
 let html='<g stroke="#344c59" fill="none" stroke-width=".8">';
 for(let i=1;i<=4;i++)html+='<circle cx="148" cy="107" r="'+20.5*i+'"/>';
 for(let b=0;b<360;b+=30)html+='<path d="M148 107L'+point(b,82)+'"/>';
 const curve=Array.from({length:720},(_,j)=>point(j/2,82*(1-patternLoss(a,j/2)/40))).join('L');
 html+='</g><path d="M'+curve+'Z" stroke="#66edbf" fill="#38deae29" stroke-width="2"/>';
 if(isBeam(a))html+=ray(a.az,'#69f3c2');
 if(Number.isFinite(target))html+=ray(target,'#ffce6f','4 3')+'<circle cx="'+point(target,82).replace(' ','" cy="')+'" r="3.5" fill="#ffce6f"/>';
 html+='<circle cx="148" cy="107" r="2.6" fill="#fff"/><g fill="#c1d4dd" text-anchor="middle" font-size="11" font-weight="600"><text x="148" y="15">N</text><text x="244" y="111">E</text><text x="148" y="209">S</text><text x="51" y="111">W</text></g>';
 html+='<g fill="#97b2c1" font-size="10" text-anchor="middle" stroke="#10232d" stroke-width="3" paint-order="stroke"><text x="118" y="152">−20</text><text x="94" y="172">0 dB</text></g>';
 $('polar').innerHTML=html;
 $('polar').setAttribute('aria-label',(isBeam(a)?'Horizontal beam aimed at '+heading(a.az):'Uniform horizontal pattern')+(Number.isFinite(target)?', path bearing '+heading(target):''));
 $('beamTag').textContent=isBeam(a)?heading(a.az)+' true':'Omnidirectional';
 $('toward').textContent=Number.isFinite(target)?'Path '+heading(target):'No path';
}
function syncFields(){
 const omni=antennas[field('type').value][2]===360;
 const direct=field('cable').value==='direct',custom=field('cable').value==='custom';
 $('beamFields').hidden=omni;
 for(const key of ['width','az','cap'])field(key).disabled=omni;
 $('lineFields').hidden=direct;field('length').disabled=field('unit').disabled=direct;
 $('customRate').hidden=!custom;field('rate').disabled=!custom;
 $('cableRate').hidden=custom||direct;
 $('unitTag').textContent='('+field('unit').value+')';
 field('length').max=field('unit').value==='ft'?5000:1524;
}
function targetBearing(){
 return editing==='station'?rf.point?.stationAz:rf.point?.siteAz;
}
function editEnd(end){
 editing=end;
 for(const [k,v] of Object.entries(draft[end]))field(k).value=v;
 $('gearStation').setAttribute('aria-pressed',end==='station');
 $('gearRepeater').setAttribute('aria-pressed',end==='repeater');
 $('aim').textContent=end==='station'?'Aim at repeater':'Aim at station';
 $('aim').disabled=!Number.isFinite(targetBearing());
 $('endLabel').textContent=end==='station'?'Station':'Repeater';
 syncFields();previewGear();
}
function previewGear(){
 if(!gearForm.checkValidity()){
  $('gearResult').textContent='Check the highlighted values before applying.';
  $('gearRows').innerHTML='';$('polar').innerHTML='';$('cableRate').textContent='';
  return false;
 }
 const a=draft[editing];
 for(const k of Object.keys(a)){
  const input=field(k);
  if(!input.disabled)a[k]=input.type==='number'?input.valueAsNumber:input.value;
 }
 a.az=wrapAz(a.az);
 const system=antennaSystem(rf.site,draft.station,draft.repeater);
 const target=targetBearing(),e=endpointReport(system[editing],target??a.az);
 polarPlot(a,target);
 $('cableRate').textContent='↓ '+e.down.rate.toFixed(2)+' / ↑ '+e.up.rate.toFixed(2)+' dB per 100 ft';
 const pair=(name,d,u)=>hardwareRow(name,d.toFixed(2),u.toFixed(2));
 $('gearRows').innerHTML=pair('Peak · dBi',a.peak,a.peak)+pair('Coax · dB',e.down.coax,e.up.coax)+
  pair('Connectors · dB',e.down.connectors,e.up.connectors)+pair('Off-axis · dB',e.pattern,e.pattern)+
  hardwareRow(rf.point?'Net · dBi':'On-axis · dBi',gainText(e.downNet),gainText(e.upNet),true);
 if(rf.point){
  const v=linkReadings(withCorrection({...rf.p,system}),rf.point);
  $('gearResult').innerHTML='<strong style="color:'+twoColors[v.kind]+'">'+twoWayNames[v.kind]+'</strong> <span>↓ '+signed(v.dm)+' dB &nbsp; ↑ '+signed(v.um)+' dB</span>';
 }else $('gearResult').textContent='Select a valid station point to preview the link.';
 return true;
}
$('gearBtn').onclick=()=>{
 draft={station:{...stationGear(rf.station)},repeater:{...siteGear()}};
 $('gearStation').textContent='Station · '+profileNames[rf.station];
 $('gearRepeater').textContent='Repeater · '+nameOf(rf.site);
 $('gearContext').textContent='↓ '+mhz(rf.site)+' MHz downlink  ·  ↑ '+fmtHz(rf.site.input_hz)+' MHz uplink';
 editEnd('station');gearDialog.showModal();gearDialog.scrollTop=0;
};
$('gearClose').onclick=()=>gearDialog.close();
$('gearStation').onclick=()=>{if(gearForm.reportValidity()&&previewGear())editEnd('station')};
$('gearRepeater').onclick=()=>{if(gearForm.reportValidity()&&previewGear())editEnd('repeater')};
$('gearReset').onclick=()=>{
 draft[editing]=factoryAntenna(editing==='station'?rf.station:'site');
 editEnd(editing);
};
$('aim').onclick=()=>{
 if(Number.isFinite(targetBearing()))field('az').value=wrapAz(Math.round(targetBearing()*100)/100);
 previewGear();
};
$('polar').onclick=ev=>{
 if(field('az').disabled)return;
 const rect=$('polar').getBoundingClientRect();
 field('az').value=wrapAz(Math.round(Math.atan2(ev.clientX-rect.left-rect.width/2,rect.top+rect.height/2-ev.clientY)/rad));
 previewGear();
};
gearForm.oninput=ev=>{
 const k=ev.target.name,a=draft[editing];
 if(k==='type'){
  const preset=antennaPreset(field('type').value,a.az);
  for(const key of ['type','width','cap','peak']){a[key]=preset[key];field(key).value=a[key]}
 }
 if(k==='unit'&&a.unit!==field('unit').value){
  a.length=Number(field('length').value);
  field('length').value=+(a.length*(a.unit==='ft'?.3048:1/.3048)).toFixed(7);
  a.unit=field('unit').value;
 }
 if(k==='cable'&&a.cable==='direct'&&field('cable').value!=='direct'&&!a.length){
  field('length').value=a.unit==='ft'?50:15.24;
 }
 syncFields();previewGear();
};
gearForm.onsubmit=e=>{
 e.preventDefault();if(!previewGear())return;
 gear.stations[rf.station]={...draft.station};gear.sites[rf.site.id]={...draft.repeater};
 gearDialog.close();rf.p=paramsFor(rf.station);showGearLabel();
 for(const btn of $('stations').children){
  const id=btn.dataset.profile;
  btn.classList.toggle('edited',different(paramsFor(id),stationProfiles[id])||different(stationGear(id),factoryAntenna(id)));
 }
 updateModel();
};
