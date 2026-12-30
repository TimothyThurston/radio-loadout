const terrainView=(()=>{
 const el=id=>$('terrain'+id);
 const dialog=el('Dialog'),canvas=el('Canvas'),ctx=canvas.getContext('2d');
 const pointers=new Map();
 let scene,view,frame,timer;
 function paint(fast=false){
  if(!scene||!dialog.open)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(fast ? .72 : 1.6,window.devicePixelRatio,Math.sqrt(2400000/(w*h)));
  const width=Math.round(w*ratio),height=Math.round(h*ratio);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  const {mesh,draw,path,labels,cells,palette}=scene;
  draw(ctx,terrainCamera(mesh,view,width,height),view,cells,palette);
  ctx.save();ctx.scale(width/w,height/h);
  terrainGuides(ctx,terrainCamera(mesh,view,w,h),view,path,labels,w,h);
  ctx.restore();
  el('Pose').textContent='Orbit '+Math.round(view.yaw)+'°   ·   Tilt '+Math.round(view.tilt)+'°   ·   '+view.zoom.toFixed(1)+'× zoom';
 }
 function request(fast=false){
  cancelAnimationFrame(frame);clearTimeout(timer);
  frame=requestAnimationFrame(()=>paint(fast));
  if(fast)timer=setTimeout(()=>request(),135);
 }
 const resize=new ResizeObserver(()=>request());
 function inspect(){
  view.index=+el('Index').value;
  view.up=el('Band').value==='up';
  const s=terrainSample(scene.path,view.index,view.up);
  const dist=(s.distance/metrePerMile).toFixed(2)+' mi from site';
  el('Distance').textContent=dist;el('Index').setAttribute('aria-valuetext',dist);
  el('State').textContent=s.state;
  el('State').style.color=s.gap<=0?'#ff8492':s.clearance<0?'var(--amber)':'var(--mint)';
  const metres=v=>(v!==0&&Math.abs(v)<.05?v.toFixed(3):v.toFixed(1))+' m';
  el('Summary').textContent=s.gap<0?'Terrain rises '+metres(-s.gap)+' above the direct path here.':
   s.gap===0?'Terrain touches the direct path here.':
   s.clearance<0?'The path clears terrain, but the inner 60% of the first zone intersects it.':
   'The inner 60% of the first zone clears terrain here.';
  el('Ground').textContent=metres(s.ground);el('Gap').textContent=metres(s.gap);
  el('Radius').textContent=metres(s.radius);el('Clear').textContent=metres(s.clearance);
  request(true);
 }
 function setLayer(){
  const mode=el('Layer').value,key=el('Key');
  key.replaceChildren();scene.cells=null;
  if(!rf.grid)key.textContent='RF overlay available when the coverage grid is ready.';
  else if(mode){
   const {palette:colors,names}=coverageLegend(mode);
   scene.cells=terrainCells(scene.mesh,rf.grid,mode,rf.p);
   scene.palette=colors.map(c=>[1,3,5].map(j=>parseInt(c.slice(j,j+2),16)));
   names.forEach((name,i)=>{
    const label=document.createElement('span');
    label.style.setProperty('--key',colors[i]);label.textContent=name;key.append(label);
   });
  }else key.textContent='Elevation · '+Math.round(scene.mesh.min)+' to '+Math.round(scene.mesh.max)+' m ASL';
  el('Note').textContent='Guides show through terrain. Height scaling is visual only. Clearance uses Atlas 4/3-Earth geometry.'+
   (mode&&rf.grid?' Areas outside the RF grid show elevation only.':'');
  request();
 }
 function gridReady(){
  if(!scene||scene.path!==rf.point)return;
  el('Layer').disabled=!rf.grid;
  setLayer();
 }
 function camera(yaw=-16,tilt=29,cut=false){
  Object.assign(view,{yaw,tilt,zoom:1,panX:0,panY:0,cut});
  el('Cut').checked=cut;
  for(const id of ['Orbit','Side','Top'])el(id).setAttribute('aria-pressed',id===(tilt===90?'Top':tilt===0?'Side':'Orbit'));
  request();
 }
 function scale(){
  view.relief=+el('Scale').value;
  el('Factor').textContent=view.relief+'×';
  request(true);
 }
 function zone(){
  view.zone=+el('Zone').value;
  el('ZoneKey').hidden=!view.zone;
  el('ZoneKey').textContent=view.zone===1?'First Fresnel zone':'60% Fresnel radius';
  request();
 }
 function critical(){
  el('Index').value=scene.path.edge;
  inspect();
 }
 el('Open').onclick=()=>{
  const path=rf.point;
  if(!path||!rf.tx||!ctx)return;
  const mesh=terrainMesh(rf.tx,rf.rx,path);
  const name=profileNames[rf.station],site=rf.site.callsign;
  const labels=[site+' · '+rf.p.tx+' m',name+' · '+rf.p.rx+' m'];
  scene={path,mesh,labels,draw:terrainSurface(mesh)};
  view={opacity:.58};
  el('Meta').textContent=site+' → '+name+'  ·  '+path.mi.toFixed(1)+' mi  ·  '+(path.itm?'Longley–Rice':'Atlas');
  el('Index').max=path.points.length-1;
  el('Scale').value=mesh.relief;
  el('Band').replaceChildren(new Option('↓ '+fmtHz(rf.tx.hz)+' MHz','down'),new Option('↑ '+fmtHz(rf.tx.upHz)+' MHz','up'));
  el('Band').value=rf.mode==='up'?'up':'down';
  el('Layer').value=rf.mode;
  el('Zone').value='1';
  critical();zone();scale();camera();gridReady();
  dialog.showModal();dialog.scrollTop=0;resize.observe(canvas);request();
 };
 el('Close').onclick=()=>dialog.close();
 dialog.onclose=()=>{
  resize.disconnect();cancelAnimationFrame(frame);clearTimeout(timer);
  scene=null;pointers.clear();canvas.width=canvas.height=1;
 };
 el('Band').onchange=inspect;el('Index').oninput=inspect;
 el('Critical').onclick=critical;el('Layer').onchange=setLayer;
 el('Scale').oninput=scale;el('Zone').onchange=zone;
 el('Cut').onchange=()=>{view.cut=el('Cut').checked;rotate(0,0)};
 el('Reset').onclick=el('Orbit').onclick=()=>camera();
 el('Side').onclick=()=>camera(0,0,true);
 el('Top').onclick=()=>camera(0,90);
 function zoom(f){view.zoom=clamp(view.zoom*f,.5,8);request(true)}
 function rotate(x,y){
  for(const id of ['Orbit','Side','Top'])el(id).setAttribute('aria-pressed','false');
  view.yaw=((view.yaw+x)%360+540)%360-180;
  view.tilt=clamp(view.tilt+y,0,90);request(true);
 }
 el('In').onclick=()=>zoom(1.25);el('Out').onclick=()=>zoom(.8);
 canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(-.002*clamp(e.deltaY,-200,200)))};
 canvas.onkeydown=e=>{
  const keys={ArrowLeft:()=>rotate(-10,0),ArrowRight:()=>rotate(10,0),ArrowUp:()=>rotate(0,5),
   ArrowDown:()=>rotate(0,-5),'+':()=>zoom(1.25),'=':()=>zoom(1.25),'-':()=>zoom(.8),'0':()=>camera()};
  if(Object.hasOwn(keys,e.key)){e.preventDefault();keys[e.key]()}
 };
 canvas.onpointerdown=e=>{
  if(e.button!==0)return;
  canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);
 };
 canvas.onpointermove=e=>{
  const prev=pointers.get(e.pointerId);if(!prev)return;
  pointers.set(e.pointerId,e);
  const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY;
  if(pointers.size===2){
   const other=Array.from(pointers.values()).find(p=>p.pointerId!==e.pointerId);
   const span=p=>Math.max(5,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
   zoom(span(e)/span(prev));
  }
  if(e.shiftKey||pointers.size===2){
   view.panX=clamp(view.panX+dx/canvas.clientWidth/pointers.size,-2,2);
   view.panY=clamp(view.panY+dy/canvas.clientHeight/pointers.size,-2,2);request(true);
  }else rotate(dx*.42,-dy*.34);
 };
 canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>pointers.delete(e.pointerId);
 return {gridReady};
})();
