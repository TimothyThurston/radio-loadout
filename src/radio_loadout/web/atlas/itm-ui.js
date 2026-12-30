let activeITM=null;
function applyPropagation(settings){
 activeITM=settings;
 const label=settings?'Longley–Rice · '+settings.reliability+'% R · '+settings.confidence+'% C':'Atlas · Knife edge';
 for(const button of document.querySelectorAll('.propagation')){
  button.querySelector('strong').textContent=label;
  button.classList.toggle('advanced',!!settings);
 }
}
function itmCompare(r){
 const box=$('itmCompare');
 box.hidden=!r.itm;
 if(!r.itm)return;
 const {down,up}=r.itm;
 const line=(label,d,u)=>'<tr><th>'+label+'</th><td>'+d.toFixed(2)+'</td><td>'+u.toFixed(2)+'</td></tr>';
 $('itmRows').innerHTML=line('Atlas',r.classic,r.upClassic)+line('Longley–Rice',r.loss,r.upLoss)+
  line('ITM − Atlas',r.loss-r.classic,r.upLoss-r.upClassic);
 $('itmMechanism').textContent='ITM · ↓ '+down.mode+' · ↑ '+up.mode;
 $('itmGeometry').hidden=!(r.obscured&&(down.mode==='Line of sight'||up.mode==='Line of sight'));
 $('itmTerrain').textContent='Terrain irregularity '+down.deltaH.toFixed(1)+' m · Surface refractivity '+down.ns.toFixed(1)+' N-units';
 $('itmWarnings').textContent=itmWarnings(down.flags|up.flags);
}
function itmWarnings(flags){
 if(!flags)return '';
 const issues=[];
 for(const [mask,name] of [[3,'antenna height'],[4,'frequency'],[120,'distance'],[8064,'horizon geometry'],[8192,'variability'],[16384,'surface refractivity']]){
  if(mask&flags)issues.push(name);
 }
 return 'ITM caution · '+issues.join(', ')+'.';
}
function itmRoute(plan){
 const box=$('itmTrip');
 box.hidden=!activeITM;
 if(!activeITM)return;
 plan.itm=activeITM;
 // Compare the same selected sites and the same set of known samples only.
 let classic=0,warnings=0,warningMask=0;
 for(const row of plan.points){
  if(row.group==='unknown')continue;
  const miles=row.end-row.start;
  if(row.links.some(link=>link?.classicScore>=plan.minimum))classic+=miles;
  const flags=row.links.reduce((mask,link)=>mask|(link?.itmFlags||0),0);
  if(flags){warnings+=miles;warningMask|=flags}
 }
 $('itmDistance').textContent=tripDistance(plan.covered)+' mi ITM · '+tripDistance(classic)+' mi Atlas';
 $('itmCompared').textContent='Same sites and minimum over '+tripDistance(plan.length-plan.unknown)+' mi of known paths. '+
  tripDistance(plan.unknown)+' mi unknown. '+(warnings?tripDistance(warnings)+' mi with warnings. '+itmWarnings(warningMask):'');
}
(()=>{
 const dialog=$('itmDialog'),form=$('itmForm'),mode=$('itmMode');
 function fill(settings){
  for(const key of Object.keys(itmDefaults))form.elements.namedItem(key).value=settings[key];
 }
 function toggle(){
  const classic=mode.value==='classic';
  $('itmInputs').hidden=$('itmInputs').disabled=classic;
  $('itmError').textContent='';
 }
 mode.onchange=toggle;
 $('itmReset').onclick=()=>fill(itmDefaults);
 $('itmClose').onclick=()=>dialog.close();
 for(const button of document.querySelectorAll('.propagation')){
  button.onclick=()=>{
   mode.value=activeITM?'itm':'classic';
   fill(activeITM||itmDefaults);toggle();dialog.showModal();dialog.scrollTop=0;
  };
 }
 form.onsubmit=async event=>{
  event.preventDefault();
  const button=$('itmApply');
  button.disabled=true;
  try{
   let settings=null;
   if(mode.value==='itm'){
    settings=itmSettings(Object.fromEntries(Object.keys(itmDefaults).map(k=>[k,Number(form.elements.namedItem(k).value)])));
    await loadITM();
    if(!dialog.open)return;
   }
   applyPropagation(settings);
   dialog.close();
   if(trip.active)updateTrip();
   else if(netState.active)updateNetwork();
   else{fillSettings();updateModel()}
  }catch(error){$('itmError').textContent=error.message}
  finally{button.disabled=false}
 };
 applyPropagation(null);
})();
