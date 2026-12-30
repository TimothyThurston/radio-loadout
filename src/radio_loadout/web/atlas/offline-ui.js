// A download is an explicit, bounded request. Opening a map or project only
// reads local tiles. Publish a pack once every requested file validates.
(()=>{
 const dialog=$('offlineDialog');
 const format=n=>n<1048576?Math.ceil(n/1024)+' KiB':(n/1048576).toFixed(1)+' MiB';
 const title=k=>k==='none'?'RF data':source[k].name;
 let plan=null,job=null,removing=null,ready=false;
 function status(message='',error=false){
  $('offlineStatus').textContent=message;$('offlineStatus').dataset.error=error;
 }
 function preview(){
  plan=null;
  const route=$('offlineScope').value==='route',layer=$('offlineLayer').value;
  const terrain=$('offlineTerrain').checked,zoom=+$('offlineZoom').value,width=+$('offlineWidth').value;
  $('offlineWidth').disabled=!route;$('offlineZoom').disabled=layer==='none';
  $('offlineSave').disabled=true;$('offlineCounts').textContent='';$('offlinePrivacy').textContent='';
  if(!ready)return;
  if(region.active){
   $('offlineSummary').textContent='Finish or stop the temporary terrain download first.';return;
  }
  try{
   const viewport={x:view.x,y:view.y,w:surface.clientWidth,h:surface.clientHeight,scale};
   const data=offlinePlan({route,layer,terrain,zoom,width,viewport,geometry:trip.geo,paths:region.plan},region.base,region.cache,offline.keys);
   const {files,requests,estimate,reused,mapCount}=data;
   if(!files.size){
    $('offlineSummary').textContent='Already included in Atlas. No download needed.';return;
   }
   const items=[...files.values()],count=t=>items.filter(f=>f.type===t).length;
   $('offlineSummary').textContent=requests+' online requests · About '+format(estimate)+' new';
   $('offlineCounts').textContent=mapCount+' map · '+count('h')+' elevation · '+count('c')+' cover tiles · '+reused+' shared';
   const providers=[];
   if(items.some(f=>!f.saved&&f.type==='map'))providers.push('USGS');
   if(items.some(f=>!f.saved&&f.type==='h'&&f.urls.length))providers.push('AWS');
   if(items.some(f=>!f.saved&&f.type==='c'&&f.urls.length))providers.push('Microsoft');
   $('offlinePrivacy').textContent=(route&&terrain?'Includes modeled repeater paths. ':'')+
    (requests?'Downloading shares approximate locations with '+providers.join(', ')+'. Map size is estimated.':'Uses local data only.');
   tripAssert(offline.packs.length<50,'Remove a download before adding another (50 maximum).');
   if(!mapCount)tripAssert(offline.bytes+estimate<=offlineMaxBytes,'Remove a download or choose a smaller area.');
   const center=route?trip.geo.at(trip.geo.length/2):[view.x,view.y];
   plan={...data,route,layer,zoom,terrain,width,center,revision:offline.revision};
   $('offlineSave').disabled=false;$('offlineSave').textContent=requests?'Download area':'Save area';
  }catch(e){$('offlineSummary').textContent=e.message}
 }
 function showPack(pack){
  // Do not reveal the saved location to a currently enabled online layer.
  $('network').checked=false;resetTiles();dialog.close();
  if(rf.on)leaveRF();
  selected=null;render();
  if(pack.layer!=='none')changeStyle(pack.layer);
  move(...pack.center,zScale(pack.zoom)/baseScale());
  if(media.matches)$('map').scrollIntoView({block:'start'});
 }
 function list(){
  $('offlineUsage').textContent=format(offline.bytes)+' of 128 MiB · '+offline.keys.size+' unique tiles';
  const box=$('offlineList');box.replaceChildren();
  if(!offline.packs.length)box.textContent='No offline downloads yet.';
  for(const pack of offline.packs){
   const row=document.createElement('article'),info=document.createElement('div'),name=document.createElement('strong');
   const detail=document.createElement('span'),date=document.createElement('span');
   name.textContent=pack.name;
   detail.textContent=(pack.route?'Route ±'+pack.width+' mi':'Map area')+' · '+title(pack.layer)+
    (pack.layer==='none'?'':' Z'+pack.zoom+(pack.terrain?' + RF':''));
   date.textContent=new Date(pack.saved).toLocaleDateString()+' · '+format(offlineIndex([pack]).bytes)+' incl. shared';
   info.append(name,detail,date);row.append(info);
   if(pack.layer!=='none'){
    const show=document.createElement('button');show.textContent='View';show.onclick=()=>showPack(pack);row.append(show);
   }
   const remove=document.createElement('button');remove.className='offlineRemove';remove.textContent='Remove';
   remove.onclick=()=>{
    removing=pack;status();
    $('offlineQuestion').textContent='Remove “'+pack.name+'”?';
    const bytes=offline.bytes-offlineIndex(offline.packs.filter(p=>p!==pack)).bytes;
    $('offlineRelease').textContent='Frees '+format(bytes)+'. Other downloads, shared tiles and projects stay intact.';
    review(true);$('offlineKeep').focus();
   };
   row.append(remove);box.append(row);
  }
 }
 function review(on){
  $('offlineReview').hidden=!on;$('offlineForm').hidden=$('offlineSaved').hidden=on;
  dialog.scrollTop=0;
 }
 function refresh(state){
  offlineUse(state);resetTiles();paint();
  if(trip.active&&!trip.drawing)updateTrip();
 }
 function lock(value){
  $('offlineClose').disabled=$('offlineInputs').disabled=$('offlineConfirm').disabled=$('offlineKeep').disabled=value;
  $('offlineList').inert=value;
 }
 function problem(e){
  status(e instanceof DOMException?'Storage unavailable or full. Check browser permissions and available space.':e.message,true);
 }
 async function open(route){
  if(job)return;
  review(false);ready=false;lock(true);dialog.showModal();status('Checking local storage…');
  $('offlineList').replaceChildren();$('offlineUsage').textContent='';$('offlineSummary').textContent='';
  const available=trip.active&&!trip.drawing;
  $('offlineScope').options[1].disabled=!available;
  $('offlineScope').value=route&&available?'route':'view';
  $('offlineName').value=(route?trip.title:coords(view.x,view.y).map(x=>x.toFixed(3)).join(', ')).slice(0,64);
  $('offlineLayer').value=offlineLayers.includes(style)?style:'streets';
  $('offlineZoom').value=route?'11':String(clamp(Math.round(zoomAt(scale)),10,14));
  $('offlineTerrain').checked=true;preview();
  try{
   await offlineReady;
   const state=await offlineStore.list();
   if(state.revision!==offline.revision)refresh(state);
   list();await regionPrepare();ready=true;status();preview();
  }catch(e){problem(e)}
  finally{lock(false);$('offlineInputs').disabled=!ready}
 }
 async function imagery(url,signal){
  const controller=new AbortController(),cancel=()=>controller.abort();
  signal.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,20000);
  try{
   const res=await fetch(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
   if(!res.ok||!/^image\/(jpe?g|png)\b/i.test(res.headers.get('content-type'))||+res.headers.get('content-length')>1048576)
    throw Error('Unexpected USGS map response.');
   const blob=await res.blob();
   tripAssert(blob.size>0&&blob.size<=1048576,'Invalid USGS tile size.');
   const image=await createImageBitmap(blob);
   const valid=image.width===256&&image.height===256;image.close();
   tripAssert(valid,'Unexpected USGS tile dimensions.');
   // Some WebKit contexts cannot commit Blobs to IndexedDB. Store
   // validated image bytes and create the display Blob only on demand.
   return blob.arrayBuffer();
  }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
 }
 async function getFile(file,signal){
  if(file.type==='map')return imagery(file.urls[0],signal);
  const original=region.cache.get(file.tile);
  if(!file.urls.length)return original[file.type];
  if(file.type==='h'){
   const h=await regionFetch({...file,url:file.urls[0]},signal);
   tripAssert(h.some(v=>v!==-32768),'No elevation returned for a requested tile.');return h;
  }
  // Assemble sheets in isolation so cancellation cannot change a live study.
  const row={sheets:new Set(original?.sheets),partial:original?.partial?.slice(),c:original?.c?.slice()};
  const scratch=new Map([[file.tile,row]]);
  for(const sheet of regionSheets(file.x,file.y)){
   if(row.sheets.has(sheet))continue;
   signal.throwIfAborted();
   const req={...file,sheet,url:regionURL('c',file.x,file.y,sheet)};
   regionPut(scratch,req,await regionFetch(req,signal));
  }
  tripAssert(row.c.some(v=>v!==255),'No land cover returned for a requested tile.');
  return row.c;
 }
 async function change(previous,packs,added){
  const state=await offlineStore.commit(previous,packs,added);
  refresh(state||await offlineStore.list());list();
  if(!state)throw Error('Downloads changed in another tab. Review the list and retry.');
 }
 async function save(){
  if(!ready||job||!plan)return;
  const name=$('offlineName').value.trim();
  if(!name||offline.packs.some(p=>p.name===name))return status('Enter an unused download name.',true);
  const {files,route,layer,terrain,zoom,center,width,revision}=plan;
  const previous={revision,packs:offline.packs};
  const ctrl=job=new AbortController(),signal=ctrl.signal;
  const tasks=[...files.values()].filter(f=>!f.saved);
  const added=new Map(),bar=$('offlineBar');
  let bytes=0,next=0,error=null;
  lock(true);$('offlineProgress').hidden=false;$('offlineCancel').disabled=false;
  bar.value=0;bar.max=Math.max(1,tasks.length);
  const progress=()=>status('Preparing '+added.size+' of '+tasks.length+' new tiles · '+format(bytes));
  progress();
  async function worker(){
   while(!signal.aborted&&next<tasks.length){
    const file=tasks[next++];
    try{
     const value=await getFile(file,signal);
     if(signal.aborted)return;
     bytes+=value.byteLength;
     tripAssert(offline.bytes+bytes<=offlineMaxBytes,'Atlas storage limit reached.');
     added.set(file.key,value);bar.value=added.size;progress();
    }catch(e){
     if(!signal.aborted){
      error=e.message==='Atlas storage limit reached.'?e.message:
       'Could not load '+({map:'USGS imagery',h:'elevation',c:'land cover'})[file.type]+'. Check your connection and retry.';
      ctrl.abort();
     }
    }
   }
  }
  try{
   await Promise.all([worker(),worker()]);
   if(signal.aborted)return status((error||'Canceled.')+' No download was saved.',!!error);
   $('offlineCancel').disabled=true;status('Saving offline data…');
   const refs=[...files.keys()].map(key=>[key,offline.keys.get(key)??added.get(key).byteLength]);
   const pack={name,route,layer,terrain,zoom,width,center,saved:Date.now(),files:refs};
   await change(previous,[pack,...previous.packs],added);
   status('Saved “'+name+'” · '+format(bytes)+' added.');$('offlineName').value='';
  }catch(e){problem(e)}
  finally{job=null;lock(false);$('offlineProgress').hidden=true;preview()}
 }
 $('offlineConfirm').onclick=async()=>{
  const old=removing;if(!old)return;
  lock(true);
  try{
   await change(offline,offline.packs.filter(p=>p!==old));
   status('Removed “'+old.name+'”.');
  }catch(e){problem(e)}
  finally{removing=null;review(false);lock(false);preview()}
 };
 $('offlineKeep').onclick=()=>{removing=null;review(false)};
 $('offlineMap').onclick=()=>{layers(false);open(false)};
 $('offlineRoute').onclick=()=>open(true);
 $('offlineName').oninput=()=>status();
 $('offlineInputs').onchange=event=>{
  if(event.target!==$('offlineName')){status();preview()}
 };
 $('offlineSave').onclick=save;
 $('offlineClose').onclick=()=>dialog.close();
 $('offlineCancel').onclick=()=>job?.abort();
 dialog.oncancel=e=>{if($('offlineClose').disabled)e.preventDefault()};
 dialog.onclose=()=>{removing=null;ready=false;plan=null};
 window.addEventListener('atlas-region-ready',()=>{if(dialog.open&&!job)preview()});
 offlineReady.then(()=>{if(offline.keys.size){resetTiles();paint()}});
})();
