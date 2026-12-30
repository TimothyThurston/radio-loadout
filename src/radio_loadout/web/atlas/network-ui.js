// The Network tab shares the point, profile and applied inputs with Coverage.
const netDefault=[32.76,-97.05];
const netState={active:false,center:netDefault,mode:'best',local:false,practice:sites.map(s=>s.id),own:[],cache:new Map()};
const netNames={best:'Best site',overlap:'Overlap',gaps:'Gaps',margin:'Best margin'};
const netMin=()=>+$('netMin').value;
const netSites=()=>catalogRF().filter(s=>(netState.local?netState.own:netState.practice).includes(s.id));
const netCoords=xy=>coords(...xy).map(x=>x.toFixed(5)).join(', ');
const netMargin=m=>m<netMin()&&m>=netMin()-.05?'&lt;'+netMin():signed(m);
const netNumber=n=>n.toLocaleString('en-US');
const netPercent=(n,total)=>!total?'—':!n?'0%':n===total?'100%':n/total<.0005?'<0.1%':n/total>.9995?'>99.9%':(100*n/total).toFixed(1)+'%';
function netOptions(){
 const local=netState.draftLocal,source=local?notebook.local:sites;
 $('netPractice').setAttribute('aria-pressed',!local);$('netLocal').setAttribute('aria-pressed',local);
 $('netListHint').textContent=local?(source.length?'Your local sites are analyzed separately from practice data.':'Add a site in Coverage → Field measurements → Add site, or import your field notebook there.'):'Fictional DFW sites for comparison only. Select up to eight repeaters.';
 const checked=local?netState.own:netState.practice;
 $('netQuick').hidden=!source.length;
 for(const b of $('netQuick').children)b.hidden=local&&!['all','none'].includes(b.dataset.pick);
 $('netChoices').replaceChildren();
 for(const s of source){
  const label=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.value=s.id;input.checked=checked.includes(s.id);
  input.setAttribute('aria-label',s.callsign);
  const desc=document.createElement('span');desc.textContent=nameOf(s);
  const sub=document.createElement('small');sub.textContent=s.callsign+' · ↓ '+mhz(s)+' / ↑ '+fmtHz(s.input_hz)+' MHz';
  desc.append(sub);const badge=document.createElement('em');badge.textContent=(stars.has(s.id)?'★ ':'')+(s.local?'Local':s.band==='2m'?'2 m':'70 cm');
  label.append(input,desc,badge);$('netChoices').append(label);
 }
 netValidate();
}
const netChecks=()=>Array.from($('netChoices').querySelectorAll('input'));
function netValidate(){
 const n=netChecks().filter(c=>c.checked).length;
 $('netChoiceCount').textContent=n>8?'Select at most 8 sites':n?n+' selected · 8 max':'Choose at least one site';
 $('netApply').disabled=n<1||n>8;
}
$('netSelect').onclick=()=>{netState.draftLocal=netState.local;netOptions();$('netDialog').showModal()};
$('netCancel').onclick=()=>$('netDialog').close();
$('netHelp').onclick=()=>$('netMethod').showModal();
$('netMethodClose').onclick=()=>$('netMethod').close();
$('netChoices').onchange=netValidate;
for(const b of $('netCatalog').children)b.onclick=()=>{netState.draftLocal=b.id==='netLocal';netOptions()};
for(const b of $('netQuick').children)b.onclick=()=>{
 const pick=b.dataset.pick;
 netChecks().forEach((el,i)=>el.checked=pick==='all'?i<8:pick==='saved'?stars.has(el.value):sites.some(s=>s.id===el.value&&s.band===pick));
 netValidate();
};
$('netApply').onclick=()=>{
 const ids=netChecks().filter(c=>c.checked).map(c=>c.value);if(!ids.length||ids.length>8)return;
 netState.local=netState.draftLocal;
 netState[netState.local?'own':'practice']=ids;
 $('netDialog').close();if(trip.active)updateTrip();else updateNetwork();
};
function netPins(){
 $('pins').innerHTML='<div class="origin" id="dot"><span class="originText"></span></div>';
 netState.list.forEach((site,i)=>{
  const button=document.createElement('button');button.className='pin networkPin';
  button.style.setProperty('--band',netColors[i]);button.site=site;
  button.title=site.directory?'Discovery settings · '+site.callsign:site.regional?'Edit route sites · '+site.callsign:'Inspect '+site.callsign+' in Coverage';
  button.setAttribute('aria-label',button.title);
  button.innerHTML='<span class="mapFreq"></span>'+icon('mast');
  button.onclick=()=>site.directory?discOpen():site.regional?regionEdit():inspectNetworkSite(site);$('pins').append(button);
 });
}
function endNetwork(){
 setTrip(false);
 netState.active=false;rf.job++;rf.grid=null;rf.tx=null;rf.point=null;
 document.body.classList.remove('netOn');$('netPanel').hidden=true;$('netTab').setAttribute('aria-pressed','false');
 const h=$('heat');h.width=h.height=301;h.style.opacity=+$('alpha').value/100;
 $('fixtureTag').textContent='Demo sites';
}
function inspectNetworkSite(site){
 if(!site||site.regional)site=rf.site||sites[0];
 const [xy,isZip]=trip.active&&!tripInside(rf.rx)?trip.prior:[rf.rx,rf.isZip];
 endNetwork();startRF(site.id,xy,isZip);fitLink();
}
function startNetwork(routeMode=false,restoring=false){
 if(netState.active&&trip.active===routeMode){fitRF();return}
 if(expanded)expandMap(false);
 const fromRF=rf.on;
 if(!restoring&&!fromRF){rf.rx=position(...origins[$('origin').value]);rf.isZip=true}
 if(!restoring&&!netState.active&&fromRF&&rf.site.local){
  netState.local=true;
  if(!netState.own.includes(rf.site.id))netState.own=[rf.site.id,...netState.own].slice(0,8);
 }else if(!restoring&&!netState.active&&(fromRF||!netState.own.length))netState.local=false;
 setTrip(routeMode);netState.active=true;rf.on=true;selected=null;savedOnly=false;
 $('saved').setAttribute('aria-pressed','false');$('total').textContent=stars.size;
 document.body.classList.add('modeling','netOn');
 $('directory').hidden=$('detail').hidden=$('rfPanel').hidden=true;$('netPanel').hidden=routeMode;
 for(const b of $('modes').children)b.setAttribute('aria-pressed',b.id===(routeMode?'tripTab':'netTab'));
 $('rings').closest('label').hidden=true;
 if(routeMode){$('tripPanel').scrollTop=0;updateTrip();fitTrip();return}
 $('netPanel').scrollTop=0;updateNetwork();fitRF();
}
$('netTab').onclick=()=>startNetwork();
function netPath(){
 let path='<path d="'+rf.boundary+'" fill="none" stroke="#e3f5ff" stroke-width="1.4" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>';
 const point=netState.point;
 if(!point?.complete||!point.count)return path;
 const winner=point.rows[0],site=winner.site,base=[site.latitude,site.longitude];
 const [latitude,longitude]=coords(...rf.rx),heading=bearingAngle(base,{latitude,longitude});
 const arc=Array.from({length:41},(_,i)=>pointAt(base,heading,winner.link.mi*i/40).join(' ')).join('L');
 return path+'<path d="M'+arc+'" fill="none" stroke="#081821" stroke-width="4" vector-effect="non-scaling-stroke"/><path d="M'+arc+'" fill="none" stroke="white" stroke-width="2" stroke-dasharray="7 4" vector-effect="non-scaling-stroke"/>';
}
function netRowSite(s,i){
 return '<button data-inspect="'+i+'" title="Open '+s.callsign+' in Coverage"><i style="background:'+netColors[i]+'"></i>'+s.callsign+'</button>';
}
for(const el of [$('netRows'),$('netShares')])el.onclick=e=>{
 const b=e.target.closest('[data-inspect]');if(b)inspectNetworkSite(netState.list[+b.dataset.inspect]);
};
function netRead(){
 const n=netState;if(!n.models)return;
 const minimum=netMin(),point=n.point=networkMarker(n.models,rf.rx,minimum);
 const {complete,count,rows,known,group,best,winner}=point;
 const [lat,lon]=coords(...rf.rx);
 const outside=distance(n.center,{latitude:lat,longitude:lon})>n.foot.radius;
 $('netPointName').textContent=rf.isZip?'Station · '+$('origin').value:'Map station';
 $('netReset').hidden=rf.isZip;
 $('netSpot').textContent=netCoords(rf.rx)+(outside?' · Outside study circle':'');
 $('netCard').style.setProperty('--top',!complete?netMissing:count?netColors[winner]:netGap);
 const short=minimum-best;
 const name=!complete?'Incomplete prediction':count?nameOf(rows[0].site)+' · '+netMargin(best)+' dB':'Coverage gap · '+(short<.05?'&lt;0.1':short.toFixed(1))+' dB short';
 const outputs=new Set(rows.filter(r=>r.link&&r.link.score>=minimum).map(r=>r.site.output_hz)).size;
 const note=!complete?known+' of '+rows.length+' paths available. No final ranking.':count?count+' of '+rows.length+' qualify · '+outputs+' distinct output'+(outputs===1?'':'s')+(count>1&&rows[1].link.score===best?' · Tied lead':''):'No site meets '+minimum+' dB in both directions.';
 $('netHeadline').innerHTML=name;$('netReason').textContent=note;
 const cell=v=>'<td class="'+(v<minimum?'miss':'')+'">'+netMargin(v)+'</td>';
 $('itmNet').hidden=!activeITM;
 if(activeITM){
  const flags=rows.reduce((all,row)=>all|(row.link?.itmFlags||0),0);
  $('itmNet').textContent=(complete?'Best two-way margin · ITM '+signed(rows[0].link.score)+' dB · Atlas '+
   signed(Math.max(...rows.map(row=>row.link.classicScore)))+' dB':'Incomplete comparison. ITM requires at least 1 km and complete terrain.')+' '+itmWarnings(flags);
 }
 $('netRows').innerHTML=rows.map(({site,i,link})=>{
  const correction=n.models[i].model.p;
  const label=(correction.downAdjust||correction.upAdjust)?'<sup title="Field offset applied">*</sup>':'';
  return '<tr'+(complete&&count&&i===winner?' class="top"':'')+'><th>'+netRowSite(site,i)+label+'</th>'+(link?cell(link.dm)+cell(link.um)+cell(link.score):'<td colspan="3">Unknown</td>')+'</tr>';
 }).join('');
 const repeated=n.list.filter((s,i)=>n.list.some((t,j)=>i!==j&&s.output_hz===t.output_hz));
 $('netShared').hidden=!repeated.length;
 $('netShared').textContent='Shared output · '+[...new Set(repeated.map(mhz))].join(', ')+' MHz. Overlap counts sites, including those on the same frequency.';
 $('netStation').hidden=false;$('netExportPoint').disabled=false;
 $('rfBubble').textContent=$('netHeadline').textContent+' · '+(group==='unknown'?'Unknown':count+' qualifying');
 $('rfBubble').hidden=false;
 for(const [i,pin] of Array.from($('pins').querySelectorAll('.networkPin')).entries())pin.classList.toggle('winning',!!(complete&&count&&i===winner));
}
function netMove(xy,isZip=false){
 if(!rf.dem||!Number.isFinite(elevation(rf.dem,...xy))){
  $('netSpot').textContent='Outside the terrain grid. Station unchanged.';return;
 }
 rf.rx=xy;rf.isZip=isZip;netRead();paint();
}
function netPaint(){
 const n=netState,c=n.combined;if(!c)return;
 const mode=n.mode,legend=networkLegend(mode,n.list,c.minimum),size=n.foot.size;
 const palette=legend.map(({color})=>[1,3,5].map(j=>parseInt(color.slice(j,j+2),16)));
 const heat=$('heat');heat.width=heat.height=size;
 const ctx=heat.getContext('2d'),img=ctx.createImageData(size,size);
 for(let k=0;k<size*size;k++){
  if(!n.foot.mask[k])continue;
  const index=networkColor(mode,c,k,n.list.length);
  img.data.set(palette[index],4*k);
  img.data[4*k+3]=mode==='gaps'&&c.count[k]?58:255;
 }
 ctx.putImageData(img,0,0);heat.style.opacity=+$('netAlpha').value/100;
 $('heatKey').classList.remove('duplex');
 $('heatKey').innerHTML='<b>'+netNames[mode]+' · ≥'+c.minimum+' dB</b>'+legend.map(({color,label})=>'<span><i style="background:'+color+'"></i>'+label+'</span>').join('');
 heat.hidden=$('heatKey').hidden=false;paint();
}
function netProgress(message){
 $('netStatus').hidden=false;
 $('netStatus').textContent=message;
 $('heatKey').classList.remove('duplex');
 $('heatKey').hidden=false;
 $('heatKey').textContent=message;
}
function netResults(){
 const n=netState;if(!n.layers)return;
 const c=n.combined=networkCombine(n.foot,n.layers,netMin());
 const entries=[['gap','Gap',netGap],['single','One site','#ffc453'],['overlap','Two or more','#4adcb7'],['unknown','Unknown',netMissing]];
 $('netBar').innerHTML=entries.map(([k,label,color])=>'<span style="background:'+color+';width:'+100*c.totals[k]/n.foot.inside+'%"></span>').join('');
 $('netCounts').innerHTML=entries.map(([k,label,color])=>'<div><i style="background:'+color+'"></i><span>'+label+'</span><span>'+netNumber(c.totals[k])+'</span><b>'+netPercent(c.totals[k],n.foot.inside).replace('<','&lt;')+'</b></div>').join('');
 $('netShares').innerHTML=n.list.map((s,i)=>'<tr><th>'+netRowSite(s,i)+'</th><td>'+netPercent(c.usable[i],c.valid).replace('<','&lt;')+'</td><td>'+netPercent(c.wins[i],c.valid).replace('<','&lt;')+'</td></tr>').join('');
 $('netWeak').disabled=!c.valid;$('netWeak').textContent=c.totals.gap?'Find deepest gap':'Find weakest point';
 $('netStats').hidden=false;$('netStatus').hidden=true;$('netExportGrid').disabled=false;
 rf.grid=n.foot;netPaint();
}
async function updateNetwork(){
 const n=netState,token=++rf.job;
 n.list=netSites();n.point=n.combined=n.layers=n.models=null;
 rf.tx=rf.point=rf.grid=null;
 const radius=+$('netRadius').value;
 const f=n.foot=netFootprint(n.center,radius,$('netFine').checked?301:181);
 rf.boundary=ring(n.center,radius);
 $('netSelected').textContent=n.list.length+(n.list.length===1?' repeater':' repeaters')+' selected';
 $('netSource').textContent=n.local?'Local sites':'Practice · Fictional DFW sites';
 $('dataNotice').textContent=n.local?'Local settings · Unverified prediction':'Synthetic data · Not for on-air use';
 $('fixtureTag').textContent=n.local?'Local sites':'Demo sites';
 $('netStation').hidden=$('netStats').hidden=$('heat').hidden=$('heatKey').hidden=$('rfBubble').hidden=true;
 $('netExportPoint').disabled=$('netExportGrid').disabled=true;
 $('emOpen').disabled=true;
 $('netSetup').textContent='Loading radio settings…';
 $('netCenter').textContent=n.center.map(v=>v.toFixed(4)).join(', ')+' · ~'+Math.round(radius*2*metrePerMile/f.size)+' m per cell';
 netProgress('Reading terrain and land cover…');
 for(const b of $('netProfiles').children)b.setAttribute('aria-pressed',b.dataset.netprofile===rf.station);
 for(const b of $('netViews').children)b.setAttribute('aria-pressed',b.dataset.netview===n.mode);
 netPins();paint();
 try{
  await unpackTerrain();if(token!==rf.job)return;
  n.models=n.list.map(site=>{
   const p=paramsFor(rf.station,site);
   return {site,model:txModel(site,rf.dem,p),key:networkLayerKey(f,site,rf.station,p)};
  });
  const p=n.models[0].model.p;
  $('netSetup').textContent=p.stationWatts+' W · '+p.rx+' m · '+antennas[p.system.station.a.type][0]+' · '+(p.env.mode==='fixed'?p.env.fixed+' dB fixed':environments[p.env.mode].name+' · '+entries[p.env.entry])+(n.models.some(m=>m.model.p.downAdjust||m.model.p.upAdjust)?' · * Field offset applied':'');
  $('emOpen').disabled=false;
  netRead();paint();
  const layers=[];let tick=performance.now();
  for(const {model,key} of n.models){
   let layer=n.cache.get(key);
   if(!layer){
    layer=networkLayer(f,model);
    for(let j=0;j<f.size;j++){
     layer.row(j);
     if(performance.now()-tick>=20){
      const pct=Math.floor(100*(layers.length+(j+1)/f.size)/n.list.length);
      netProgress('Calculating '+(layers.length+1)+' of '+n.list.length+' sites · '+pct+'%');
      await new Promise(resolve=>setTimeout(resolve,0));
      if(token!==rf.job)return;tick=performance.now();
     }
    }
    layer={scores:layer.scores};
   }
   n.cache.delete(key);n.cache.set(key,layer);
   if(n.cache.size>18)n.cache.delete(n.cache.keys().next().value);
   layers.push(layer);
  }
  n.layers=layers;netResults();
 }catch(e){
  if(token!==rf.job)return;
  $('emOpen').disabled=false;
  $('heatKey').hidden=true;$('netStatus').hidden=false;$('netStatus').textContent='Network unavailable. Check the selected sites and open the file in a browser with gzip support.';console.error(e);
 }
}
for(const b of $('netViews').children)b.onclick=()=>{
 netState.mode=b.dataset.netview;
 for(const x of $('netViews').children)x.setAttribute('aria-pressed',x===b);
 netPaint();
};
for(const b of $('netProfiles').children)b.onclick=()=>{
 if(rf.station===b.dataset.netprofile)return;
 rf.station=b.dataset.netprofile;updateNetwork();
};
$('netMin').onchange=()=>{netRead();netResults();paint()};
$('netRadius').onchange=()=>{updateNetwork();fitRF()};
$('netFine').onchange=updateNetwork;
$('netAlpha').oninput=()=>{$('netPct').textContent=$('netAlpha').value+'%';$('heat').style.opacity=+$('netAlpha').value/100};
$('netReset').onclick=()=>{netMove(position(...origins[$('origin').value]),true);revealMarker()};
$('netFit').onclick=()=>{fitRF();if(media.matches)$('map').scrollIntoView({block:'start'})};
$('netRecenter').onclick=()=>{netState.center=coords(...rf.rx);updateNetwork();fitRF()};
$('netDFW').onclick=()=>{netState.center=netDefault;updateNetwork();fitRF()};
function revealMarker(){
 const [x,y]=rf.rx;move(x,y);
 if(media.matches)$('map').scrollIntoView({block:'start'});
}
$('netWeak').onclick=()=>{
 const {foot,combined:c}=netState;
 if(!c?.valid)return;
 let min=Infinity,idx=-1;
 c.best.forEach((m,i)=>{if(m<min){min=m;idx=i}});
 netMove(foot.xy(idx%foot.size,Math.floor(idx/foot.size)));revealMarker();
};
function exportNetwork(grid){
 const n=netState;
 const content=grid?netGridCSV(n.foot,n.combined,n.list,n.layers,rf.station,activeITM):netPointCSV(n.point,rf.rx,n.models,rf.station,netMin());
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
 a.download='Atlas-Network-'+rf.station+'-'+netMin()+'dB-'+(grid?'grid':'station')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
$('netExportPoint').onclick=()=>exportNetwork(false);
$('netExportGrid').onclick=()=>exportNetwork(true);
