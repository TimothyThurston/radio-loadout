// The GPS marker is a transient display layer. Never move the project camera,
// RF receiver or route scrubber from a live fix.
const gps=(()=>{
 let session=null;
 const text=(id,value)=>{
  if($(id).textContent!==value)$(id).textContent=value;
  if(id==='gpsStatus')$('gpsSignal').textContent=value;
 };
 const states={off:'Off route · more than 150 m away',inaccurate:'Low accuracy · waiting for a better fix',
  ambiguous:'Route overlaps · position uncertain'};
 function draw(){
  const fix=session?.fix;
  const marker=$('gpsMarker');
  marker.hidden=!fix||Math.abs(fix.latitude)>85;
  if(marker.hidden){
   marker.removeAttribute('style');
   marker.classList.remove('directed');
   return;
  }
  const [x,y]=position(fix.latitude,fix.longitude);
  place(marker,surface.clientWidth/2+(x-view.x)*scale,surface.clientHeight/2+(y-view.y)*scale);
  marker.style.transform='translate(-50%,-50%) rotate('+(fix.heading??0)+'deg)';
  marker.classList.toggle('directed',fix.heading!==null);
 }
 function clear(message){
  if(session)session.fix=null;
  draw();
  if(message){text('gpsStatus',message);switching.fix(null)}
  for(const id of ['gpsLocation','gpsMotion','gpsProgress','gpsNow','gpsNext','gpsGap','gpsUnknown'])text(id,'');
  $('gpsTick').hidden=true;$('gpsTick').style.left='';
 }
 function stop(message='GPS off'){
  const old=session;
  session=null;
  if(old){
   clearTimeout(old.timer);
   if(old.id!=null)old.provider.clearWatch(old.id);
  }
  clear(message);
  $('map').classList.remove('tracking');
  $('gpsLive').hidden=true;
  if(old&&trip.active&&view.auto)fitTrip();
  $('gpsToggle').textContent='Start GPS';
  $('gpsToggle').setAttribute('aria-pressed','false');
  switching.reset();
 }
 function report(fix){
  session.fix=fix;
  draw();
  const match=gpsMatch(trip.geo,fix,session.previous);
  const compass=['N','NE','E','SE','S','SW','W','NW'];
  const direction=fix.heading===null?'—':fix.heading+'° '+compass[Math.round(fix.heading/45)%8];
  text('gpsMotion',(fix.mph===null?'—':Math.round(fix.mph))+' mph · '+direction);
  text('gpsLocation',fix.latitude.toFixed(5)+', '+fix.longitude.toFixed(5)+' · ±'+Math.ceil(fix.accuracy)+' m');
  switching.fix(match.mile);
  if(match.state!=='matched'){
   text('gpsStatus',states[match.state]);
   text('gpsNow','Route guidance paused');
   return;
  }
  session.previous=match;
  const {mile}=match;
  const {current,remaining,percent,next,gap,unknown}=gpsPlan(trip.plan,mile);
  text('gpsStatus',remaining<.001?'Route end':'On route');
  text('gpsProgress',tripDistance(mile)+' mi · '+Math.floor(percent)+'% · '+tripDistance(remaining)+' mi left');
  $('gpsTick').hidden=false;$('gpsTick').style.left=percent+'%';
  const site=leg=>{
   const plan=trip.plan,call=tripCall(leg.primary);
   const alias=plan.equipment?.names[plan.used.findIndex(c=>c.index===leg.primary)];
   return (alias&&alias!==call?alias+' / ':'')+call+' · '+mhz(tripSites()[leg.primary])+' MHz'+(plan.dmr?' · '+dmrLabel(tripSites()[leg.primary]):'');
  };
  const ahead=leg=>' in '+tripDistance(leg.start-mile)+' mi';
  const span=leg=>ahead(leg)+' for '+tripDistance(leg.mi)+' mi';
  const left=' · '+tripDistance(current.end-mile)+' mi left';
  text('gpsNow',current.primary>=0?'Suggested · '+site(current):
   (current.status==='gap'?'Predicted gap':'Unknown coverage')+left);
  if(next)text('gpsNext',(next.change?'Change to ':'Next site · ')+site(next)+ahead(next));
  if(gap)text('gpsGap','Gap'+span(gap));
  if(unknown)text('gpsUnknown','Unknown'+span(unknown));
 }
 function start(){
  if(session||!trip.active||!trip.plan||trip.drawing)return;
  try{
   const provider=navigator.geolocation;
   if(!window.isSecureContext||!provider)return stop('Location unavailable · use the route slider');
   const active=session={provider};
   $('gpsToggle').textContent='Stop GPS';$('gpsToggle').setAttribute('aria-pressed','true');
   switching.startLive();
   $('map').classList.add('tracking');$('gpsLive').hidden=false;
   const practice=disc.on?disc.book.practice:!region.using&&!netState.local;
   text('gpsSource',(practice?'Practice only':'Unverified')+' · Predicted along route · Manual tuning');
   clear('Waiting for location…');
   if(view.auto)fitTrip();
   active.id=provider.watchPosition(reading=>{
    if(session!==active||reading.timestamp<active.last)return;
    const fix=gpsReading(reading,Date.now());
    clearTimeout(active.timer);
    if(!fix)return clear('No recent fix · guidance paused');
    clear();
    active.last=fix.time;
    report(fix);
    active.timer=setTimeout(()=>{
     if(session===active)clear('No recent fix · guidance paused');
    },Math.max(0,fix.time+gpsMaxAge-Date.now()));
   },error=>{
    if(session!==active)return;
    if(error.code===1){
     stop('Location denied · check site permissions');
     if(expanded)expandMap(false);
     $('gpsCard').scrollIntoView({block:'nearest'});
     return;
    }
    clearTimeout(active.timer);
    clear(error.code===3?'Location timed out · waiting for GPS':'Location unavailable · waiting for GPS');
   },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
   if(session!==active)provider.clearWatch(active.id);
   else if(media.matches)$('map').scrollIntoView({block:'start'});
  }catch{stop('Location unavailable · check site permissions')}
 }
 $('gpsToggle').onclick=()=>session?stop():start();
 $('gpsStop').onclick=()=>{stop();$('tripSlider').focus({preventScroll:true})};
 window.addEventListener('pagehide',()=>stop());
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&session)stop('GPS stopped · tab hidden');
 });
 return {draw,stop};
})();
