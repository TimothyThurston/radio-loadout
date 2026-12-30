// ATL-016. All plans use fractional Web Mercator tiles at zoom 11.
// The session cache may already contain part of a multi-sheet land-cover tile.
const offlineMaxBytes=128*1024*1024,offlineMaxFiles=512,offlineMaxMap=360;
const offlineLayers=['streets','terrain','aerial'];
function offlinePlan({route,geometry,paths,width,viewport,terrain,layer,zoom},base,session,saved){
 tripAssert(terrain||layer!=='none','Select at least one data layer.');
 tripAssert(layer==='none'||offlineLayers.includes(layer),'Choose a USGS map layer.');
 tripAssert([10,11,12,13,14].includes(zoom)&&[1,3,5,10].includes(width),'Choose a valid width and zoom.');
 const jobs=new Map(),files=new Map();
 const limit='Area too large. Zoom in, shorten the route, or choose less detail.';
 let mapCount=0,requests=0,estimate=0,reused=0;
 function tile(x,y,cover){
  if(regionDFW(x,y))return;
  const id=regionKey(x,y);
  if(!jobs.has(id))jobs.set(id,{x,y,tile:id,cover:false});
  if(cover)jobs.get(id).cover=true;
  tripAssert(jobs.size<=regionLimit,limit);
 }
 function add(file){
  if(files.has(file.key))return;
  file.saved=saved.has(file.key);
  if(file.saved)reused++;
  else{
   requests+=file.urls.length;
   estimate+=file.bytes;
  }
  files.set(file.key,file);
  tripAssert(files.size<=offlineMaxFiles&&requests<=offlineMaxFiles,limit);
 }
 function rectangle(left,top,right,bottom){
  if(terrain){
   // Pad for bilinear elevation and terminal cover samples.
   for(let x=Math.floor(left-.04);x<=Math.floor(right+.04);x++)
    for(let y=Math.floor(top-.04);y<=Math.floor(bottom+.04);y++)tile(x,y,true);
  }
  if(layer==='none')return;
  for(let z=zoom;z>=5;z--){
   const factor=2**(z-11);
   for(let x=Math.floor(left*factor);x<=Math.floor(right*factor);x++)
    for(let y=Math.floor(top*factor);y<=Math.floor(bottom*factor);y++){
     const key=[layer,z,x,y].join('-');
     if(files.has(key)||embedded[[source[layer].pack,z,x,y].join('-')])continue;
     tripAssert(++mapCount<=offlineMaxMap,limit);
     add({key,type:'map',urls:[tileURL(layer,z,x,y)],bytes:65536});
    }
  }
 }
 if(route){
  tripAssert(geometry&&(!terrain||paths),'Wait for route analysis to finish.');
  if(terrain){
   tripAssert(!paths.tooLarge,limit);
   for(const j of paths.jobs.values())tile(j.x,j.y,j.cover);
  }
  // Half a sampling step covers the ground between successive centers.
  for(const {xy:[x,y]} of tripSamples(geometry,1)){
   const u=(x/world+ref[0])*2048,v=(y/world+ref[1])*2048;
   const pad=(width+.51)*2048/(2*Math.PI*earth*Math.cos(regionLat(v)*rad));
   rectangle(u-pad,v-pad,u+pad,v+pad);
  }
 }else{
  const {x,y,scale,w,h}=viewport;
  const u=(x/world+ref[0])*2048,v=(y/world+ref[1])*2048;
  const dx=w*1024/(world*scale),dy=h*1024/(world*scale);
  tripAssert(roadValid(coords(x,y))&&Number.isFinite(dx)&&Number.isFinite(dy)&&dx>0&&dy>0,'Center the map within the contiguous US.');
  rectangle(u-dx,v-dy,u+dx,v+dy);
 }
 for(const j of jobs.values()){
  const bundled=base.get(j.tile),local=session.get(j.tile);
  for(const type of j.cover?['h','c']:['h']){
   if(bundled?.[type])continue;
   const key=type+'-'+j.tile;
   const sheets=type==='c'?regionSheets(j.x,j.y):[];
   const urls=type==='h'?(local?.h?[]:[regionURL('h',j.x,j.y)]):
    sheets.filter(s=>!local?.sheets?.has(s)).map(s=>regionURL('c',j.x,j.y,s));
   add({...j,key,type,urls,bytes:type==='h'?131072:65536});
  }
 }
 return {files,requests,estimate,reused,mapCount};
}
function offlineIndex(packs){
 const keys=new Map();
 for(const pack of packs)for(const [key,size] of pack.files)keys.set(key,size);
 return {keys,bytes:[...keys.values()].reduce((a,b)=>a+b,0)};
}
// Choose the nearest saved parent when the user zooms beyond saved detail.
// Stretch it only as a display fallback. RF calculations always use z11 data.
function offlineAncestor(t,layer,keys,online){
 if(!keys.size||!offlineLayers.includes(layer))return null;
 for(let z=t.z;z>=(online?t.z:5);z--){
  const factor=2**(t.z-z),x=Math.floor(t.x/factor),y=Math.floor(t.y/factor);
  const key=[layer,z,x,y].join('-');
  if(keys.has(key))return {key,z,x,y,size:t.size*factor,
   left:t.left-(t.x-x*factor)*t.size,top:t.top-(t.y-y*factor)*t.size};
 }
 return null;
}
