// Sessions use the current plan only. No radio, Builder, or location history.
const switching=(()=>{
 const dialog=$('switchDialog'),toggle=$('switchGPS'),panel=$('switchPanel'),hold=$('switchHold');
 let policy={...switchDefaults},mode='',state=null,replay=null,live=null,timer=null,lastTick=0;
 const put=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value};
 const label=channel=>{
  const {site}=channel,name=trip.plan.equipment?.names[trip.plan.used.indexOf(channel)];
  return (name&&name!==site.callsign?name+' / ':'')+site.callsign+' · '+mhz(site)+' MHz'+(site.dmr?' · '+dmrLabel(site):'');
 };
 function summary(){
  put('switchSummary','Route minimum + '+policy.extra+' dB · '+policy.lead+' dB lead · '+policy.dwell+' s dwell');
 }
 function show(result){
  const locked=hold.value!=='-1';
  const selected=trip.plan?.used.find(c=>c.index===result?.index);
  const reasons={
   unknown:'Unknown coverage',gap:'Predicted coverage gap',below:'No channel meets the minimum',
   unavailable:'Held channel unavailable',manual:'Manual hold',strongest:'Strongest eligible link',
   lead:'Lead below '+policy.lead+' dB',dwell:'Dwell · '+Math.ceil(result?.wait??0)+' s left',
   acquire:'Strongest eligible link',loss:'Previous link below minimum',better:'Stronger link'
  };
  put('switchChannel',selected?label(selected):'No channel selected');
  put('switchReason',result?(selected?signed(result.score)+' dB · ':'')+reasons[result.reason]+(selected?.site.dmr?' · '+dmrGrade(result.score,trip.plan.dmr.fade).name:''):'Waiting for a usable GPS fix');
  put('switchCount',result?result.changes+(result.changes===1?' change':' changes'):'');
  for(const pin of $('pins').querySelectorAll('.networkPin'))pin.classList.toggle('autoSite',pin.site===selected?.site);
  put('switchMode',(mode==='simulation'?'Simulation':'GPS')+' · '+(locked?'Hold':'Auto'));
 }
 function draw(){
  const dot=$('simDot');
  dot.hidden=!replay;
  if(!replay)return;
  const [x,y]=trip.geo.at(replay.seconds/60);
  place(dot,surface.clientWidth/2+(x-view.x)*scale,surface.clientHeight/2+(y-view.y)*scale);
 }
 function pause(){
  clearInterval(timer);timer=null;
  put('simPlay','Play');
 }
 function end(){
  pause();
  mode='';state=replay=live=null;
  hold.replaceChildren();panel.hidden=true;
  $('map').classList.remove('switchOn','simulating');
  $('simDot').hidden=true;
  for(const pin of $('pins').querySelectorAll('.autoSite'))pin.classList.remove('autoSite');
  $('gpsToggle').disabled=!trip.active||!trip.plan||!!trip.drawing;
  $('switchSim').disabled=$('gpsToggle').disabled;
  toggle.disabled=$('gpsToggle').disabled;
  put('switchChannel','');put('switchReason','');put('switchCount','');
 }
 function reset(){
  end();toggle.checked=false;
  if(dialog.open)dialog.close();
 }
 function begin(kind){
  mode=kind;
  const sim=kind==='simulation';
  $('map').classList.add('switchOn');
  $('map').classList.toggle('simulating',sim);
  $('switchSim').disabled=toggle.disabled=true;
  if(sim)$('gpsToggle').disabled=true;
  $('simControls').hidden=$('simSeek').hidden=!sim;
  panel.hidden=false;
  hold.replaceChildren(new Option('Automatic','-1'));
  for(const c of trip.plan.used)hold.add(new Option('Hold '+label(c),String(c.index)));
  show(null);
 }
 function startLive(){
  if(mode==='simulation')end();
  $('switchSim').disabled=toggle.disabled=true;
  if(toggle.checked)begin('live');
 }
 function fix(mile){
  if(mode!=='live')return;
  if(mile==null){
   state=live=null;show(null);return;
  }
  live=switchSample(trip.plan,mile);
  state=switchDecision(trip.plan,trip.plan.points[live],policy,state,performance.now()/1000,+hold.value);
  show(state);
 }
 function seek(seconds,restart=false){
  replay=switchReplay(trip.plan,policy,+hold.value,seconds,restart?null:replay);
  const mile=replay.seconds/60,done=replay.seconds>=trip.plan.length*60;
  show(replay.state);draw();
  $('simSeek').value=mile;
  const distance=tripDistance(mile)+' / '+tripDistance(trip.plan.length)+' mi';
  $('simSeek').setAttribute('aria-valuetext',distance);
  put('simDistance',distance);
  $('simStep').disabled=done;
  if(done){pause();put('simPlay','Replay')}
 }
 function revise(release=false){
  if(replay){
   replay.state=switchDecision(trip.plan,trip.plan.points[replay.sample],policy,replay.state,replay.seconds,+hold.value,release);
   show(replay.state);
  }else if(live!==null){
   state=switchDecision(trip.plan,trip.plan.points[live],policy,state,performance.now()/1000,+hold.value,release);
   show(state);
  }else if(mode)show(null);
 }
 hold.onchange=()=>revise(hold.value==='-1');
 $('switchSim').onclick=()=>{
  if(mode||!trip.plan||trip.drawing)return;
  begin('simulation');
  $('simSeek').max=trip.plan.length;
  seek(0);
  if(view.auto)fitTrip();
  if(media.matches)$('map').scrollIntoView({block:'start'});
  $('simPlay').focus({preventScroll:true});
 };
 $('simPlay').onclick=()=>{
  if(timer!==null){pause();return}
  if(replay.seconds>=trip.plan.length*60)seek(0,true);
  put('simPlay','Pause');lastTick=performance.now();
  timer=setInterval(()=>{
   const now=performance.now();
   seek(replay.seconds+(now-lastTick)*Number($('simRate').value)/1000);
   lastTick=now;
  },100);
 };
 $('simStep').onclick=()=>{
  pause();
  const points=trip.plan.points;
  seek((points[replay.sample+1]?.mile??trip.plan.length)*60);
 };
 $('simSeek').oninput=e=>{pause();seek(+e.target.value*60,true)};
 $('simReset').onclick=()=>{pause();seek(0,true)};
 $('simStop').onclick=()=>{
  end();if(view.auto)fitTrip();
  $('tripSlider').focus({preventScroll:true});
 };
 function open(){
  if(timer!==null)pause();
  for(const key of Object.keys(switchDefaults))$('switch-'+key).value=policy[key];
  $('switchBase').textContent=tripMinimum()+' dB';
  dialog.showModal();
 }
 $('switchEdit').onclick=$('switchTune').onclick=open;
 $('switchClose').onclick=()=>dialog.close();
 $('switchForm').onsubmit=event=>{
  event.preventDefault();
  policy=switchPolicy(Object.fromEntries(Object.keys(switchDefaults).map(key=>[key,$('switch-'+key).valueAsNumber])));
  summary();revise();dialog.close();
 };
 $('switchDefault').onclick=()=>{
  for(const key of Object.keys(switchDefaults))$('switch-'+key).value=switchDefaults[key];
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&replay)pause()});
 summary();
 return {reset,startLive,fix,draw,settings:()=>({...policy}),restore:value=>{policy=switchPolicy(value);summary()}};
})();
