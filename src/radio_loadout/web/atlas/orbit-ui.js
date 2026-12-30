(()=>{
 const A=atlasOrbit,el=k=>$('sat'+k),dialog=el('Dialog');
 const set=(k,v)=>el(k).textContent=v;
 const iso=t=>new Date(t).toISOString().slice(0,19),stamp=t=>iso(t).replace('T',' '),clock=t=>iso(t).slice(11);
 const coord=(n,p,m)=>Math.abs(n).toFixed(2)+'°'+(n>=0?p:m);
 const location=(lat,lon)=>coord(lat,'N','S')+' · '+coord(lon,'E','W');
 const at=(p,t)=>A.look(A.state(p.orbit,t),p.observer);
 let plan,land=[],entries=[],timer,active=-1,time,curve,from,until,reading=0,live=false;
 function stop(){
  clearInterval(timer);timer=null;live=false;
  set('Play','▷ Play');set('Live','Track now');set('Speed',active<0?'120× replay':'10× replay');
 }
 function warn(msg){
  set('Warning',msg);
  if(msg)el('Warning').scrollIntoView({block:'nearest'});
 }
 function render(){
  try{
   const s=at(plan,time),tune=A.tuning(s.rate,plan.down,plan.up);
   const age=(time-plan.orbit.epoch)/A.day;
   set('Clock',stamp(time)+' UTC');
   set('Age','Epoch '+stamp(plan.orbit.epoch)+' UTC · '+(age>=0?'+':'')+age.toFixed(1)+' d');
   el('Age').classList.toggle('old',Math.abs(age)>3);
   set('Visibility',s.el>=plan.mask?'Above mask':s.el>=0?'Below mask':'Below horizon');
   el('Visibility').classList.toggle('old',s.el<plan.mask);
   set('Az',s.az.toFixed(1)+'°');set('El',s.el.toFixed(1)+'°');
   set('Range',s.range.toFixed(1)+' km');set('Rate',s.rate.toFixed(3)+' km/s');
   set('Position','Satellite · '+location(s.lat,s.lon)+' · '+s.alt.toFixed(0)+' km ASL');
   const delta=n=>(n>0?'+':'')+n.toLocaleString('en-US')+' Hz';
   set('RxDelta',delta(tune.rx-plan.down));set('TxDelta',delta(tune.tx-plan.up));
   set('Rx',(tune.rx/1e6).toFixed(6)+' MHz');set('Tx',(tune.tx/1e6).toFixed(6)+' MHz');
   set('Motion',(s.rate<0?'Approaching':'Receding')+' · First-order estimates from the two nominal frequencies.');
   el('Time').value=Math.round(10000*(time-from)/(until-from||1));
   el('Time').setAttribute('aria-valuetext',stamp(time)+' UTC');
   orbitDisplay.world(el('Map'),land,plan,s);
   orbitDisplay.polar(el('Sky'),plan,s,curve);
  }catch(e){stop();warn(e.message)}
 }
 function select(i,t){
  active=i;stop();
  const pass=plan.passes[i];
  from=pass?.rise??plan.start;until=pass?.set??(plan.start+A.day);
  time=t??pass?.peak.t??from;
  curve=pass?Array.from({length:101},(_,j)=>at(plan,from+j*(until-from)/100)):null;
  set('From',iso(from).slice(5).replace('T',' '));set('Until',iso(until).slice(5).replace('T',' '));
  el('Peak').disabled=!pass;
  Array.from(el('Passes').children).forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
  const selected=el('Passes').children[i];
  if(selected)el('Passes').scrollTop=selected.offsetTop-el('Passes').clientHeight/2;
  el('Day').setAttribute('aria-pressed',i<0);
  render();
 }
 function list(){
  const offset=plan.start-plan.orbit.epoch;
  const old=Math.max(Math.abs(offset),Math.abs(offset+A.day))>3*A.day;
  el('Drift').hidden=!old;
  const box=el('Passes');box.replaceChildren();
  set('Count',plan.passes.length+' in 24 h · '+plan.mask+'° minimum');
  if(!plan.passes.length)box.textContent='No passes above this mask. Try a lower minimum elevation or a different date.';
  plan.passes.forEach((p,i)=>{
   const b=document.createElement('button');
   const duration=Math.round((p.set-p.rise)/1000);
   const fmt=t=>iso(t).slice(5,10)+' '+clock(t);
   const dateChange=iso(p.set).slice(0,10)!==iso(p.rise).slice(0,10);
   const fields=[['#'+String(i+1).padStart(2,'0'),iso(p.rise).slice(5,10)],
    [p.partialStart?'Start':'Rise',clock(p.rise)],['Peak',clock(p.peak.t)],[(p.partialEnd?'End':'Set')+(dateChange?' +1 d':''),clock(p.set)],
    [Math.floor(duration/60)+'m '+duration%60+'s',p.peak.el.toFixed(1)+'°']];
   for(const [title,value] of fields){
    const span=document.createElement('span'),label=document.createElement('small');
    label.textContent=title;span.append(label,value);b.append(span);
   }
   b.title=fmt(p.rise)+' – '+fmt(p.set)+' UTC';
   b.onclick=()=>select(i);box.append(b);
  });
 }
 function show(){
  el('Setup').hidden=true;el('View').hidden=false;el('Edit').hidden=false;
  dialog.scrollTop=0;
 }
 function apply(){
  try{
   const item=entries[+el('Select').value];
   if(!item)throw Error(el('Error').textContent||'Select a valid orbit first.');
   const orbit=item.read(),num=(id,min,max)=>A.bounded(el(id).value,min,max,id);
   const start=Date.parse(el('Start').value+'Z');
   const lat=num('Lat',-90,90),lon=num('Lon',-180,180),height=num('Height',-500,9000);
   const observer=A.station(lat,lon,height),mask=num('Mask',0,89);
   const down=Math.round(num('Down',1,100000)*1e6),up=Math.round(num('Up',1,100000)*1e6);
   const raw=el('Text').value,practice=item.practice;
   const passes=A.passes(orbit,observer,start,mask);
   const next={orbit,lat,lon,height,observer,mask,start,down,up,passes,raw,index:el('Select').value,practice};
   const best=passes.reduce((k,p,i)=>k<0||p.peak.el>passes[k].peak.el?i:k,-1);
   const t=passes[best]?.peak.t??start;
   A.state(orbit,t-orbit.period/2);A.state(orbit,t+orbit.period/2);
   plan=next;show();warn('');
   set('Object',orbit.label);
   set('Site',location(lat,lon)+' · '+height+' m ASL');
   set('Boundary',mask+'° footprint');
   set('Source',practice?'Fictional satellite · Import elements to track now':'Imported elements · Verify frequencies and status');
   el('Live').disabled=practice;
   el('Live').title=practice?'Import current orbital elements to track now':'Follow the computer clock';
   list();select(best);
  }catch(e){set('Error',e.message);el('Error').scrollIntoView({block:'nearest'})}
 }
 function useLocation(){
  const [lat,lon]=rf.on&&rf.rx?coords(...rf.rx):explorePoint();
  el('Lat').value=lat.toFixed(5);el('Lon').value=lon.toFixed(5);
 }
 function epoch(){
  try{
   const item=entries[+el('Select').value];
   if(item)el('Start').value=iso(item.read().epoch);
   set('Error','');
  }catch(e){set('Error',e.message)}
 }
 function parse(){
  reading++;entries=[];el('Select').replaceChildren();
  try{
   entries=A.catalog(el('Text').value);
   for(const item of entries)el('Select').add(new Option(item.label,String(el('Select').length)));
   epoch();
  }catch(e){set('Error',e.message)}
 }
 function setup(){
  stop();el('Setup').hidden=false;el('View').hidden=el('Edit').hidden=true;
  el('Cancel').hidden=!plan;el('Text').value=plan?.raw??A.demo;
  parse();
  if(plan){
   el('Select').value=plan.index;el('Start').value=iso(plan.start);
   el('Lat').value=plan.lat;el('Lon').value=plan.lon;
  }else useLocation();
  el('Height').value=plan?.height??200;el('Mask').value=plan?.mask??10;
  el('Down').value=plan?plan.down/1e6:435.5;el('Up').value=plan?plan.up/1e6:145.9;
  dialog.scrollTop=0;
 }
 el('Open').onclick=async()=>{
  dialog.showModal();
  if(!plan){setup();apply()}else{show();render()}
  if(!land.length){
   try{
    const rings=JSON.parse(new TextDecoder().decode(await atlasPack('world-land.gz')));
    land=rings.map(r=>orbitCurve(r,-90));
    if(dialog.open&&!el('View').hidden){
     if(el('Warning').textContent.startsWith('Coastlines'))warn('');
     render();
    }
   }catch{if(dialog.open)warn('Coastlines unavailable. Reopen to retry.')}
  }
 };
 el('Close').onclick=()=>dialog.close();
 dialog.onclose=()=>{reading++;stop()};
 el('Edit').onclick=setup;
 el('Cancel').onclick=()=>{reading++;show();render()};
 el('Apply').onclick=apply;el('Epoch').onclick=epoch;
 el('Origin').onclick=useLocation;
 el('Now').onclick=()=>{el('Start').value=iso(Date.now())};
 el('Demo').onclick=()=>{el('Text').value=A.demo;parse()};
 el('Text').oninput=parse;el('Select').onchange=epoch;
 el('File').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  const token=++reading;e.target.value='';
  entries=[];el('Select').replaceChildren();el('Text').value='';set('Error','Reading elements…');
  try{
   if(file.size>524288)throw Error('Maximum file size is 512 KiB.');
   const text=await file.text();
   if(token===reading){el('Text').value=text;parse()}
  }catch(err){if(token===reading)set('Error',err.message)}
 };
 el('Time').oninput=()=>{stop();time=Math.round(from+(until-from)*el('Time').value/10000);render()};
 el('Day').onclick=()=>select(-1,time);
 el('Peak').onclick=()=>select(active);
 el('Play').onclick=()=>{
  if(timer){stop();return}
  if(time>=until)time=from;
  const begin=performance.now(),initial=time,speed=active<0?120:10;
  set('Play','Ⅱ Pause');
  timer=setInterval(()=>{
   time=Math.min(until,Math.round(initial+(performance.now()-begin)*speed));
   if(time>=until)stop();
   render();
  },200);
 };
 el('Live').onclick=()=>{
  if(live){stop();return}
  stop();
  const now=Date.now();
  if(now<plan.start||now>=plan.start+A.day){
   try{
    plan.passes=A.passes(plan.orbit,plan.observer,now,plan.mask);
    plan.start=now;list();warn('');
   }catch(e){warn(e.message);return}
  }
  select(-1,now);live=true;set('Live','Stop live');set('Speed','Live · 1×');
  timer=setInterval(()=>{
   time=Math.min(until,Date.now());
   if(time===until)stop();
   render();
  },1000);
 };
 new ResizeObserver(()=>{if(dialog.open&&plan&&!el('View').hidden)render()}).observe(el('Map'));
})();
