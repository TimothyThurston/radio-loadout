const tripExamples={
 dfw:{title:'Southlake → Dallas → Fort Worth',pts:[origins['76092'],[32.933,-97.080],[32.865,-97.040],[32.833,-96.915],origins['75201'],[32.762,-96.925],[32.762,-97.086],[32.758,-97.214],origins['76102']]},
 south:{title:'Southlake → Austin',pts:[origins['76092'],[32.82,-97.06],[32.66,-97.03],[32.39,-96.85],[32.02,-97.1],[31.55,-97.13],[31.09,-97.35],[30.64,-97.68],[30.27,-97.74]]}
};
const trip={active:false,geo:tripGeometry(tripExamples.dfw.pts),title:tripExamples.dfw.title,source:'Example sketch',index:0,tab:'plan',drawing:null,line:''};
const tripMinimum=()=>+$('tripMin').value;
const tripDistance=x=>x>0&&x<.005?'<0.01':x.toFixed(2);
const tripSites=()=>netState.list;
const tripCall=i=>tripSites()[i]?.callsign??'—';
const tripColor=(i,status)=>status==='unknown'?netMissing:i<0?netGap:netColors[i];
const tripError=msg=>{$('tripError').textContent=msg;$('tripError').hidden=!msg};
const tripHelp=msg=>{$('tripProgress').textContent=msg};
const tripPoint=()=>trip.plan?.points[trip.index];
const tripInside=xy=>!!rf.dem&&Number.isFinite(elevation(rf.dem,...xy));
function setTrip(active){
 if(active===trip.active)return;
 if(active){trip.prior=[rf.rx,rf.isZip];trip.active=true;rf.rx=trip.geo.at(trip.cursor||0);rf.isZip=false}
 else{
  regionStop();trip.cursor=tripPoint()?.mile||0;trip.active=false;$('roadCredit').hidden=true;
  if(!tripInside(rf.rx)||trip.drawing)[rf.rx,rf.isZip]=trip.prior;
  trip.drawing=null;$('tripPropagation').disabled=false;trip.line='';trip.plan=null;dmrReset();gps.stop();
  $('tripDraw').textContent='Draw new';$('tripEdit').disabled=$('tripLoad').disabled=$('tripFlip').disabled=false;trip.samples=null;
  $('tripDrawing').hidden=$('tripRail').hidden=true;document.body.classList.remove('drawing');
 }
 document.body.classList.toggle('tripOn',active);
 $('zoomLevel').textContent=active?'Route':'DFW';
 $('tripPanel').hidden=!active;$('tripTab').setAttribute('aria-pressed',active);
}
function fitTrip(){
 if(!baseScale())return;
 const points=trip.geo.vertices.map(p=>position(...p));
 for(let i=0;i<=40;i++)points.push(trip.geo.at(trip.geo.length*i/40));
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
 const w=surface.clientWidth,h=surface.clientHeight,top=w<=760?128:90,bottom=!$('switchPanel').hidden?300:$('gpsLive').hidden?(w<=610?196:173):248;
 const left=w<=610?28:79,right=w<=610&&$('gpsLive').hidden&&$('switchPanel').hidden?72:95;
 const k=Math.max(.01,Math.min(Math.max(80,w-left-right)/Math.max(.04,r-l),Math.max(80,h-top-bottom)/Math.max(.04,b-t),zScale(16)));
 move((l+r)/2+(right-left)/(2*k),(t+b)/2+(bottom-top)/(2*k),k/baseScale(),true);
}
function tripPath(){
 const waypoints=trip.drawing;
 const pts=waypoints||[trip.geo.vertices[0],trip.geo.vertices.at(-1)];
 const symbols=pts.map(([lat,lon],i)=>{
  const [x,y]=position(lat,lon);
  return '<circle cx="'+x+'" cy="'+y+'" r="'+((waypoints?5:6)/scale)+'" fill="'+(i===0?'#63eabd':'#f6f6fa')+'" stroke="#081721" stroke-width="2" vector-effect="non-scaling-stroke"></circle>';
 }).join('');
 if(!waypoints)return trip.line+symbols;
 return (pts.length<2?'':tripStroke(pts.map(p=>position(...p)),'#72efc3',4))+symbols;
}
function tripStroke(xys,color,width){
 return '<path d="M'+xys.map(p=>p.join(' ')).join('L')+'" style="--trip-stroke:'+color+';--trip-width:'+width+'px" vector-effect="non-scaling-stroke"></path>';
}
function tripRenderLine(){
 const plan=trip.plan,geo=trip.geo,bySite=$('tripStyle').value==='site',keys=new Map(),runs=[];
 const strip=$('tripStrip'),ctx=strip.getContext('2d');
 ctx.clearRect(0,0,strip.width,strip.height);
 for(const r of plan.points){
  const status=r.group;
  let color=tripColor(r.primary,status);
  let label=r.primary<0?(status==='gap'?'Gap':'Unknown'):tripCall(r.primary);
  if(!bySite&&r.primary>=0){
   color=r.count>1?'#44e3b4':'#ffc75c';label=r.count>1?'Overlap':'One site';
  }
  if(plan.dmr&&$('tripStyle').value==='voice'){
   const grade=dmrPoint(r,plan.dmr.fade).grade;
   color=grade.color;label=grade.name;
  }
  keys.set(color,label);
  const last=runs.at(-1);
  if(last?.color===color)last.end=r.end;
  else runs.push({start:r.start,end:r.end,color});
  ctx.fillStyle=color;ctx.fillRect(r.start/plan.length*strip.width,0,(r.end-r.start)/plan.length*strip.width+.3,strip.height);
 }
 // Keep the input vertices and sample points when drawing so bends survive
 // even when the same repeater covers both sides of a turn.
 const marks=[...geo.miles,...plan.points.map(r=>r.mile)].sort((a,b)=>a-b);
 let j=0;
 const line=runs.map(run=>{
  const ps=[geo.at(run.start)];
  while(j<marks.length&&marks[j]<=run.end){if(marks[j]>run.start&&marks[j]<run.end)ps.push(geo.at(marks[j]));j++}
  ps.push(geo.at(run.end));
  return tripStroke(ps,run.color,5);
 }).join('');
 trip.line=tripStroke(marks.map(d=>geo.at(d)),'#041018',9)+line;
 $('tripKey').innerHTML=[...keys].map(([c,title])=>'<span><i style="background:'+c+'"></i>'+title+'</span>').join('');
}
function tripSelect(index,center=false){
 if(!trip.plan)return;
 const p=trip.plan;trip.index=clamp(index,0,p.points.length-1);trip.cursor=p.points[trip.index].mile;
 const r=tripPoint(),q=r.links[r.primary],backup=r.backup;
 rf.rx=r.xy;rf.isZip=false;regionPoint(r);
 $('tripSlider').value=trip.index;
 const title=q?tripCall(r.primary)+' · '+signed(q.score)+' dB':r.group==='gap'?(p.dmr?'Below +'+p.minimum+' dB route minimum':'Coverage gap'):'Unknown coverage';
 const info=q?'↓ '+signed(q.dm)+' · ↑ '+signed(q.um)+' dB · '+(backup<0?'No backup':'Backup '+tripCall(backup)+(tripSites()[r.primary].output_hz===tripSites()[backup].output_hz?' (shared)':'')):
  r.group==='gap'?'No site clears '+p.minimum+' dB both ways':(p.itm&&r.reason==='incomplete_path'?
   'ITM requires a complete path of at least 1 km':regionNotes[r.reason]||'One or more paths unavailable');
 $('tripCurrent').innerHTML='<b>Mi '+tripDistance(r.mile)+' · '+title+'</b><span>'+info+'</span>';
 if(p.dmr){
  const voice=dmrReading(r);
  $('tripCurrent').querySelector('span').textContent=voice+(q?' · ↓ '+signed(q.dm)+' / ↑ '+signed(q.um)+' dB':'');
 }
 $('tripSlider').setAttribute('aria-valuetext',$('tripCurrent').textContent);
 $('tripCurrent').title=netCoords(r.xy);
 $('tripPrev').disabled=r.leg===0&&trip.index===0;
 $('tripNextLeg').disabled=r.leg===p.legs.length-1&&trip.index===p.points.length-1;
 for(const b of $('tripList').querySelectorAll('button'))b.setAttribute('aria-current',Number(b.dataset.leg)===r.leg||Number(b.dataset.site)===r.primary);
 for(const [i,b] of Array.from($('pins').querySelectorAll('button')).entries())b.classList.toggle('winning',i===r.primary);
 if(center){
  const w=surface.clientWidth,h=surface.clientHeight;
  const x=(r.xy[0]-view.x)*scale+w/2,y=(r.xy[1]-view.y)*scale+h/2;
  if(x<26||x>w-68||y<110||y>h-175){move(r.xy[0],r.xy[1]+36/scale);return}
 }
 paint();
}
function tripPick(i){
 tripSelect(i,true);
 if(media.matches)$('map').scrollIntoView({block:'start'});
}
function tripInspect(xy){
 if(trip.drawing){
  if(trip.drawing.length>=500){$('tripDrawCount').textContent='500 points · Finish or undo';return}
  const ll=coords(...xy);
  if(!bounded(ll[0],24,50)||!bounded(ll[1],-126,-65)){$('tripDrawCount').textContent='Choose a point in the contiguous US region';return}
  if(trip.drawing.length){
   const prev=position(...trip.drawing.at(-1));
   if(Math.hypot(xy[0]-prev[0],xy[1]-prev[1])*scale<3)return;
  }
  trip.drawing.push(ll);tripDrawState();return;
 }
 if(!trip.plan)return;
 let closest=Infinity,best=0;
 for(const [i,r] of trip.plan.points.entries()){
  const d=(xy[0]-r.xy[0])**2+(xy[1]-r.xy[1])**2;
  if(d<closest){best=i;closest=d}
 }
 tripSelect(best,true);
}
function tripListView(reset=true){
 const plan=trip.plan;if(!plan)return;
 if(reset){trip.limit=80;$('tripList').scrollTop=0}
 const channels=trip.tab==='channels',gaps=trip.tab==='gaps',items=channels?plan.used:gaps?plan.gaps:plan.legs;
 for(const b of $('tripListTabs').children)b.setAttribute('aria-pressed',b.dataset.report===trip.tab);
 const box=$('tripList');box.replaceChildren();
 for(const row of items.slice(0,trip.limit)){
  const button=document.createElement('button'),icon=document.createElement('i'),title=document.createElement('b'),miles=document.createElement('strong'),note=document.createElement('small');
  let sample;
  if(channels){
   sample=plan.points.findIndex(r=>r.primary===row.index||r.backup===row.index);
   button.dataset.site=row.index;icon.style.background=netColors[row.index];
   const alias=plan.equipment?.names[plan.used.indexOf(row)];
   title.textContent=alias&&alias!==row.site.callsign?alias+' · '+row.site.callsign:row.site.callsign;miles.textContent=mhz(row.site)+' MHz';
   note.textContent=(row.site.dmr?dmrLabel(row.site)+' · ':'')+tripDistance(row.primary)+' mi primary · '+tripDistance(row.backup)+' mi backup'+(tripSites().some(s=>s!==row.site&&s.output_hz===row.site.output_hz)?' · Shared output':'');
  }else{
   const a=row.primary;sample=row.first;button.dataset.leg=plan.points[sample].leg;
   icon.style.background=tripColor(a,row.status);
   title.textContent=a<0?(row.status==='gap'?'Gap':'Unknown'):(!row.first?'Start · ':row.change?'Switch · ':'Resume · ')+tripCall(a);
   miles.textContent=tripDistance(row.mi)+' mi';
   note.textContent='Mi '+tripDistance(row.start)+'–'+tripDistance(row.end)+(a<0?'':row.backup===-2?' · Backup varies':row.backup<0?' · No backup':' · Backup '+tripCall(row.backup));
  }
  button.title='Sample at '+netCoords(plan.points[sample].xy);
  button.append(icon,title,miles,note);button.onclick=()=>tripPick(sample);box.append(button);
 }
 if(!items.length)box.textContent=plan.covered===0&&plan.gap===0?'Coverage is unknown for the entire route.':gaps?'No predicted gaps in the modeled sections.':'No qualifying channels on this route.';
 $('tripMore').hidden=items.length<=trip.limit;
 $('tripListNote').textContent=channels?'Primary and backup choices in order of first use. Check access and tones independently.':gaps?'Gray unknown sections are excluded. A gap means no site met both margins.':'Tap a section or scrub the distance strip. Switch mileages are estimates between samples.';
 tripSelect(trip.index);
}
function tripReplan(){
 if(!trip.samples)return;
 const p=trip.plan=tripPlan(trip.samples,tripSites(),tripMinimum(),+$('tripCost').value);
 tripHelp('');$('tripResults').hidden=!!trip.drawing;$('tripRail').hidden=!!trip.drawing;
 const unmodeled=p.covered===0&&p.gap===0;
 $('tripPercent').textContent=unmodeled?'—':netPercent(p.gap+p.unknown===0?p.length:p.covered,p.length);
 $('tripGap').textContent=unmodeled?'—':tripDistance(p.gap);
 $('tripSwitches').textContent=unmodeled?'—':p.switches;
 $('tripTotals').textContent=unmodeled?tripDistance(p.unknown)+' mi unknown · No usable RF data on this route.':tripDistance(p.covered)+' mi covered · '+tripDistance(p.unknown)+' mi unknown · '+p.gaps.length+' gap'+(p.gaps.length===1?'':'s')+' · '+tripDistance(p.redundant)+' mi with a different-frequency backup';
 $('tripNext').disabled=!p.gaps.length;
 $('tripSlider').max=p.points.length-1;
 $('tripEnd').textContent=tripDistance(p.length)+' mi';
 $('tripPanel').querySelector('[data-tripfile="channels"]').disabled=!p.used.length;
 $('voiceStyle').disabled=!dmrActive();
 if(!dmrActive()&&$('tripStyle').value==='voice')$('tripStyle').value='site';
 gps.stop();itmRoute(p);discRender(p);tripRenderLine();tripListView();
}
async function updateTrip(reset=false,notice=''){
 $('retryAtlas').hidden=true;regionBusy();region.notice=notice;
 const token=gridJobs.next(),g=trip.geo;
 const fraction=reset?0:(tripPoint()?.mile??trip.cursor??0)/g.length;
 trip.plan=trip.samples=null;trip.line='';gps.stop();
 rf.tx=rf.point=rf.grid=null;rf.rx=g.at(fraction*g.length);rf.isZip=false;
 $('heat').hidden=$('heatKey').hidden=$('rfBubble').hidden=$('tripResults').hidden=$('tripRail').hidden=true;
 $('tripTag').textContent=trip.source.toUpperCase();$('tripName').textContent=trip.title;
 $('tripDesc').textContent=tripDistance(g.length)+' mi · '+g.vertices.length+' points · '+(trip.source==='Imported track'?'Track geometry':'Direct segments');
 roadSummary();
 const scan=await discStart(g,token);if(token!==rf.job)return;
 const pool=scan?scan.pool:region.using?region.custom:netSites(),radius=scan?disc.radius:regionRange;
 netState.list=scan?[]:pool;netState.models=null;
 $('tripSites').textContent=tripSites().length+' repeater'+(tripSites().length===1?'':'s')+' · Edit ›';
 $('tripBand').textContent=region.using?'Route sites':netState.local?'Local sites':'Fictional practice sites';
 $('dataNotice').textContent=(region.using||netState.local)?'Local settings · Unverified prediction':'Synthetic data · Not for on-air use';
 $('fixtureTag').textContent=region.using?'Route sites':netState.local?'Local sites':'Demo sites';
 if(scan){
  $('dataNotice').textContent=disc.book.practice?'Synthetic data · Not for on-air use':'Imported sites · Unverified prediction';
  $('fixtureTag').textContent=disc.book.practice?'Demo sites':'Imported sites';
 }
 for(const b of $('tripProfiles').children)b.setAttribute('aria-pressed',b.dataset.profileId===rf.station);
 netPins();tripError('');tripHelp('Analyzing route…');paint();
 try{
  const samples=tripSamples(g,+$('tripStep').value);
  const plan=regionPlan(samples,pool,radius);
  // A wholly local study needs no corridor rasters. Load both packs
  // concurrently when the route actually extends beyond the DFW grid.
  await Promise.all([unpackTerrain(),plan.jobs.size?regionPrepare():null]);
  if(token!==rf.job)return;
  const current=await offlineTerrain(plan,region.cache);if(token!==rf.job)return;
  const grid=regionGrid(rf.dem,rf.cover,current);
  const requested=paramsFor(rf.station).stationWatts;
  const models=pool.map(site=>{
   const base=paramsFor(rf.station,site);
   const p=site.dmr?dmrParameters(base,disc.dmr):base;p.cover=grid;
   if(site.regional)Object.assign(p,{watts:site.watts,tx:site.tx,upAdjust:0,downAdjust:0});
   if(scan&&disc.device)p.stationWatts=equipmentPower(site,disc.device,p.stationWatts);
   return {site,model:txModel(site,grid,p)};
  });
  const p=models[0]?.model.p??paramsFor(rf.station);
  const powers=models.map(m=>m.model.p.stationWatts);
  const power=!powers.length?requested:Math.min(...powers)===Math.max(...powers)?powers[0]:Math.min(...powers)+'–'+Math.max(...powers);
  $('tripSetup').textContent=power+' W · '+p.rx+' m · '+antennas[p.system.station.a.type][0]+' · '+(p.env.mode==='fixed'?p.env.fixed+' dB fixed':(p.env.mode==='mapped'?'Mapped terrain':environments[p.env.mode].name)+' · '+entries[p.env.entry])+(models.some(m=>m.model.p.upAdjust||m.model.p.downAdjust)?' · Calibrated':'');
  let tick=performance.now();
  for(let i=0;i<samples.length;i++){
   regionTrace(models,samples[i],grid,radius);
   if(performance.now()-tick>8){
    tripHelp('Analyzing route · '+Math.floor(i*100/samples.length)+'%');
    await atlasYield();if(token!==rf.job)return;tick=performance.now();
   }
  }
  if(scan){
   const budget=equipmentBudget(disc.budget,disc.device);
   const pick=chooseDirectory(pool,samples,tripMinimum(),budget||1);
   if(!budget)for(const row of pick.rows)row.reason='no_memory';
   disc.result={...scan,...pick,requested,budget};
   netState.list=pick.indices.map(i=>pool[i]);netState.models=pick.indices.map(i=>models[i]);netPins();
  }else netState.models=models;
  region.plan=plan;region.current=current;regionStatus();regionProfile(samples);$('regionProfileBox').hidden=false;trip.samples=scan?disc.result.rows:samples;trip.index=Math.round(fraction*(samples.length-1));tripReplan();
 }catch(e){if(token===rf.job){$('regionInfo').textContent='Route data unavailable.';if(disc.on)$('discStatus').textContent='Discovery interrupted.';tripHelp('');$('retryAtlas').hidden=false;tripError('Unable to analyze this route. '+e.message)}}
}
function replaceTrip(geo,title,source,drive=null){
 trip.drive=drive;
 trip.cursor=0;trip.geo=geo;trip.title=title.trim()||'Untitled route';trip.source=source;trip.tab='plan';
 updateTrip(true);fitTrip();
}
function tripDrawState(){
 const active=!!trip.drawing;if(active)dmrReset();else if(trip.plan?.dmr){dmrReport(trip.plan);dmrReading(tripPoint())}
 $('tripPropagation').disabled=$('roadOpen').disabled=active;gps.stop();
 document.body.classList.toggle('drawing',active);
 $('tripDrawing').hidden=!active;$('tripRail').hidden=active||!trip.plan;
 $('tripDraw').textContent=active?'Cancel sketch':'Draw new';
 $('tripEdit').disabled=$('tripLoad').disabled=$('tripFlip').disabled=active;
 $('tripResults').hidden=active||!trip.plan;
 tripError('');
 if(active){
  const n=trip.drawing.length;
  $('tripDrawCount').textContent='Tap to add points · '+n;
  $('tripUndo').disabled=!n;$('tripDone').disabled=n<2;
 }
 paint();
}
function tripParse(text){
 if(!text.trimStart().startsWith('<'))return tripFromJson(text);
 tripAssert(!/<!DOCTYPE|<!ENTITY/i.test(text),'Use a plain GPX document.');
 const doc=new DOMParser().parseFromString(text,'application/xml');
 tripAssert(doc.documentElement.localName==='gpx'&&!doc.querySelector('parsererror'),'Invalid GPX file.');
 const groups=[...doc.getElementsByTagNameNS('*','trkseg'),...doc.getElementsByTagNameNS('*','rte')];
 tripAssert(groups.length===1,'Import a single GPX track segment or route. Separate tracks could create false connections.');
 const tag=groups[0].localName==='rte'?'rtept':'trkpt';
 return tripGeometry([...groups[0].children].filter(e=>e.localName===tag).map(e=>['lat','lon'].map(k=>Number(e.getAttribute(k)))));
}
function tripEditorValues(title,pts){
 $('tripTitle').value=title;$('tripPoints').value=pts.map(p=>p.join(', ')).join('\n');$('tripInvalid').hidden=true;
}
$('tripEdit').onclick=()=>{
 $('tripExample').value='';tripEditorValues(trip.title.slice(0,72),trip.geo.vertices);$('tripEditor').showModal();
};
$('tripExample').onchange=e=>{
 const example=tripExamples[e.target.value];tripEditorValues(example?.title??trip.title,example?.pts??trip.geo.vertices);
};
$('tripClose').onclick=()=>$('tripEditor').close();
$('tripForm').onsubmit=e=>{
 e.preventDefault();
 try{
  const points=$('tripPoints').value.split(/\r?\n/).filter(s=>s.trim()).map((s,i)=>{
   const pair=s.split(',');tripAssert(pair.length===2,'Check latitude and longitude on line '+(i+1)+'.');return pair.map(Number);
  });
  const g=tripGeometry(points);$('tripEditor').close();replaceTrip(g,$('tripTitle').value,$('tripExample').value?'Example sketch':'Waypoint route');
 }catch(err){$('tripInvalid').textContent=err.message;$('tripInvalid').hidden=false}
};
$('tripDraw').onclick=()=>{trip.drawing=trip.drawing?null:[];tripDrawState();if(trip.drawing&&media.matches)$('map').scrollIntoView({block:'start'})};
$('tripUndo').onclick=()=>{trip.drawing.pop();tripDrawState()};
$('tripDiscard').onclick=()=>{trip.drawing=null;tripDrawState()};
$('tripDone').onclick=()=>{
 try{
  const g=tripGeometry(trip.drawing);trip.drawing=null;tripDrawState();replaceTrip(g,'My route','Map sketch');
 }catch(e){tripError(e.message);$('tripDrawCount').textContent=e.message}
};
$('tripLoad').onclick=()=>$('tripFile').click();
$('tripFile').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{
  tripAssert(file.size<=8*1024*1024,'Use a file under 8 MB.');
  const text=await file.text();if(!trip.active||trip.drawing)return;
  replaceTrip(tripParse(text),file.name.replace(/\.[^.]+$/,'').slice(0,72),'Imported track');
 }catch(err){tripError(err instanceof SyntaxError?'Invalid track. Select a GPX or GeoJSON file.':err.message)}
};
$('tripFlip').onclick=()=>trip.drive?roadOpen(true):replaceTrip(tripGeometry(trip.geo.vertices.slice().reverse()),trip.title.split(' → ').reverse().join(' → '),trip.source);
$('tripFit').onclick=()=>{fitTrip();if(media.matches)$('map').scrollIntoView({block:'start'})};
$('tripSites').onclick=()=>region.using?regionEdit():$('netSelect').click();
$('tripHelp').onclick=()=>$('tripGuide').showModal();
$('tripGuideClose').onclick=()=>$('tripGuide').close();
$('tripMin').innerHTML=$('netMin').innerHTML;$('tripMin').value='10';
$('tripMin').onchange=()=>disc.on?updateTrip():tripReplan();
$('tripCost').onchange=tripReplan;
$('tripStep').onchange=()=>updateTrip();
$('tripStyle').onchange=()=>{tripRenderLine();paint()};
$('tripSlider').oninput=e=>tripSelect(+e.target.value,true);
$('tripPrev').onclick=()=>{const r=tripPoint(),leg=trip.plan.legs[r.leg];tripSelect(leg.first===trip.index?trip.plan.legs[r.leg-1]?.first??0:leg.first,true)};
$('tripNextLeg').onclick=()=>tripSelect(trip.plan.legs[tripPoint().leg+1]?.first??trip.plan.points.length-1,true);
$('tripNext').onclick=()=>{const gaps=trip.plan.gaps;tripPick((gaps.find(l=>l.first>trip.index)||gaps[0]).first)};
for(const b of $('tripProfiles').children)b.onclick=()=>{rf.station=b.dataset.profileId;updateTrip()};
for(const b of $('tripListTabs').children)b.onclick=()=>{trip.tab=b.dataset.report;tripListView()};
$('tripMore').onclick=()=>{trip.limit+=80;tripListView(false)};
for(const b of document.querySelectorAll('[data-tripfile]'))b.onclick=()=>{
 const type=b.dataset.tripfile,geo=type==='geo';
 const content=geo?(trip.drive?roadExport(trip.drive):tripGeojson(trip.geo)):tripCSV(trip.plan,tripSites(),rf.station,type);
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:geo?'application/geo+json':'text/csv;charset=utf-8'}));
 a.download='Atlas-Route-'+(geo?'track.geojson':type+'-'+rf.station+'-'+tripMinimum()+'dB.csv');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
$('retryAtlas').onclick=()=>updateTrip();
$('tripTab').onclick=()=>startNetwork(true);
