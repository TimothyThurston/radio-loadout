// Equirectangular ground tracks. Unwrap a continuous curve before clipping
// copies to the map, so crossing 180° never draws a chord across the world.
function orbitCurve(points,pole){
 const path=[];
 for(let [lon,lat] of points){
  const prev=path.at(-1)?.[0]??0;
  lon-=360*Math.round((lon-prev)/360);
  path.push([lon,lat]);
 }
 const left=path[0][0],right=path.at(-1)[0];
 if(pole&&Math.abs(right-left)>180)path.push([right,pole],[left,pole]);
 return path;
}
const orbitDisplay=(()=>{
 const mint='#67f3be',gold='#ffce77',sky='#84c8ff',navy='#071520';
 function setup(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,devicePixelRatio);
  const ctx=canvas.getContext('2d');
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  ctx.scale(d,d);ctx.lineJoin='round';ctx.lineCap='round';
  ctx.font='11px system-ui';ctx.textAlign='center';
  return {ctx,w,h};
 }
 function dot(ctx,x,y,r,c){
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=c;ctx.fill();
 }
 function base(canvas,land){
  const {ctx,w,h}=setup(canvas);
  const x=lon=>w*(lon+180)/360,y=lat=>h*(90-lat)/180;
  const ocean=ctx.createLinearGradient(0,0,0,h);
  ocean.addColorStop(0,'#102b40');ocean.addColorStop(.52,'#091827');ocean.addColorStop(1,'#10283d');
  ctx.fillStyle=ocean;ctx.fillRect(0,0,w,h);
  function line(path,stroke,width,fill){
   ctx.beginPath();
   const centre=-Math.round(path[0][0]/360);
   for(let n=centre-1;n<=centre+1;n++){
    ctx.moveTo(x(path[0][0]+360*n),y(path[0][1]));
    for(const [u,v] of path)ctx.lineTo(x(u+360*n),y(v));
   }
   if(fill){ctx.fillStyle=fill;ctx.fill()}
   ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
  }
  for(const ring of land)line(ring,'#547181',.65,'#29485b');
  for(let i=-150;i<=150;i+=30)line([[i,-90],[i,90]],'#93c8e425',.8);
  for(let i=-60;i<=60;i+=30)line([[-180,i],[180,i]],i?'#93c8e425':'#93c8e453',.8);
  if(w>=480){
   ctx.fillStyle='#90aebf';
   for(const i of [-60,-30,0,30,60])ctx.fillText(i?Math.abs(i)+'°'+(i>0?'N':'S'):'0°',20,y(i)-4);
  }
  return {ctx,w,h,x,y,line};
 }
 function world(canvas,land,plan,s){
  const {ctx,w,h,x,y,line}=base(canvas,land);
  const ring=atlasOrbit.footprint(s,plan.mask);
  line(orbitCurve(ring,s.lat>=0?90:-90),mint,1.4,'#34e7af38');
  for(const sign of [-1,1]){
   const track=[[s.lon,s.lat]];
   for(let i=1;i<=96;i++){
    const p=atlasOrbit.state(plan.orbit,s.t+sign*i*plan.orbit.period/192);
    track.push([p.lon,p.lat]);
   }
   ctx.setLineDash(sign<0?[5,5]:[]);
   line(orbitCurve(track),sign<0?sky:mint,w<500?1.6:2.2);
  }
  ctx.setLineDash([]);
  const ox=x(plan.lon),oy=y(plan.lat),sx=x(s.lon),sy=y(s.lat);

  dot(ctx,sx,sy,12,'#67f3be45');dot(ctx,sx,sy,7,navy);dot(ctx,sx,sy,4.5,mint);
  const offset=sy>30?-1:1;
  ctx.save();ctx.translate(sx,sy+offset*20);
  ctx.strokeStyle=mint;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,-offset*7);ctx.lineTo(0,-offset*14);ctx.stroke();
  ctx.rotate(-.55);ctx.fillStyle=navy;ctx.fillRect(-12,-4,24,8);
  ctx.fillStyle=mint;ctx.fillRect(-11,-3,7,6);ctx.fillRect(4,-3,7,6);ctx.fillRect(-2.5,-4,5,8);
  ctx.restore();
  // Keep the observer visible even at an overhead pass.
  const close=Math.hypot(ox-sx,oy-sy)<13;
  if(close){
   ctx.beginPath();ctx.arc(ox,oy,9,0,Math.PI*2);ctx.strokeStyle=gold;ctx.lineWidth=2;ctx.stroke();
  }else{dot(ctx,ox,oy,6,navy);dot(ctx,ox,oy,4,gold)}
  const dir=ox>w-95?-1:1,dy=oy>h-42?-1:1;
  ctx.strokeStyle=gold;ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(ox+dir*7,oy+dy*7);ctx.lineTo(ox+dir*23,oy+dy*23);ctx.stroke();
  const labelX=ox+dir*48,labelY=oy+dy*23;
  ctx.fillStyle=navy;ctx.beginPath();ctx.roundRect(labelX-26,labelY-10,52,20,5);ctx.fill();ctx.stroke();
  ctx.fillStyle=gold;ctx.fillText('Station',labelX,labelY+4);
 }
 function polar(canvas,plan,s,curve){
  const {ctx,w,h}=setup(canvas),r=Math.min(h,w)/2-17;
  ctx.translate(w/2,h/2);
  function ring(radius,fill,stroke){
   dot(ctx,0,0,radius,fill);ctx.strokeStyle=stroke;ctx.stroke();
  }
  ring(r,'#0b1823','#577281');
  ring(r*(1-plan.mask/90),'#183a3e','#41877c');
  for(const scale of [1/3,2/3])ring(r*scale,'transparent','#567580');
  ctx.beginPath();ctx.moveTo(-r,0);ctx.lineTo(r,0);ctx.moveTo(0,-r);ctx.lineTo(0,r);ctx.stroke();
  ctx.fillStyle='#b7ccd7';ctx.fillText('N',0,-r-4);ctx.fillText('S',0,r+13);
  ctx.fillText('E',-r-10,4);ctx.fillText('W',r+10,4);
  const xy=p=>{
   const a=p.az*Math.PI/180,d=r*(1-p.el/90);
   return [-Math.sin(a)*d,-Math.cos(a)*d];
  };
  if(curve?.length){
   ctx.beginPath();
   for(const p of curve)ctx.lineTo(...xy(p));
   ctx.lineWidth=2;ctx.strokeStyle=mint;ctx.stroke();
   dot(ctx,...xy(curve[0]),3,sky);dot(ctx,...xy(curve.at(-1)),3,gold);
  }
  if(s.el>=0){dot(ctx,...xy(s),6,navy);dot(ctx,...xy(s),4,mint)}
 }
 return {base,world,polar};
})();
