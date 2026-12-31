// ATL-009 · Same z11 pixel centers as the bundled DFW grids.
const regionRange=250,regionLimit=320;
const regionDemURL='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/';
const regionCoverURL='https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/11/';
const regionKey=(x,y)=>y*2048+x;
const regionDFW=(x,y)=>x>=467&&x<477&&y>=822&&y<832;
const regionX=x=>x*terrainScale+gridX+467*256;
const regionY=y=>y*terrainScale+gridY+822*256;
const regionLat=y=>Math.atan(Math.sinh(Math.PI*(1-y/1024)))/rad;
function regionSheets(x,y){
 const out=[];
 for(let a=Math.floor(regionLat(y+1)/3)*3;a<regionLat(y);a+=3)
 for(let b=Math.floor((x*360/2048-180)/3)*3;b<(x+1)*360/2048-180;b+=3)
  out.push('N'+a+'W'+String(-b).padStart(3,'0'));
 return out;
}
function regionURL(type,x,y,sheet){
 if(type==='h')return regionDemURL+x+'/'+y+'.png';
 return regionCoverURL+x+'/'+y+'@4x?collection=esa-worldcover&item=ESA_WorldCover_10m_2021_v200_'+sheet+'&assets=map&format=png';
}
// Cover the entire two-way path, including interpolation at tile edges.
// Environment loss is a terminal model. Only the first and last 250 m use land cover.
function regionPlan(samples,list,radius=regionRange){
 const jobs=new Map(),done=new Set();
 function add(x,y,cover){
  if(regionDFW(x,y))return;
  const tile=regionKey(x,y);
  if(!jobs.has(tile))jobs.set(tile,{x,y,tile,cover:false});
  if(cover)jobs.get(tile).cover=true;
 }
 function box(u,v,s,t,pad,cover=false){
  for(let i=Math.floor((Math.min(u,s)-pad)/256);i<=Math.floor((Math.max(u,s)+pad)/256);i++)
  for(let j=Math.floor((Math.min(v,t)-pad)/256);j<=Math.floor((Math.max(v,t)+pad)/256);j++)add(i,j,cover);
 }
 function terminal(u,v){
  const ix=Math.floor(u/256),iy=Math.floor(v/256);
  if(!done.has(regionKey(ix,iy))){add(ix,iy,true);done.add(regionKey(ix,iy))}
  if(u-ix*256<8||u-ix*256>247||v-iy*256<8||v-iy*256>247)box(u,v,u,v,8,true);
 }
 const towers=list.map(site=>{
  const ll=[site.latitude,site.longitude],[x,y]=position(...ll);
  return {ll,u:regionX(x),v:regionY(y)};
 });
 let remote=0,nearby=0;
 for(const {xy:[x,y]} of samples){
  const u=regionX(x),v=regionY(y),[latitude,longitude]=coords(x,y),target={latitude,longitude};
  let links=0;terminal(u,v);if(jobs.size>regionLimit)return {jobs,tooLarge:true};
  for(const {ll,u:a,v:b} of towers){
   const miles=distance(ll,target);
   if(miles>radius)continue;
   links++;
   terminal(a,b);
   if(jobs.size>regionLimit)return {jobs,tooLarge:true};
   const [mx,my]=pointAt(ll,bearingAngle(ll,target),miles/2);
   const ax=4*(regionX(mx)-(u+a)/2),ay=4*(regionY(my)-(v+b)/2);
   const n=Math.max(1,Math.ceil(Math.max(Math.abs(u-a),Math.abs(v-b))/48));
   let l=a,r=b;
   for(let i=1;i<=n;i++){
    const t=i/n,f=t*(1-t),s=a+(u-a)*t+ax*f,h=b+(v-b)*t+ay*f;
    box(l,r,s,h,2);l=s;r=h;
   }
  }
  if(links)nearby++;else remote++;
 }
 return {jobs,remote,nearby,tooLarge:jobs.size>regionLimit};
}
function regionRequests(plan,cache){
 const out=[];
 for(const j of plan.jobs.values()){
  const tile=cache.get(j.tile);
  if(!tile?.h)out.push({...j,type:'h',url:regionURL('h',j.x,j.y)});
  if(j.cover)for(const sheet of regionSheets(j.x,j.y)){
   if(!tile?.sheets?.has(sheet))out.push({...j,type:'c',sheet,url:regionURL('c',j.x,j.y,sheet)});
  }
 }
 return out;
}
// Decode data bytes without canvas gamma correction. Only the two noninterlaced
// eight-bit PNG encodings used by the endpoints are supported.
async function regionPNG(bytes,type){
 const h=type==='h',width=h?256:1024,bpp=h?3:2,stride=bpp*width;
 const check=ok=>tripAssert(ok,'Unexpected raster data');
 check(bytes.length>45&&bytes.length<6000000);
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 check(v.getUint32(0)===0x89504e47&&v.getUint32(4)===0x0d0a1a0a&&v.getUint32(12)===0x49484452&&v.getUint32(8)===13);
 check(v.getUint32(16)===width&&v.getUint32(20)===width&&bytes[24]===8&&bytes[25]===(h?2:4)&&!bytes[26]&&!bytes[27]&&!bytes[28]);
 const parts=[];let end=false;
 for(let i=33;i+12<=bytes.length;){
  const len=v.getUint32(i),code=v.getUint32(i+4);
  check(i+len+12<=bytes.length);
  if(code===0x49444154)parts.push(bytes.subarray(i+8,i+8+len));
  if(code===0x49454e44){end=true;break}
  i+=12+len;
 }
 check(end&&parts.length);
 const stream=new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
 const raw=new Uint8Array((stride+1)*width),reader=stream.getReader();
 let total=0;
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  if(value.length+total>raw.length){await reader.cancel();throw Error('Oversized raster')}
  raw.set(value,total);total+=value.length;
 }
 check(total===raw.length);
 const out=new Uint8Array(width*stride);
 for(let row=0,k=0,j=0;row<width;row++){
  const mode=raw[j++];check(mode<=4);
  for(let i=0;i<stride;i++,k++,j++){
   const a=i>=bpp?out[k-bpp]:0,b=row?out[k-stride]:0,c=row&&i>=bpp?out[k-stride-bpp]:0;
   let p=0;
   if(mode===1)p=a;
   else if(mode===2)p=b;
   else if(mode===3)p=(a+b)>>1;
   else if(mode===4){
    const da=Math.abs(b-c),db=Math.abs(a-c),dc=Math.abs(a+b-2*c);
    p=da<=db&&da<=dc?a:db<=dc?b:c;
   }
   out[k]=raw[j]+p;
  }
 }
 return out;
}
function regionDecode(type,pixels){
 if(type==='h'){
  tripAssert(pixels.length===196608,'Bad elevation size');
  const heights=new Int16Array(65536);
  for(let i=0,k=0;i<65536;i++,k+=3){
   const value=Math.round(pixels[k]*256+pixels[k+1]+pixels[k+2]/256-32768);
   heights[i]=value>=-500&&value<=9000?value:-32768;
  }
  return heights;
 }
 tripAssert(pixels.length===2097152,'Bad land cover size');
 const valid=new Uint8Array(256);
 for(const k of [10,20,30,40,50,60,70,80,90,95,100])valid[k]=1;
 const counts=new Uint16Array(65536);
 for(let i=0;i<1048576;i++){
  const v=pixels[2*i];if(pixels[2*i+1]!==255||!valid[v])continue;
  counts[(i>>12)*256+((i&1023)>>2)]+=1024+(v===50?32:v===10?1:0);
 }
 return counts;
}
function regionPut(cache,request,raster){
 const {tile,type,sheet}=request;
 const row=cache.get(tile)||{};
 if(type==='h')row.h=raster;
 else{
  row.sheets??=new Set();
  if(row.sheets.has(sheet))return;
  row.sheets.add(sheet);
  const total=row.partial||new Uint16Array(65536);
  row.c??=new Uint8Array(65536).fill(255);
  for(let i=0;i<65536;i++){
   if((total[i]>>10)<16)total[i]+=raster[i];
   const n=total[i]>>10;
   if(n!==16)continue;
   const built=Math.round(((total[i]>>5)&31)*15/16);
   const trees=Math.min(15-built,Math.round((total[i]&31)*15/16));
   row.c[i]=16*built+trees;
  }
  if(row.sheets.size<regionSheets(request.x,request.y).length)row.partial=total;
  else delete row.partial;
 }
 cache.set(tile,row);
}
function regionGrid(dem,cover,cache){
 function read(x,y,isCover){
  const tx=x>>8,ty=y>>8;
  if(regionDFW(tx,ty)){
   const index=(y-822*256)*2560+(x-467*256);
   return isCover?cover[index]:dem[index];
  }
  const tile=cache.get(regionKey(tx,ty));
  const value=(isCover?tile?.c:tile?.h)?.[(y&255)*256+(x&255)];
  if(value===undefined||(isCover?value===255:value===-32768))return NaN;
  return value;
 }
 function height(x,y){
  const u=regionX(x),v=regionY(y),i=Math.floor(u),j=Math.floor(v),s=u-i,t=v-j;
  // Most samples have all four interpolation pixels inside the DFW
  // raster. Keep the regional coordinates and arithmetic at full precision.
  const col=i-467*256,row=j-822*256;
  if(col>=0&&row>=0&&col<terrainWidth-1&&row<terrainWidth-1){
   const k=row*terrainWidth+col;
   return (dem[k]*(1-s)+dem[k+1]*s)*(1-t)+(dem[k+terrainWidth]*(1-s)+dem[k+terrainWidth+1]*s)*t;
  }
  return (read(i,j,false)*(1-s)+read(i+1,j,false)*s)*(1-t)+(read(i,j+1,false)*(1-s)+read(i+1,j+1,false)*s)*t;
 }
 function cell(x,y){return read(Math.round(regionX(x)),Math.round(regionY(y)),true)}
 function neighborhood(x,y){
  const u=Math.round(regionX(x)),v=Math.round(regionY(y));
  let b=0,t=0;
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
   const val=read(u+i,v+j,true);
   if(!Number.isFinite(val))return null;
   b+=val>>4;t+=val&15;
  }
  const built=b/135,trees=t/135;
  return {built,trees,inferred:built>=.75?'dense':built>=.45?'urban':built>=.15?'suburb':trees>=.4?'woods':'open'};
 }
 return {height,cell,neighborhood};
}
function regionTrace(models,sample,grid,radius=regionRange){
 const [x,y]=sample.xy,[lat,lon]=coords(x,y);
 const ground=grid.height(x,y),land=grid.neighborhood(x,y);
 sample.ground=ground;sample.land=land;
 sample.excluded=[];
 sample.links=models.map(({site,model},i)=>{
  if(distance([lat,lon],site)>radius){sample.excluded[i]=true;return null}
  if(!Number.isFinite(ground)||!land||!model.siteCover)return null;
  return networkTrace(model,x,y);
 });
 return regionReason(sample);
}
function regionReason(sample){
 const {ground,land}=sample;
 if(sample.links.every((_,i)=>sample.excluded[i]))sample.reason='no_nearby_site';
 else if(!Number.isFinite(ground))sample.reason='missing_elevation';
 else if(!land)sample.reason='missing_land_cover';
 else if(sample.links.some((r,i)=>!r&&!sample.excluded[i]))sample.reason='incomplete_path';
 else sample.reason='';
 return sample;
}
function regionUnpack(bytes){
 const cache=new Map(),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
 for(let p=0;p<bytes.length;){
  const tile=v.getUint32(p,true),hasCover=bytes[p+4];
  const x=tile%2048,y=Math.floor(tile/2048);p+=5;
  tripAssert(x>=460&&x<=480&&y>=832&&y<=850&&!cache.has(tile)&&hasCover<=1,'Invalid corridor tile');
  const row={h:new Int16Array(65536)};
  for(let n=0;n<65536;n++,p+=2)row.h[n]=v.getInt16(p,true);
  if(hasCover){
   row.c=bytes.slice(p,p+65536);p+=65536;
   tripAssert(row.c.length===65536,'Incomplete corridor data');
   row.sheets=new Set(regionSheets(x,y));
  }
  cache.set(tile,row);
 }
 tripAssert(cache.size===30,'Incomplete corridor pack');
 return cache;
}
function regionSites(text){
 const ids=new Set(),lines=text.split(/\r?\n/).filter(s=>s.trim());
 tripAssert(lines.length>0&&lines.length<=8,'Enter one to eight sites.');
 return lines.map((line,i)=>{
  const fields=line.split(',').map(s=>s.trim());
  const id=fields[0].toUpperCase(),[latitude,longitude,output,input,watts,tx]=fields.slice(1).map(Number);
  const valid=fields.length===7&&/^[A-Z0-9][A-Z0-9-]{0,9}$/.test(id)&&!ids.has(id)&&!sites.some(s=>s.callsign===id)
   &&bounded(latitude,24,50)&&bounded(longitude,-126,-65)&&bounded(output,105.9,466.475)&&bounded(input,105.9,466.475)
   &&bounded(watts,.1,500)&&bounded(tx,1,600);
  tripAssert(valid,'Check the ID and seven comma-separated fields on line '+(i+1)+'.');
  ids.add(id);
  return {id:'route-'+id,callsign:id,site_name:id,local:true,regional:true,latitude,longitude,output_hz:Math.round(output*1e6),input_hz:Math.round(input*1e6),watts,tx};
 });
}
