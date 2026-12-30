(()=>{
 const H=atlasHF,el=id=>$('hf'+id),dialog=el('Dialog'),canvas=el('Map');
 const set=(id,text)=>el(id).textContent=text;
 const places={'London':[51.5074,-.1278],'Tokyo':[35.6762,139.65],'Sydney':[-33.8688,151.2093],
  'Cape Town':[-33.9249,18.4241],'Buenos Aires':[-34.6037,-58.3816],'Honolulu':[21.3069,-157.8583],
  'Boston':[42.3601,-71.0589],'Los Angeles':[34.0522,-118.2437],'Southlake':[32.9546,-97.14852]};
 const pad=n=>String(n).padStart(2,'0'),mhz=x=>x===null?'Unavailable':x.toFixed(1)+' MHz';
 let pack,land,plan,hour,index=85,loading=false,initialized=false,frame;
 const writeLL=(id,ll)=>{el(id+'Lat').value=ll[0];el(id+'Lon').value=ll[1]};
 const origin=()=>writeLL('A',(rf.on&&rf.rx?coords(...rf.rx):explorePoint()).map(v=>+v.toFixed(5)));
 function now(){
  const date=new Date();hour=date.getUTCHours();el('Date').value=date.toISOString().slice(0,10);
 }
 function draw(){
  if(!dialog.open||!plan||!canvas.clientWidth)return;
  const {route,hours}=plan,{s,hops,weakest}=hours[hour];
  const {ctx,w,h,x,y,line}=orbitDisplay.base(canvas,land);
  // Precompute hour angles and latitude terms for the daylight mask.
  const shade=document.createElement('canvas');shade.width=720;shade.height=360;
  const pen=shade.getContext('2d'),img=pen.createImageData(720,360);
  const turns=Array.from({length:720},(_,i)=>Math.cos((i/2-179.75-s.lon)*rad));
  for(let j=0;j<360;j++){
   const lat=(89.75-j/2)*rad,base=Math.sin(lat)*s.sin,scale=Math.cos(lat)*s.cos;
   for(let i=0;i<720;i++){
    const a=Math.asin(clamp(base+scale*turns[i],-1,1))/rad,k=4*(j*720+i);
    if(a>=-6){
     const light=clamp((a+6)/6,0,1);
     img.data[k]=255;img.data[k+1]=156+40*light;img.data[k+2]=80+26*light;
     img.data[k+3]=a>=0?32+72*Math.max(0,1-a/3):104*light;
    }else{
     img.data[k]=1;img.data[k+1]=6;img.data[k+2]=24;img.data[k+3]=Math.min(158,(-6-a)*14);
    }
   }
  }
  pen.putImageData(img,0,0);ctx.drawImage(shade,0,0,w,h);
  const circle=(px,py,r,color)=>{
   ctx.beginPath();ctx.fillStyle=color;ctx.arc(px,py,r,0,Math.PI*2);ctx.fill();
  };
  const sx=x(s.lon),sy=y(s.decl);
  for(const r of [17,11,6])circle(sx,sy,r,r===6?'#ffe398':'#ffce7235');
  const path=orbitCurve(Array.from({length:201},(_,i)=>route.point(i/200).reverse()));
  line(path,'#071628',5);line(path,'#66efc1',2.5);
  for(const p of hops){
   const [lat,lon]=p.ll,px=x(lon),py=y(lat),low=p===weakest;
   if(low)circle(px,py,11,'#ffb24c55');
   circle(px,py,6,'#071628');circle(px,py,4,low?'#ffbf62':'#f7fffc');
  }
  function label(ll,text,color,offset){
   const px=x(ll[1]),py=y(ll[0]);
   const cx=clamp(px,19,w-19),cy=clamp(py+offset,13,h-13);
   ctx.strokeStyle=color;ctx.lineWidth=1;
   ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(cx,cy);ctx.stroke();
   ctx.fillStyle='#0b202c';ctx.beginPath();ctx.roundRect(cx-16,cy-10,32,20,5);ctx.fill();ctx.stroke();
   ctx.fillStyle=color;ctx.fillText(text,cx,cy+4);
   circle(px,py,6,'#061824');circle(px,py,4,color);
  }
  label(route.a,'A','#69f2b9',24);label(route.b,'B','#98cbff',-24);
 }
 function buildGrid(){
  const grid=el('Grid'),bands=H.bands.slice().reverse();
  const labels=document.createElement('div');
  for(const name of ['UTC',...bands.map(([b])=>b+' m')]){
   const cell=document.createElement('span');cell.textContent=name;labels.append(cell);
  }
  grid.replaceChildren(labels);
  for(const row of plan.hours){
   const btn=document.createElement('button'),h=row.hour;
   const head=document.createElement('span');head.textContent=pad(h);btn.append(head);
   btn.setAttribute('aria-label',pad(h)+':00 UTC · MUF '+mhz(row.muf)+' · '+(row.best?row.best[0]+' metres suggested':'No suggestion'));
   for(const [b,f] of bands){
    const cell=document.createElement('span');
    cell.className=H.status(row,f);
    cell.title=pad(h)+':00 UTC · '+b+' m ('+f+' MHz) · MUF '+mhz(row.muf);
    if(cell.className==='pick')cell.textContent='✓';
    if(cell.className==='unknown')cell.textContent='?';
    btn.append(cell);
   }
   btn.onclick=()=>{hour=h;select()};
   grid.append(btn);
  }
 }
 function select(){
  if(!plan)return;
  const {route,hours}=plan,r=hours[hour];
  const clock=pad(hour)+':00 UTC';
  set('Hour',clock);set('Stamp',el('Date').value+' · '+clock);
  set('Best',r.best?r.best[0]+' m':'None');set('MUF',mhz(r.muf));set('Target',mhz(r.target));
  set('Hops',r.length?r.hops.length+' × '+Math.round(r.length)+' km':'Unknown');
  const light=ll=>{
   const a=H.altitude(ll,r.s);
   return (a>=0?'Day':a>=-6?'Twilight':'Night')+' · Sun '+a.toFixed(1)+'°';
  };
  set('Light','A  '+light(route.a)+'     /     B  '+light(route.b));
  for(const [i,btn] of el('Grid').querySelectorAll('button').entries())btn.setAttribute('aria-pressed',i===hour);
  let note=r.best?'Try '+r.best[0]+' m first. Its '+r.best[1]+' MHz sample is below the planning target.':
   r.muf===null?'No usable F2 estimate for this hour.':'No listed band meets the 85% target at this hour.';
  if(r.weakest)note+=' Hop '+(r.hops.indexOf(r.weakest)+1)+' limits the path.';
  if(r.hops.some(h=>h.alt>0))note+=' Daylight absorption may weaken lower bands.';
  set('Advice',note);
  const table=document.createElement('table');
  function add(values,tag){
   const tr=table.insertRow();
   for(const value of values){
    const c=document.createElement(tag);c.textContent=value;tr.append(c);
   }
  }
  add(['Hop','foE','foF2','M(3000)','Takeoff','MUF'],'th');
  r.hops.forEach((p,i)=>add([String(i+1),p.e.toFixed(2),p.fo.toFixed(2),p.m.toFixed(2),p.takeoff.toFixed(1)+'°',p.muf.toFixed(2)],'td'));
  el('Table').replaceChildren(table,'Frequencies in MHz. M(3000) is a ratio.');
  draw();
 }
 function update(){
  cancelAnimationFrame(frame);
  try{
   const read=id=>el(id).valueAsNumber,solar=el('Solar').value;
   const level=read('Input');
   if(!el('Input').validity.valid||!Number.isFinite(level))throw Error('Solar activity must be between '+el('Input').min+' and '+el('Input').max+'.');
   index=solar==='r'?level:clamp(H.r12(level),0,160);
   el('Level').value=level;
   set('Scenario','Smoothed scenario · R12 '+index.toFixed(1)+' · '+H.flux(index).toFixed(1)+' sfu');
   plan=H.forecast(pack,[read('ALat'),read('ALon')],[read('BLat'),read('BLon')],read('Date'),index);
   const r=plan.route;
   set('Summary',Math.round(r.km).toLocaleString('en-US')+' km · '+r.bearing.toFixed(1)+'° initial bearing · Monthly median');
   set('Error','');el('Save').disabled=false;el('Results').hidden=false;
   buildGrid();select();
  }catch(e){
   plan=null;el('Results').hidden=true;el('Save').disabled=true;
   set('Summary','Short-path skywave · Monthly median');set('Error',e.message);
   set('Stamp','');set('Light','');set('Scenario','');
   orbitDisplay.base(canvas,land);
  }
 }
 function units(){
  const sunspots=el('Solar').value==='r';
  for(const id of ['Input','Level']){
   const input=el(id);
   input.min=sunspots?0:63.75;input.max=sunspots?160:203.014;
   input.step=id==='Input'?'any':.25;
   input.value=+(sunspots?index:H.flux(index)).toFixed(6);
  }
 }
 async function open(){
  if(!dialog.open)dialog.showModal();
  if(loading)return;
  el('Retry').hidden=true;set('Notice','Reading ionospheric data…');
  try{
   loading=true;
   if(!pack){
    const [raw,geo]=await Promise.all([atlasPack('hf-ccir.gz'),atlasPack('world-land.gz')]);
    land=JSON.parse(new TextDecoder().decode(geo)).map(r=>orbitCurve(r,-90));
    pack=H.unpack(raw);
   }
   if(!dialog.open)return;
   if(!initialized){now();origin();writeLL('B',places.London);units();initialized=true}
   el('Notice').hidden=true;el('Workspace').hidden=false;dialog.scrollTop=0;update();
  }catch{
   set('Notice','HF data unavailable. Check the local Atlas installation and retry.');el('Retry').hidden=false;
  }finally{loading=false}
 }
 for(const name of [...Object.keys(places),'Custom'])el('Place').add(new Option(name,name));
 el('Open').onclick=el('Retry').onclick=open;
 el('Close').onclick=()=>dialog.close();
 el('Origin').onclick=()=>{origin();update()};
 el('Now').onclick=()=>{now();update()};
 el('Solar').onchange=()=>{units();update()};
 el('Place').onchange=()=>{
  const ll=places[el('Place').value];if(ll){writeLL('B',ll);update()}
 };
 for(const id of ['ALat','ALon','BLat','BLon','Input','Date','Level'])el(id).oninput=()=>{
  if(id.startsWith('B'))el('Place').value='Custom';
  if(id==='Level')el('Input').value=el('Level').value;
  el('Save').disabled=true;cancelAnimationFrame(frame);frame=requestAnimationFrame(update);
 };
 canvas.onclick=e=>{
  const box=canvas.getBoundingClientRect();
  writeLL('B',[+(90-180*(e.clientY-box.top)/box.height).toFixed(4),+(360*(e.clientX-box.left)/box.width-180).toFixed(4)]);
  el('Place').value='Custom';update();
 };
 el('Prev').onclick=()=>{hour=(hour+23)%24;select()};
 el('Next').onclick=()=>{hour=(hour+1)%24;select()};
 el('Save').onclick=()=>{
  if(!plan)return;
  const {route,hours}=plan;
  const header=['utc','a_lat','a_lon','b_lat','b_lon','distance_km','r12','f107_sfu','hops','limiting_hop','median_f2_muf_mhz','target_mhz','suggested_band_m'];
  const rows=hours.map(r=>[new Date(r.t).toISOString(),...route.a,...route.b,route.km.toFixed(2),index.toFixed(2),H.flux(index).toFixed(2),
   r.hops.length,r.weakest?r.hops.indexOf(r.weakest)+1:'',r.muf?.toFixed(3),r.target?.toFixed(3),r.best?.[0]]);
  const a=document.createElement('a');
  a.download='Atlas-HF-'+el('Date').value+'.csv';
  a.href=URL.createObjectURL(new Blob([[header,...rows].map(r=>r.join(',')).join('\r\n')],{type:'text/csv'}));
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 };
 new ResizeObserver(draw).observe(canvas);
})();
