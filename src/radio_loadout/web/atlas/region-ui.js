const region={cache:new Map(),base:null,plan:null,active:null,using:false,custom:[],notice:'',batch:60};
const regionNotes={no_memory:'No free memories allocated',no_nearby_site:'No selected site in range',missing_elevation:'Elevation unavailable',missing_land_cover:'Land cover unavailable',incomplete_path:'Missing path data or link shorter than 64 m'};
const regionOriginal=()=>new Map([...region.base].map(([k,v])=>[k,{...v}]));
async function regionPrepare(){
 if(!region.base){
  if(!region.unpack)region.unpack=(async()=>{
   region.base=regionUnpack(await atlasPack('austin-region.gz'));
   region.cache=regionOriginal();
  })().catch(error=>{region.unpack=null;throw error});
  await region.unpack;
 }
}
function regionStop(){
 if(region.active){region.active.abort();region.active=null}
}
function regionBusy(){
 regionStop();$('regionProfileBox').hidden=true;region.plan=null;region.notice='';
 $('regionLoad').hidden=$('regionStop').hidden=$('regionClear').hidden=true;
 $('regionInfo').textContent='Checking path data…';$('regionRead').textContent='';$('regionHint').textContent='';
}
function regionPoint(r){
 $('regionSeek').value=trip.index;
 $('regionSeek').setAttribute('aria-valuetext','Mile '+tripDistance(r.mile)+' · '+(Number.isFinite(r.ground)?Math.round(r.ground)+' m':'Unknown elevation')+' · '+(r.land?.inferred||'Unknown cover'));
 const height=Number.isFinite(r.ground)?Math.round(r.ground)+' m elevation':'No elevation';
 const label=r.land?Math.round(100*r.land.built)+'% built · '+Math.round(100*r.land.trees)+'% trees':'No land cover';
 $('regionRead').textContent='Mi '+tripDistance(r.mile)+' · '+height+' · '+label;
}
function regionStatus(){
 const {plan,current:cache}=region;if(!plan)return;
 const tasks=plan.tooLarge?[]:regionRequests(plan,cache);
 const h=tasks.filter(j=>j.type==='h').length;
 const remote=disc.on&&disc.device?.free===0?'No free radio memories. ':plan.remote?'No candidate within '+(disc.on?disc.radius:regionRange)+' mi at '+plan.remote+' samples. Add route sites. ':'';
 const bulk=tasks.length>region.batch;
 $('regionTitle').textContent=plan.tooLarge?'Large study area':tasks.length?'More data available':!plan.jobs.size?'DFW data included':'Route data loaded';
 $('regionInfo').textContent=plan.tooLarge?'This study exceeds 320 extra tile locations. Use a shorter route or choose closer sites.':remote+(tasks.length?
  h+' elevation · '+(tasks.length-h)+' cover files needed.':(plan.jobs.size?plan.jobs.size+' regional tile location'+(plan.jobs.size===1?'':'s')+' available.':'Elevation and land cover are available offline.'));
 $('regionHint').textContent=region.notice+(tasks.length?' Loading shares tile locations with AWS and Microsoft.':'');
 $('regionLoad').textContent=bulk?'Load next '+region.batch+' files online':'Load missing data online';
 $('regionLoad').hidden=!tasks.length;$('regionStop').hidden=true;
 $('regionClear').hidden=!region.downloaded;
 window.dispatchEvent(new Event('atlas-region-ready'));
}
async function regionFetch(request,signal){
 const ctrl=new AbortController(),stop=()=>ctrl.abort();
 signal.addEventListener('abort',stop,{once:true});
 const timer=setTimeout(stop,35000);
 try{
  const response=await fetch(request.url,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
  if(!response.ok||Number(response.headers.get('content-length'))>6000000)throw Error('Raster request failed');
  const bytes=new Uint8Array(await response.arrayBuffer());
  return regionDecode(request.type,await regionPNG(bytes,request.type));
 }finally{clearTimeout(timer);signal.removeEventListener('abort',stop)}
}
async function regionLoad(){
 const {plan,cache}=region;
 if(!plan||plan.tooLarge||region.active||!trip.active)return;
 const tasks=regionRequests(plan,region.current).slice(0,region.batch);if(!tasks.length)return;
 // Protect the bundled tiles and all tiles required by this analysis.
 for(const id of cache.keys()){
  if(cache.size+tasks.length<=regionLimit+region.base.size)break;
  if(!region.base.has(id)&&!plan.jobs.has(id))cache.delete(id);
 }
 const ctrl=region.active=new AbortController();let next=0,ok=0,bad=0;
 const current=()=>region.active===ctrl;
 $('regionLoad').hidden=$('regionClear').hidden=true;$('regionStop').hidden=false;
 $('regionTitle').textContent='Loading route data';
 $('regionHint').textContent='You can stop and keep the files loaded so far.';
 const progress=()=>$('regionInfo').textContent=(ok+bad)+' / '+tasks.length+' files · '+bad+' failed';
 progress();
 async function worker(){
  while(current()&&!ctrl.signal.aborted&&next<tasks.length){
   const request=tasks[next++];
   try{
    const raster=await regionFetch(request,ctrl.signal);
    if(!current()||ctrl.signal.aborted)return;
    regionPut(cache,request,raster);region.downloaded=true;ok++;
   }catch{
    if(!current()||ctrl.signal.aborted)return;
    bad++;
   }
   progress();
  }
 }
 await Promise.all([worker(),worker(),worker()]);
 if(!current())return;
 region.active=null;
 const msg=(ctrl.signal.aborted?'Stopped. ':'')+ok+' files loaded.'+(bad?' '+bad+' failed. Retry missing files or keep unknown sections.':'');
 await updateTrip(false,msg);
}
$('regionLoad').onclick=regionLoad;
$('regionStop').onclick=()=>region.active?.abort();
$('regionClear').onclick=()=>{
 regionStop();region.cache=regionOriginal();region.downloaded=false;updateTrip(false,'Cleared temporary data. Offline downloads are unchanged.');
};
function regionEdit(){
 $('regionError').hidden=true;$('regionDialog').showModal();
}
$('regionEdit').onclick=regionEdit;
$('regionClose').onclick=()=>$('regionDialog').close();
$('regionUse').onclick=()=>{
 try{
  region.custom=regionSites($('regionRows').value);region.using=true;disc.on=false;
  $('regionDialog').close();updateTrip();
 }catch(e){$('regionError').textContent=e.message;$('regionError').hidden=false}
};
$('regionNetwork').onclick=()=>{disc.on=false;region.using=false;$('regionDialog').close();updateTrip()};
// The profile shares the original route samples. Break the trace at missing pixels.
function regionProfile(samples){
 const chart=$('regionChart'),colors={woods:'#5fe6a9',dense:'#ffb867',urban:'#ffb867',suburb:'#ffb867',open:'#9cbfdb'};
 let low=Infinity,high=-Infinity;
 for(const p of samples)if(Number.isFinite(p.ground)){low=Math.min(low,p.ground);high=Math.max(high,p.ground)}
 const terrain=[],ribbon=[];let active=false,last=null;
 const width=600,k=width/(samples.length-1);
 for(let i=0;i<samples.length;i++){
  const p=samples[i],left=Math.max(0,(i-.5)*k),right=Math.min(width,(i+.5)*k);
  if(Number.isFinite(p.ground)){
   const y=high===low?28:50-(p.ground-low)*45/(high-low);
   terrain.push((active?'L':'M')+(i*k).toFixed(2)+' '+y.toFixed(2));active=true;
  }else active=false;
  const color=colors[p.land?.inferred]||'#697989';
  if(last?.color===color)last.right=right;
  else{last={color,left,right};ribbon.push(last)}
 }
 chart.innerHTML='<path fill="none" stroke="#8de5f5" stroke-width="2" d="'+terrain.join('')+'" vector-effect="non-scaling-stroke"></path>'+
   ribbon.map(r=>'<rect y="57" height="7" x="'+r.left+'" width="'+(r.right-r.left)+'" fill="'+r.color+'"></rect>').join('');
 $('regionRange').textContent=Number.isFinite(low)?'Ground profile · '+Math.round(low)+'–'+Math.round(high)+' m':'Ground profile · No heights';
 $('regionSeek').max=samples.length-1;
}
$('regionSeek').oninput=e=>tripSelect(Number(e.target.value),true);
