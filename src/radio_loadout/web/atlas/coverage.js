const rf={on:false,p:{...radioDefaults},site:null,mode:'two',station:'handheld',stations:{},repeaters:{},cache:new Map(),job:0,grid:null,dem:null,point:null,rx:null,isZip:true};
const twoColors=['#30e3a1','#ffda48','#ff872e','#c293ff','#ff4565'];
const marginColors=['#39e6ae','#ffcc52','#ff667c'];
const profileNames={handheld:'Handheld',mobile:'Mobile',base:'Base station'};
const gear={stations:{},sites:{}};
const stationGear=id=>gear.stations[id]||factoryAntenna(id);
const siteGear=(site=rf.site)=>gear.sites[site.id]||factoryAntenna('site');
const paramsFor=(id,site=rf.site)=>withCorrection({itm:activeITM,env:activeEnvironment,cover:rf.cover,...repeaterDefaults,...rf.repeaters[site.id],...stationProfiles[id],...rf.stations[id],
 system:antennaSystem(site,stationGear(id),siteGear(site))},id,site);
const fmtHz=displayMHz;
const different=(a,b)=>Object.keys(b).some(k=>a[k]!==b[k]);
// Avoid showing a just-failing margin as zero or a marginal link as +10.
const signed=n=>n<0&&n>-.05?'<0':n<10&&n>=9.95?'<10':(n>=0?'+':'')+n.toFixed(1);
async function unpackTerrain(){
 if(rf.dem)return;
 if(!rf.loading)rf.loading=(async()=>{
  const [heights,cover]=await Promise.all([atlasPack('dfw-dem.gz'),atlasPack('dfw-cover.gz')]);
  const terrain=makeDEM(heights);
  if(cover.length!==terrainWidth**2)throw Error('Invalid land-cover dimensions');
  rf.cover=cover;
  rf.dem=terrain;
 })().catch(error=>{rf.loading=null;throw error});
 await rf.loading;
}
function fillSettings(){
 rf.p=paramsFor(rf.station);
 for(const btn of $('stations').children){
  const id=btn.dataset.profile,p=paramsFor(id);
  btn.setAttribute('aria-pressed',id===rf.station);
  btn.querySelector('small').textContent=p.stationWatts+' W · '+p.rx+' m';
  btn.classList.toggle('edited',different(p,stationProfiles[id])||different(stationGear(id),factoryAntenna(id)));
 }
 $('stationName').textContent=profileNames[rf.station]+' settings';
 $('siteName').textContent=nameOf(rf.site)+' repeater';
 for(const el of $('rfSettings').elements)if(el.name)el.value=rf.p[el.name];
 showGearLabel();
 $('settingsNote').textContent=(different(rf.p,{...repeaterDefaults,...stationProfiles[rf.station]})?'Edited · ':'')+'Site '+rf.p.watts+' W';
}
function sitePins(){
 const s=rf.site;
 $('pins').innerHTML='<div class="origin" id="dot"><span class="originText"></span></div><button id="txPin" class="pin band'+s.band+'" title="Fit coverage"><span class="mapFreq"></span>'+icon('mast')+'</button>';
 $('txPin').setAttribute('aria-label',pinName(s,'Fit coverage'));
 $('txPin').site=s;$('txPin').onclick=fitRF;
}
function startRF(id,xy=null,isZip=true){
 if(netState.active)endNetwork();
 if(expanded)expandMap(false);
 rf.on=true;selected=null;savedOnly=false;
 $('saved').setAttribute('aria-pressed','false');$('total').textContent=stars.size;
 document.body.classList.add('modeling');
 $('rfPanel').hidden=false;$('directory').hidden=$('detail').hidden=true;
 $('coverage').setAttribute('aria-pressed','true');$('explore').setAttribute('aria-pressed','false');
 $('rings').closest('label').hidden=true;
 rf.site=catalogRF().find(s=>s.id===id)||sites[0];$('rfSite').value=rf.site.id;
 rf.rx=xy||position(...origins[$('origin').value]);rf.isZip=isZip;
 sitePins();fillSettings();updateModel();fitRF();
 $('rfPanel').scrollTop=0;
}
function leaveRF(){
 if(netState.active)endNetwork();
 $('dataNotice').textContent='Synthetic data · Not for on-air use';$('fixtureTag').textContent='Demo sites';
 rf.on=false;rf.job++;
 document.body.classList.remove('modeling');$('rfPanel').hidden=true;
 for(const k of ['heat','heatKey','rfBubble'])$(k).hidden=true;
 $('coverage').setAttribute('aria-pressed','false');$('explore').setAttribute('aria-pressed','true');
 $('rings').closest('label').hidden=false;
 render();home();
}
function fitRF(){
 if(trip.active)return fitTrip();
 if(!rf.on||!baseScale())return;
 const {x,y,span}=netState.active?netState.foot:bounds(rf.site,+$('rfRadius').value);
 const w=surface.clientWidth,h=surface.clientHeight,top=w<=760?107:75,bottom=w<=760?96:90;
 const k=Math.max(1,Math.min((w-(w<550?68:138))/(2*span),(h-top-bottom)/(2*span)));
 move(x+(w<550?18:0)/k,y+(bottom-top)/(2*k),k/baseScale(),true);
}
function fitLink(){
 const [x,y,k]=framing([rf.rx,converted(rf.site)],surface.clientWidth,surface.clientHeight);
 move(x,y,k/baseScale());if(media.matches)$('map').scrollIntoView({block:'start'});
}
function paintCoverage(px){
 if(!rf.on||!rf.grid||$('heat').hidden)return;
 const {x,y,span} = rf.grid,[a,b]=px(x-span,y-span);
 const heat=$('heat');
 heat.style.width=heat.style.height=span*2*scale+'px';heat.style.transform='translate('+a+'px,'+b+'px)';
}
function rfPath(){
 if(trip.active)return tripPath();
 if(netState.active)return netPath();
 const [x,y]=converted(rf.site),[a,b]=rf.rx;
 let path='<path d="'+rf.boundary+'" fill="none" stroke="#e3f5ff" stroke-width="1.4" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>';
 if(rf.point){
  const [latitude,longitude]=coords(a,b),base=[rf.site.latitude,rf.site.longitude];
  const angle=bearingAngle(base,{latitude,longitude});
  const arc=Array.from({length:41},(_,i)=>pointAt(base,angle,rf.point.mi*i/40).join(' ')).join('L');
  path+='<path d="M'+arc+'" fill="none" stroke="#082332" stroke-width="4" vector-effect="non-scaling-stroke"/><path d="M'+arc+'" fill="none" stroke="white" stroke-width="2" stroke-dasharray="7 4" vector-effect="non-scaling-stroke"/>';
 }
 if(rf.fieldDots&&$('showReadings').checked)for(const r of rf.fieldDots){
  const [cx,cy]=position(r.lat,r.lon);
  path+='<circle cx="'+cx+'" cy="'+cy+'" r="'+(4.5/scale)+'" fill="'+(r.role==='fit'?'#75c6ff':'#ffbf67')+'" stroke="#081821" stroke-width="1.5" vector-effect="non-scaling-stroke"/>';
 }
 return path;
}
function coverageLegend(mode){
 const two=mode==='two',env=mode==='environment',palette=env?envColors:two?twoColors:marginColors;
 const names=env?['<5','5–<15','15–<25','25–<35','≥35']:two?twoWayNames:mode==='zone'?['60% clear','Intrusion','Blocked']:['≥10 dB','0 to <10 dB','<0 dB'];
 return {two,env,palette,names};
}
function recolor(){
 terrainView.gridReady();
 for(const b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',b.dataset.view===rf.mode);
 const {two,env,palette,names}=coverageLegend(rf.mode);
 $('heatKey').classList.toggle('duplex',two);
 const caption=env?'↓ Env. loss · dB':rf.mode==='down'?'↓ Downlink':rf.mode==='up'?'↑ Uplink':'';
 $('heatKey').innerHTML=(caption?'<b>'+caption+'</b>':'')+names.map((n,i)=>'<span><i style="background:'+palette[i]+'"></i>'+n+'</span>').join('');
 if(!env&&rf.mode!=='zone'&&!$('fieldActive').hidden){
  const marker=document.createElement('b');marker.className='mapAdjustment';
  marker.textContent=$('fieldActive').textContent;$('heatKey').append(marker);
 }
 if(!rf.grid)return;
 const {size,loss}=rf.grid,ctx=$('heat').getContext('2d'),img=ctx.createImageData(size,size);
 const colors=palette.map(c=>[1,3,5].map(j=>parseInt(c.slice(j,j+2),16)));
 for(let i=0;i<loss.length;i++)if(Number.isFinite(loss[i])){
  const color=colors[cellClass(rf.grid,i,rf.mode,rf.p)];if(!color)continue;
  for(let j=0;j<3;j++)img.data[i*4+j]=color[j];
  img.data[i*4+3]=255;
 }
 ctx.putImageData(img,0,0);$('heat').hidden=false;$('heatKey').hidden=false;
}
function report(msg){$('rfStatus').textContent=msg;$('rfStatus').hidden=!msg}
async function updateModel(){
 const token=++rf.job,site=rf.site,radius=Number($('rfRadius').value),p=rf.p;
 $('dataNotice').textContent=site.local?'Local settings · Unverified prediction':'Synthetic data · Not for on-air use';
 $('fixtureTag').textContent=site.local?'Local site':'Demo sites';
 $('envBtn').disabled=$('fieldBtn').disabled=true;showEnvironment();fieldBadge();
 const key=[site.id,radius,p.tx,p.rx,envKey(p.env),JSON.stringify(p.itm)].join('/');
 rf.boundary=ring([site.latitude,site.longitude],radius);rf.point=null;rf.tx=null;
 $('terrainOpen').disabled=true;
 $('rfReading').hidden=true;$('rfBubble').hidden=true;
 $('rfMeta').textContent=site.callsign+' · '+site.mode+' · ↓ '+mhz(site)+' / ↑ '+fmtHz(site.input_hz)+' MHz';
 rf.grid=rf.cache.get(key)||null;
 $('heat').hidden=$('heatKey').hidden=true;
 paint();
 report('Reading terrain and land cover…');
 try{
  await unpackTerrain();if(token!==rf.job)return;
  p.cover=rf.cover;rf.tx=txModel(site,rf.dem,p);readPath();$('envBtn').disabled=false;$('fieldBtn').disabled=!!p.itm;
  if(!rf.grid){
   const g=rfGrid(rf.tx,radius);
   let tick=performance.now();
   for(let j=0;j<g.size;j++){
    g.row(j);
    if(performance.now()-tick>26){
     report('Calculating paths · '+Math.floor(100*j/g.size)+'%');
     await new Promise(resolve=>setTimeout(resolve,0));
     if(token!==rf.job)return;tick=performance.now();
    }
   }
   rf.grid=g;rf.cache.set(key,g);
   if(rf.cache.size>4)rf.cache.delete(rf.cache.keys().next().value);
  }
  report(rf.point?'':pathUnavailable());recolor();paint();
 }catch(err){
  if(token!==rf.job)return;
  report('Coverage unavailable. Open this file in an up-to-date browser with gzip decompression support.');
  console.error(err);
 }
}
function profile(r){
 const useUp=rf.mode==='up'||(rf.mode!=='down'&&r.upRadiusScale>1);
 const factor=useUp?r.upRadiusScale:1;
 $('fresnelKey').textContent='60% Fresnel · '+(useUp?'up':'down');
 const a=r.points,hi=Math.max(...a.map(p=>Math.max(p.h+p.b,p.line)))+8;
 const lo=Math.min(...a.map(p=>Math.min(p.h+p.b,p.line-.6*p.r*factor)))-5;
 const X=i=>38+292*i/(a.length-1),Y=h=>112-99*(h-lo)/(hi-lo);
 const path=fn=>a.map((p,i)=>(i?'L':'M')+X(i).toFixed(2)+' '+Y(fn(p)).toFixed(2)).join('');
 let svg='';
 for(let k=0;k<3;k++){
  const h=lo+(hi-lo)*k/2;
  svg+='<path d="M38 '+Y(h)+'H330" stroke="#344852"/><text x="32" y="'+(Y(h)+3)+'" text-anchor="end">'+Math.round(h)+'</text>';
 }
 svg+='<path d="'+path(p=>p.h+p.b)+'L330 112H38Z" fill="#264f48" stroke="#5fade0" stroke-width=".7"/>';
 svg+='<path d="'+path(p=>p.line-.6*p.r*factor)+'" stroke="#ffc459" stroke-width="1.6" stroke-dasharray="4 3"/>';
 svg+='<path d="'+path(p=>p.line)+'" stroke="#e7f8ff" stroke-width="1.8"/>';
 for(const i of [0,a.length-1]){
  const c=i?'#79c7ff':'#65edb6',y=Y(a[i].line);
  svg+='<path d="M'+X(i)+' '+y+'V'+Y(a[i].h)+'" stroke="'+c+'" stroke-width="2"/><circle cx="'+X(i)+'" cy="'+y+'" r="3.5" fill="'+c+'"/>';
 }
 if((useUp?r.upDif:r.dif)>0){
  const edge=a[r.edge];
  svg+='<circle cx="'+X(r.edge)+'" cy="'+Y(edge.h+edge.b)+'" r="3.4" stroke="#081e23" fill="#ffc459"/>';
 }
 $('profile').innerHTML=svg+'<text x="5" y="130">m</text><text x="38" y="130">Site</text><text x="330" y="130" text-anchor="end">'+r.mi.toFixed(1)+' mi · Station</text>';
}
function pathUnavailable(){
 return activeITM?'ITM unavailable here. Use a complete path of at least 1 km, or switch to Atlas.':
  'Pick a station within the terrain grid at least 64 m from the repeater.';
}
function readPath(){
 const r=rf.point=pathModel(rf.tx,...rf.rx,true);
 $('terrainOpen').disabled=!r;
 $('rfReading').hidden=!r;$('rfBubble').hidden=true;
 if(!r){report(pathUnavailable());return}
 if(rf.grid)report('');
 const [lat,lon]=coords(...rf.rx),v=linkReadings(rf.p,r);
 $('rxTitle').textContent=rf.isZip?'Station · '+$('origin').value:'Map station';
 $('toZip').hidden=rf.isZip;
 $('rxMeta').textContent=r.mi.toFixed(1)+' mi · '+bearing(rf.tx.ll,{latitude:lat,longitude:lon})+' from repeater'+(r.mi>+$('rfRadius').value?' · Beyond shading':'');
 renderAntennaReadings(r);renderEnvironment(r);itmCompare(r);
 const result=twoWayNames[v.kind];
 $('verdict').textContent=result;
 $('linkCard').style.setProperty('--result',twoColors[v.kind]);
 $('limiter').textContent=Math.abs(v.dm-v.um)<.05?'Balanced':(v.dm<v.um?'Downlink':'Uplink')+' limits';
 const row=(name,hz,power,m)=>'<tr><th>'+name+' <span>'+fmtHz(hz)+'</span></th><td>'+power.toFixed(1)+' dBm</td><td style="color:'+marginColors[marginClass(m)]+'">'+signed(m)+' dB</td></tr>';
 $('linkBody').innerHTML=row('↓ Down',rf.site.output_hz,v.down,v.dm)+row('↑ Up',rf.site.input_hz,v.up,v.um);
 $('comparison').innerHTML=Object.keys(stationProfiles).map(id=>{
  const p=paramsFor(id),path=id===rf.station?r:pathModel(txModel(rf.site,rf.dem,p),...rf.rx);
  if(!path)return '<tr><th>'+profileNames[id]+'</th><td colspan="3">Unknown</td></tr>';
  const q=id===rf.station?v:linkReadings(p,path);
  return '<tr'+(id===rf.station?' class="current"':'')+'><th>'+profileNames[id]+'</th><td>'+signed(q.dm)+'</td><td>'+signed(q.um)+'</td><td style="color:'+twoColors[q.kind]+'">'+twoWayNames[q.kind]+'</td></tr>';
 }).join('');
 $('rfBubble').textContent=result+' · ↓ '+signed(v.dm)+' / ↑ '+signed(v.um)+' dB';
 $('rfBubble').hidden=false;
 const blocked='Terrain rises '+(-r.clear).toFixed(1)+' m above the direct path.';
 const clear=Math.min(r.zone,r.upZone)<.6?'Direct path clear. Terrain enters a 60% Fresnel zone.':'At least 60% of both first Fresnel zones is clear.';
 $('pathHint').textContent=(r.obscured?blocked:clear)+(Math.max(r.dif,r.upDif)>0?' Dominant edge at '+(r.points[r.edge].d/metrePerMile).toFixed(1)+' mi from the repeater.':'');
 $('pathBudget').hidden=!!r.itm;
 if(r.itm)$('pathHint').textContent+=' Clearance and edge markers use Atlas geometry for comparison.';
 $('lossRows').innerHTML=[['Downlink',r.free,r.dif],['Uplink',r.upFree,r.upDif]].map(([label,f,d])=>'<tr><th>'+label+'</th><td>'+f.toFixed(2)+'</td><td>'+d.toFixed(2)+'</td></tr>').join('');
 profile(r);
}
function setRX(xy,isZip=false){
 if(!rf.tx||!rf.on)return;
 if(!Number.isFinite(elevation(rf.dem,...xy))||Math.hypot(xy[0]-rf.tx.x,xy[1]-rf.tx.y)<.041){
   report('Station unchanged. '+pathUnavailable());return;
 }
 rf.rx=xy;rf.isZip=isZip;readPath();paint();
}
function exportProfile(){
 const r=rf.point;if(!r)return;
 const p=rf.p,v=linkReadings(p,r);
 const hardware={source:rf.site.local?'local':'practice',site_lat:rf.site.latitude,site_lon:rf.site.longitude,down_raw_dbm:(v.down-p.downAdjust).toFixed(4),up_raw_dbm:(v.up-p.upAdjust).toFixed(4),down_adjustment_db:p.downAdjust,up_adjustment_db:p.upAdjust,...envExport(r,p.env),...antennaCSV('site',endpointReport(p.system.repeater,r.siteAz)),...antennaCSV('station',endpointReport(p.system.station,r.stationAz))};
 if(r.itm)Object.assign(hardware,itmColumns(p.itm),{itm_down_db:r.loss,itm_up_db:r.upLoss,
  itm_down_mode:r.itm.down.mode,itm_up_mode:r.itm.up.mode,itm_delta_h_m:r.itm.down.deltaH,
  itm_surface_n:r.itm.down.ns,itm_down_flags:r.itm.down.flags,itm_up_flags:r.itm.up.flags,
  atlas_down_db:r.classic,atlas_up_db:r.upClassic});
 const columns=['site','profile','station_lat','station_lon','down_hz','up_hz','site_w','station_w','site_agl_m','station_agl_m',...Object.keys(hardware),'site_limit_dbm','station_limit_dbm','down_fspl_db','up_fspl_db','down_diffraction_db','up_diffraction_db','down_received_dbm','up_received_dbm','down_margin_db','up_margin_db','classification','distance_from_site_m','terrain_m','bulge_m','path_m','down_fresnel_m','up_fresnel_m','clearance_m'];
 if(r.itm)for(const name of ['down_fspl_db','up_fspl_db','down_diffraction_db','up_diffraction_db']){
  columns[columns.indexOf(name)]='atlas_'+name;
 }
 const fixed=[rf.site.id,rf.station,...coords(...rf.rx).map(v=>v.toFixed(6)),rf.site.output_hz,rf.site.input_hz,p.watts,p.stationWatts,p.tx,p.rx,...Object.values(hardware),p.siteThreshold,p.threshold,...[r.free,r.upFree,r.dif,r.upDif,v.down,v.up,v.dm,v.um].map(x=>x.toFixed(4)),twoWayNames[v.kind]];
 const rows=r.points.map(pt=>[...fixed,...[pt.d,pt.h,pt.b,pt.line,pt.r,pt.r*r.upRadiusScale,pt.line-pt.h-pt.b].map(v=>v.toFixed(3))].join(','));
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([[columns.join(','),...rows].join('\r\n')],{type:'text/csv'}));a.download='Atlas-'+rf.site.callsign+'-'+rf.station+'-environment.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
for(const s of sites)$('rfSite').add(new Option(nameOf(s),s.id));
$('coverage').onclick=()=>{if(netState.active){inspectNetworkSite(netState.list[tripPoint()?.primary]||netState.list.find(s=>s.id===rf.site.id)||netState.list[0]);return}if(!rf.on)startRF(selected?.id||rf.site?.id||'dfw-north');else fitRF()};
$('explore').onclick=()=>{if(rf.on)leaveRF();else if(selected)back();else if(savedOnly)$('saved').click()};
$('rfHelp').onclick=()=>$('method').showModal();$('closeMethod').onclick=()=>$('method').close();
$('profileExport').onclick=exportProfile;
$('rfSite').onchange=()=>{rf.site=catalogRF().find(s=>s.id===$('rfSite').value);sitePins();fillSettings();updateModel();fitRF()};
$('rfRadius').onchange=()=>{updateModel();fitRF()};
$('toZip').onclick=()=>{setRX(position(...origins[$('origin').value]),true);fitLink()};
$('findTX').onclick=()=>{fitRF();if(media.matches)$('map').scrollIntoView({block:'start'})};
$('findRX').onclick=fitLink;
$('rfSettings').onsubmit=e=>{
 e.preventDefault();
 const fields=new FormData(e.target);
 const values=defaults=>Object.fromEntries(Object.keys(defaults).filter(k=>fields.has(k)).map(k=>[k,Number(fields.get(k))]));
 rf.stations[rf.station]=values(stationProfiles[rf.station]);
 rf.repeaters[rf.site.id]=values(repeaterDefaults);
 fillSettings();$('assumptions').open=false;updateModel();
};
$('resetRF').onclick=()=>{
 delete rf.stations[rf.station];delete rf.repeaters[rf.site.id];
 if(rf.site.local)rf.repeaters[rf.site.id]={watts:rf.site.startWatts,tx:rf.site.startHeight,siteThreshold:-110};
 fillSettings();updateModel();
};
for(const btn of $('stations').children)btn.onclick=()=>{
 if(rf.station===btn.dataset.profile)return;
 rf.station=btn.dataset.profile;fillSettings();updateModel();
};
for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>{
 rf.mode=b.dataset.view;recolor();if(rf.point)profile(rf.point);
};
$('alpha').oninput=()=>{$('heat').style.opacity=+$('alpha').value/100;$('amount').textContent=$('alpha').value+'%'};
let tap=null;
surface.addEventListener('pointerdown',e=>{
 if(rf.on)tap=e.isPrimary&&e.button===0&&!e.target.closest('button')?{x:e.clientX,y:e.clientY,id:e.pointerId}:null;
});
surface.addEventListener('pointermove',e=>{if(tap&&Math.hypot(tap.x-e.clientX,tap.y-e.clientY)>5)tap=null});
surface.addEventListener('pointercancel',()=>tap=null);
surface.addEventListener('pointerup',e=>{
 if(!rf.on||!tap||tap.id!==e.pointerId)return;
 tap=null;const r=surface.getBoundingClientRect();
 (trip.active?tripInspect:netState.active?netMove:setRX)([view.x+(e.clientX-r.left-r.width/2)/scale,view.y+(e.clientY-r.top-r.height/2)/scale]);
});
