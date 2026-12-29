// All remote requests use ordinary browser image loading, with four concurrent
// requests, no prefetch, and only the tiles intersecting the current viewport.
const $=id=>document.getElementById(id);
const land=$('land'),surface=$('surface');
let style='streets',timer,layerKey='',epoch=0,pending=0;
const active=new Map(),backdrop=new Map();
const link=(url,text)=>'<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+text+'</a>';
const national=link(usgs+'USGSTopo/MapServer','USGS The National Map');
const credits={
 streets:national+' · Topo',
 terrain:link(usgs+'USGSShadedReliefOnly/MapServer','USGS 3DEP')+' · Shaded relief',
 sat:link('https://cloudless.eox.at','EOxCloudless')+' by '+link('https://eox.at','EOX IT Services GmbH')+' (Contains modified Copernicus Sentinel data 2016 & 2017) · '+link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0'),
 aerial:link(usgs+'USGSImageryOnly/MapServer','USDA / USGS')+' · Orthoimagery'
};
function placeTile(img,t){
 img.style.transform='translate('+t.left+'px,'+t.top+'px)';
 img.style.width=img.style.height=(t.size+.45)+'px';
}
function tileImage(url){
 const img=new Image();img.alt='';img.draggable=false;img.referrerPolicy='no-referrer';
 img.decoding='async';if(url)img.src=url;return img;
}
function packFrame(w,h,z){
 const keep=new Set();
 const layers=[[9,'t'],[10,'t']];
 if(z>=12)layers.push([14,'t']);
 if(style==='aerial')layers.push([12,'a']);
 for(const [level,pack] of layers){
  // Iterate only the bundled tiles even on a very wide or zoomed-out map.
  const n=2**level,size=scale*world/n;
  const cx=(view.x/world+ref[0])*n,cy=(view.y/world+ref[1])*n;
  for(const id in embedded){
   if(!id.startsWith(pack+'-'+level+'-'))continue;
   const [,,x,y]=id.split('-'),left=(+x-cx)*size+w/2,top=(+y-cy)*size+h/2;
   if(left>w||top>h||left+size<0||top+size<0)continue;
   keep.add(id);
   if(!backdrop.has(id)){
    const img=tileImage(embedded[id]);img.className=pack;
    img.style.zIndex=pack==='a'?20:level;
    backdrop.set(id,img);$('reference').append(img);
   }
   placeTile(backdrop.get(id),{left,top,size});
  }
 }
 for(const [id,img] of backdrop)if(!keep.has(id)){img.remove();backdrop.delete(id)}
}
function tileStatus(){
 let good=0,bad=0,packCount=0;
 for(const obj of active.values()){
  if(obj.state==='ready')good++;
  if(obj.state==='failed')bad++;
  if(obj.local)packCount++;
 }
 const busy=good+bad<active.size;
 const offline=!$('network').checked,partial=bad>0;
 const key=style+'|'+(zoomAt(scale)<12)+'|'+(zoomAt(scale)>=13)+'|'+[...backdrop.keys()].some(k=>k.startsWith('a-'))+'|'+partial+'|'+busy+'|'+offline+'|'+(good>0)+'|'+(packCount>0)+'|'+(backdrop.size>0);
 if(key===layerKey)return;
 layerKey=key;
 let msg='';
 if(partial){
  const failure=offline?'Offline':(good?'Partial map':'Tiles unavailable');
  if(style==='streets')msg=failure+(backdrop.size?' · DFW overview':' · No local map tiles');
  else if(style==='aerial')msg=failure+' · Streets outside aerial tiles';
  else msg=failure+(good?' · Gaps show streets':' · Showing streets');
 }else if(busy&&style!=='streets')msg='Loading '+source[style].name.toLowerCase()+'…';
 const showSample=style==='aerial'&&partial;
 if(showSample&&backdrop.size&&[...backdrop.keys()].some(k=>k.startsWith('a-'))&&zoomAt(scale)>=13){
  msg=(offline?'Offline':'Limited detail')+' · Southlake aerial sample';
 }
 $('tileStatus').hidden=!msg;$('tileText').textContent=msg;
 $('fallback').hidden=!partial||style==='streets'||msg.includes('aerial sample');
 $('fallback').textContent=showSample?'Southlake':'Use streets';
 $('retry').hidden=!partial||offline;
 const hasOther=style!=='streets'&&(partial||busy||(style==='terrain'&&zoomAt(scale)<12));
 $('sourceText').innerHTML=(hasOther?national+(style==='aerial'||good?' · ':''):'')+(!hasOther||good||style==='aerial'?credits[style]:'');
 $('map').classList.toggle('satCredit',style==='sat'&&good>0);
}
function forget(obj){
 if(obj.state==='loading'){obj.img.onload=obj.img.onerror=null;clearTimeout(obj.timeout);obj.img.removeAttribute('src');pending--}
 obj.img.remove();
}
function drain(){
 if(!$('network').checked)return;
 const jobs=Array.from(active.values()).filter(o=>o.state==='waiting').sort((a,b)=>a.priority-b.priority);
 const batch=epoch;
 for(const obj of jobs){
  if(pending>=4)break;
  pending++;obj.state='loading';
  const settle=ok=>{
   if(batch!==epoch||active.get(obj.key)!==obj||obj.state!=='loading')return;
   pending--;clearTimeout(obj.timeout);obj.img.onload=obj.img.onerror=null;
   if(ok){
    obj.img.hidden=false;
   }else obj.img.removeAttribute('src');
   obj.state=ok?'ready':'failed';tileStatus();
   if(!ok&&![...active.values()].some(o=>o.state==='ready'||o.state==='loading')&&
       [...active.values()].filter(o=>o.state==='failed').length>=4){
    for(const o of active.values())if(o.state==='waiting')o.state='failed';
    tileStatus();
   }else drain();
  };
  obj.img.onload=()=>settle(obj.img.naturalWidth>0);
  obj.img.onerror=()=>settle(false);
  obj.timeout=setTimeout(()=>settle(false),10000);
  obj.img.src=obj.url;
 }
}
function resetTiles(){
 epoch++;clearTimeout(timer);for(const obj of active.values())forget(obj);
 active.clear();layerKey='';
}
function paintTiles(w,h){
 const level=zoomAt(scale),src=source[style],z=clamp(Math.round(level),trip.active?3:!rf.on?5:7,src.max);
 const online=$('network').checked;
 $('map').dataset.style=style;
 $('map').classList.toggle('overview',level<12);
 $('map').classList.toggle('night',$('night').checked);
 $('zoomValue').textContent='Z '+level.toFixed(1)+(level>src.max+.5?' · enlarged':'');
 packFrame(w,h,level);
 const keep=new Set();
 for(const t of extent(view.x,view.y,scale,w,h,z)){
  const key=[style,z,t.x,t.y].join('-');
  keep.add(key);
  if(!active.has(key)){
   const local=embedded[[src.pack,z,t.x,t.y].join('-')];
   const url=tileURL(style,z,t.x,t.y);
   const img=tileImage(local);img.className=style==='streets'?'t':style;
   img.hidden=!local;
   $('imagery').append(img);
   active.set(key,{key,img,url,local:!!local,state:local?'ready':online?'waiting':'failed'});
  }
  const obj=active.get(key);obj.priority=t.priority;placeTile(obj.img,t);
 }
 for(const [key,obj] of active)if(!keep.has(key)){forget(obj);active.delete(key)}
 clearTimeout(timer);timer=setTimeout(drain,170);tileStatus();
}
function changeStyle(next){
 resetTiles();style=next;
 for(const b of $('styleBar').children)b.setAttribute('aria-pressed',b.dataset.style===style);
 paint();
}
function sample(){
 layers(false);
 // A real 3-by-3 aerial sample and street tiles centered near Southlake.
 const [x,y]=position(...origins['76092']);
 const z=style==='aerial'?13.65:15.7;
 move(x,y,zScale(z)/baseScale());
}
for(const b of $('styleBar').children)b.onclick=()=>changeStyle(b.dataset.style);
$('retry').onclick=()=>{resetTiles();paint()};
$('fallback').onclick=()=>style==='aerial'?sample():changeStyle('streets');
$('sample').onclick=()=>{if(style!=='aerial')changeStyle('streets');sample()};
$('network').onchange=()=>{resetTiles();paint()};
$('streetZoom').onclick=()=>{
 const [x,y]=netState.active?rf.rx:rf.on?converted(rf.site):selected?converted(selected):originPoint();
 move(x,y,zScale(15.6)/baseScale());
};
