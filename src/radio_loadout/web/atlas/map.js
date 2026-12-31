// Keep both parts of the label when zoom or collision avoidance hides a badge.
const pinName=(site,action)=>site.callsign+' '+mhz(site)+' MHz · '+action;
const view={x:0,y:0,z:1,auto:true};
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
const place=(node,x,y)=>{node.style.left=x+'px';node.style.top=y+'px'};
const originPoint=()=>rf.on?rf.rx:position(...explorePoint());
const baseScale=()=>Math.min(surface.clientWidth/53,surface.clientHeight/43);
const converted=site=>position(site.latitude,site.longitude);
let scale=1,expanded=false;
const minZoom=()=>zScale(trip.active?3:!rf.on?5:7.8)/baseScale(),maxZoom=()=>zScale(17)/baseScale();
const ringsCache=new Map();
let lastOverlay=null;
function paint(){
 const w=surface.clientWidth,h=surface.clientHeight;
 if(!w||!h)return;
 scale=baseScale()*view.z;
 const px=(x,y)=>[w/2+(x-view.x)*scale,h/2+(y-view.y)*scale];
 land.setAttribute('viewBox',[view.x-w/scale/2,view.y-h/scale/2,w/scale,h/scale].join(' '));
 paintTiles(w,h);
 paintCoverage(px);dmrPaint(px);
 gps.draw();switching.draw();
 const [ox,oy]=originPoint();
 const labels=$('labels');labels.replaceChildren();
 const narrow=w<631;
 const boxes=[[0,0,w,w<760?99:68],[0,h-85,225,h],[w-156,h-85,w,h],[w-71,h/2-113,w,h/2+113]];
 if(expanded&&selected)boxes.push([w/2-176,h-155,w/2+176,h-64]);
 if(trip.active)boxes.push([0,h-165,w,h]);
 const pins=Array.from($('pins').children);
 for(const marker of pins){
   const [x,y]=marker.id==='dot'?[ox,oy]:converted(marker.site);
   const [a,b]=px(x,y);
   place(marker,a,b);
   const pad=marker.id==='dot'?14:narrow?17:23;
   boxes.push([a-pad,b-pad,a+pad,b+pad]);
 }
 const hits=r=>r[0]<4||r[2]>w-4||r[1]<4||r[3]>h-4||boxes.some(b=>b[0]<r[2]&&b[2]>r[0]&&b[1]<r[3]&&b[3]>r[1]);
 const mode=$('pinMode').value;
 for(const marker of pins){
   const badge=marker.firstElementChild,site=marker.site;
   badge.hidden=true;
   const x=parseFloat(marker.style.left),y=parseFloat(marker.style.top);
   if(x<0||x>w||y<0||y>h||(site&&mode==='none'))continue;
   const offset=site?(narrow?20:27):17;
   const opts=site?(mode==='both'?['both','call']:[mode]):['zip'];
   for(const style of opts){
     if(site)badge.innerHTML=style==='both'?'<b>'+site.callsign+'</b> '+mhz(site):style==='call'?site.callsign:mhz(site);
     else badge.textContent=rf.on?(rf.isZip?'ZIP · '+$('origin').value:profileNames[rf.station]):exploreArea?exploreLabel():$('origin').selectedOptions[0].textContent.split(' · ')[0]+' · '+$('origin').value;
     const bw=site?(site.directory&&site.callsign.length>7?Math.min(190,site.callsign.length*8+14):site.local?(narrow?93:106):narrow?64:78):rf.on?96:142,bh=style==='both'?(narrow?37:44):25;
     const sides=[[offset,-bh/2],[-offset-bw,-bh/2]],vertical=[[-bw/2,-offset-bh],[-bw/2,offset]];
     if(!site&&rf.on)for(const pos of vertical)pos[0]=clamp(x+pos[0],6,w-bw-6)-x;
     const options=site?[...sides,...vertical]:[...vertical,...sides];
     const loc=options.find(([a,b])=>!hits([x+a,y+b,x+a+bw,y+b+bh]));
     if(!loc)continue;
     const [dx,dy]=loc;
     boxes.push([x+dx-2,y+dy-2,x+dx+bw+2,y+dy+bh+2]);
     badge.style.cssText='left:calc(50% + '+dx+'px);top:calc(50% + '+dy+'px);width:'+bw+'px;height:'+bh+'px';
     badge.hidden=false;break;
   }
 }
 function label(x,y,title,style=''){
   let [a,b]=px(x,y);
   const pad=title.length*(style==='city'?(narrow?5:6.8):4.4)+6;
   if(style==='city'&&a>0&&a<w)a=clamp(a,pad+8,w-pad-8);
   const r=[a-pad,b-12,a+pad,b+12];
   if(hits(r))return;
   boxes.push(r);
   const el=document.createElement('div');place(el,a,b);el.textContent=title;el.className=style;labels.append(el);
 }
 let overlay='';
 if(!rf.on&&$('rings').checked){
   const radius=Number($('radius').value);
   const step=radius<=10?5:radius<=25?5:10;
   for(let miles=step;miles<=radius;miles+=step){
     if(miles*scale>Math.hypot(w,h)+Math.hypot(ox-view.x,oy-view.y)*scale)continue;
     const edge=miles===radius;
     const orig=explorePoint(),id=orig.join(',')+'-'+miles;
     if(!ringsCache.has(id))ringsCache.set(id,ring(orig,miles));
     overlay+='<path d="'+ringsCache.get(id)+'" vector-effect="non-scaling-stroke" fill="none" stroke="'+(edge?'#79d9ff':'#96dcffad')+'" stroke-width="'+(edge?2:1.25)+'" stroke-dasharray="'+(edge?'none':'5 5')+'"/>';
     label(...pointAt(orig,180,miles),miles+' mi','ringText');
   }
 }
 if(rf.on){overlay+=rfPath()}else if(selected){
   const [x,y]=converted(selected);
   const start=explorePoint(),brg=bearingAngle(start,selected);
   const arc=Array.from({length:49},(_,i)=>pointAt(start,brg,selected.mi*i/48).join(' ')).join('L');
   overlay+='<path d="M'+arc+'" stroke="#c2e9ff" stroke-dasharray="7 4" stroke-width="2" vector-effect="non-scaling-stroke"/>';
   label(...pointAt(start,brg,selected.mi/2),mi(selected)+' · '+bearing(explorePoint(),selected),'route');
 }
 if(lastOverlay!==overlay){$('distances').innerHTML=overlay;lastOverlay=overlay}
 $('peek').hidden=!(expanded&&selected);
 if(expanded&&selected)$('openSite').textContent=selected.callsign+' · '+mhz(selected)+' MHz · '+mi(selected)+'  ›';
 const [lat]=coords(view.x,view.y),groundScale=scale*Math.cos(32.76*rad)/Math.cos(lat*rad);
 const miles=[.005,.01,.02,.05,.1,.2,.5,1,2,5,10,20,50].filter(v=>v*groundScale<=(narrow?78:105)).pop()||.005;
 $('ruler').style.width=miles*groundScale+'px';$('ruler').textContent=miles<.2?Math.round(miles*5280)+' ft':miles+' mi';
 $('plus').disabled=view.z>=maxZoom();$('minus').disabled=view.z<=minZoom();
 let grid='';
 if($('gridToggle').checked){
   const [n,west]=coords(view.x-w/(2*scale),view.y-h/(2*scale));
   const [south,east]=coords(view.x+w/(2*scale),view.y+h/(2*scale));
   const step=[.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2].find(d=>d*58*scale>84)||2;
   for(let i=Math.ceil(west/step);i*step<east;i++){const x=position(lat,i*step)[0];grid+='M'+x+' -8000V8000';label(x,view.y,(i*step).toFixed(3)+'°','ringText')}
   for(let j=Math.ceil(south/step);j*step<n;j++){const y=position(j*step,west)[1];grid+='M-8000 '+y+'H8000';label(view.x,y,(j*step).toFixed(3)+'°','ringText')}
 }
 $('mesh').innerHTML=grid?'<path d="'+grid+'" vector-effect="non-scaling-stroke" fill="none" stroke="#78d5ff96" stroke-width="1"/>':'';
}
function move(x,y,z=view.z,auto=false){
 Object.assign(view,{x:!rf.on?clamp(x,-2000,2200):trip.active?clamp(x,-1800,2100):clamp(x,-110,110),y:!rf.on?clamp(y,-1600,850):trip.active?clamp(y,-1550,750):clamp(y,-110,110),z:clamp(z,minZoom(),maxZoom()),auto});paint()
}
function home(){
 if(!baseScale())return;
 if(rf.on)return fitRF();
 const points=[originPoint(),...shown.map(converted)];
 const [x,y,k]=framing(points,surface.clientWidth,surface.clientHeight,expanded);
 move(x,y,shown.length?k/baseScale():1.5,true);
}
function reveal(site){
 const [x,y]=converted(site);
 const dx=(x-view.x)*scale,dy=(y-view.y)*scale;
 const w=surface.clientWidth,h=surface.clientHeight;
 if(dx < 24-w/2||dx > w/2-76||dy < (w<=760?113:78)-h/2||dy > h/2-(expanded?144:90))move(x,y);
}
function centerZip(){move(...position(...(rf.on?origins[$('origin').value]:explorePoint())))}
function zoom(factor,dx=0,dy=0){
 const z=clamp(view.z*factor,minZoom(),maxZoom()),d=(1-view.z/z)/scale;
 move(view.x+dx*d,view.y+dy*d,z);
}
function layers(open,focus=false){
 $('layerPanel').hidden=!open;$('layerBtn').setAttribute('aria-expanded',open);
 if(focus)$(open?'pinMode':'layerBtn').focus({preventScroll:true});
}
function expandMap(open){
 const oldK=scale;
 layers(false);expanded=open;
 document.body.classList.toggle('expanded',open);
 $('expand').title=open?'Exit expanded map':'Expand map';
 $('expand').setAttribute('aria-label',$('expand').title);
 $('expand').querySelector('use').setAttribute('href',open?'#collapseIcon':'#expandIcon');
 if(view.auto)home();else {
   move(view.x,view.y,oldK/baseScale());
   if(selected)reveal(selected);
 }
 $('expand').focus({preventScroll:true});
 if(!open&&media.matches)$('map').scrollIntoView({block:'start'});
}
$('expand').onclick=()=>expandMap(!expanded);
$('openSite').onclick=()=>{expandMap(false);inspect(selected);if(media.matches)$('detail').scrollIntoView({block:'start'})};
$('closeSite').onclick=()=>{selected=null;render();surface.focus({preventScroll:true})};
$('plus').onclick=()=>zoom(1.35);$('minus').onclick=()=>zoom(1/1.35);
$('fitMap').onclick=home;$('centerZip').onclick=centerZip;
$('layerBtn').onclick=()=>layers($('layerPanel').hidden,true);
$('closePanel').onclick=()=>layers(false,true);
$('layerPanel').onchange=paint;
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#layerPanel,#layerBtn'))layers(false)});
document.addEventListener('focusin',e=>{if(!e.target.closest('#layerPanel,#layerBtn'))layers(false)});
surface.onkeydown=e=>{
 const fn={ArrowRight:()=>move(view.x+60/scale,view.y),ArrowLeft:()=>move(view.x-60/scale,view.y),ArrowDown:()=>move(view.x,view.y+60/scale),ArrowUp:()=>move(view.x,view.y-60/scale),'+':()=>zoom(1.35),'=':()=>zoom(1.35),'-':()=>zoom(1/1.35),Home:home,c:centerZip,C:centerZip};
 if(Object.hasOwn(fn,e.key)&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();fn[e.key]()}
};
function atPointer(e,factor){
 const r=surface.getBoundingClientRect();
 zoom(factor,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
}
surface.addEventListener('wheel',e=>{
 if(e.ctrlKey||e.metaKey||(media.matches&&!expanded))return;
 e.preventDefault();atPointer(e,Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-180,180)*.0025));
},{passive:false});
surface.ondblclick=e=>{if(!trip.drawing&&!e.target.closest('button'))atPointer(e,1.7)};
const pointers=new Map();
function gesture(){
 const [a,b=a]=pointers.values();
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y)};
}
surface.onpointerdown=e=>{
 if(e.button!==0||e.target.closest('button')||pointers.size>=2)return;
 surface.setPointerCapture(e.pointerId);
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
};
surface.onpointermove=e=>{
 if(!pointers.has(e.pointerId))return;
 const prev=gesture();
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 const next=gesture(),r=surface.getBoundingClientRect();
 const z=clamp(prev.span>4&&next.span>4?view.z*next.span/prev.span:view.z,minZoom(),maxZoom());
 const cx=r.left+r.width/2,cy=r.top+r.height/2;
 move(view.x+((prev.x-cx)-(next.x-cx)*view.z/z)/scale,view.y+((prev.y-cy)-(next.y-cy)*view.z/z)/scale,z);
};
surface.onpointerup=surface.onpointercancel=surface.onlostpointercapture=e=>pointers.delete(e.pointerId);
