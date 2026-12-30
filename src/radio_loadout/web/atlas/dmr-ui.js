const dmrDemo=dmrExample(practiceBook.records);
const dmrPractice={...directoryRead(dmrDemo,'2026-12-28'),name:'Texas DMR practice'};
const dmrActive=()=>disc.on&&disc.mode==='DMR';
for(let i=0;i<16;i++)$('dmrCC').add(new Option('CC '+i,i));
function dmrOptions(book){
 const groups=new Map();
 for(const {dmr:d} of book?.approved??[]){
  if(d)groups.set(d.network+' · TG '+d.talkgroup,d);
 }
 const group=$('dmrGroup'),mode=$('discMode');
 group.replaceChildren();
 for(const [name,d] of groups){
  const opt=new Option(name,name);
  opt.access=d;group.add(opt);
  if(d.network===disc.dmr?.network&&d.talkgroup===disc.dmr.talkgroup)group.value=name;
 }
 const onlyDigital=groups.size&&!book.approved.some(s=>!s.dmr);
 if(onlyDigital)mode.value='DMR';
 else if(!groups.size&&mode.value==='DMR')mode.value='all';
 for(const opt of mode.options)opt.disabled=opt.value==='DMR'?!groups.size&&book!==discPractice:!!onlyDigital;
 const p=disc.dmr||dmrDefaults;
 for(const key of ['CC','Slot','RX','Site','Fade'])$('dmr'+key).value=p[key.toLowerCase()];
 $('dmrFilters').hidden=!trip.active||mode.value!=='DMR';
}
function dmrRead(){
 const access=$('dmrGroup').selectedOptions[0]?.access;
 return dmrSettings({...access,cc:+$('dmrCC').value,slot:+$('dmrSlot').value,
  rx:$('dmrRX').valueAsNumber,site:$('dmrSite').valueAsNumber,fade:$('dmrFade').valueAsNumber});
}
$('discMode').onchange=()=>{
 if($('discMode').value==='DMR'&&selectedDirectory()===discPractice){
  $('discBook').value='digital';discMeta();
 }
 $('dmrFilters').hidden=$('discMode').value!=='DMR';
};
$('dmrOpen').onclick=()=>{
 discOpen();
 if(selectedDirectory()===discPractice){$('discBook').value='digital';discMeta()}
 if($('dmrGroup').options.length){$('discMode').value='DMR';$('dmrFilters').hidden=false}
 else $('discMeta').textContent+=' · No DMR entries. Select DMR practice or import an Atlas v2 catalog.';
};
function dmrReset(){
 dmrFoot=null;
 $('dmrReport').hidden=$('dmrHeat').hidden=true;
 $('dmrStatus').textContent='';
}
function dmrReport(plan){
 dmrReset();
 if(!dmrActive())return;
 const d=plan.dmr=disc.dmr;
 $('dmrReport').hidden=false;
 $('dmrCutoffs').textContent='Clear at +'+d.fade+' dB · Route minimum +'+plan.minimum+' dB per link';
 const totals=new Map();
 for(const row of plan.points){
  const {grade}=dmrPoint(row,d.fade);
  totals.set(grade,(totals.get(grade)||0)+row.end-row.start);
 }
 $('dmrStats').textContent=dmrGrades.filter(g=>totals.has(g)).map(g=>tripDistance(totals.get(g))+' mi '+g.name.toLowerCase()).join(' · ');
 const select=$('dmrLayer');
 select.replaceChildren(new Option('Route only',''));
 tripSites().forEach((s,i)=>select.add(new Option(s.callsign+' · '+dmrLabel(s),i)));
 select.disabled=!tripSites().length;
 $('dmrKey').replaceChildren();
 for(const g of dmrGrades){
  const tag=document.createElement('span');
  tag.textContent=g.name;tag.style.setProperty('--grade',g.color);$('dmrKey').append(tag);
 }
}
function dmrReading(row){
 const {index,link,grade}=dmrPoint(row,trip.plan.dmr.fade);
 const s=tripSites()[index];
 const title=link?grade.name+' · '+s.callsign+' · '+dmrLabel(s):'Voice quality unknown';
 $('dmrReading').textContent='Mi '+tripDistance(row.mile)+' · '+title+(link?
  ' · ↓ '+link.down.toFixed(1)+' / ↑ '+link.up.toFixed(1)+' dBm':'');
 return title;
}
// Overlay uses the same station, terrain and antenna model as the current route.
// Unavailable cells remain unknown. Selecting a site never downloads tiles.
let dmrFoot=null;
function dmrPaint(px){
 if(!dmrFoot||$('dmrHeat').hidden)return;
 const {x,y,span}=dmrFoot,[left,top]=px(x-span,y-span),canvas=$('dmrHeat');
 canvas.style.width=canvas.style.height=span*2*scale+'px';
 canvas.style.transform='translate('+left+'px,'+top+'px)';
}
$('dmrLayer').onchange=async()=>{
 const value=$('dmrLayer').value,status=$('dmrStatus'),canvas=$('dmrHeat');
 canvas.hidden=true;dmrFoot=null;status.textContent='';
 if(!trip.active||!trip.plan?.dmr)return;
 if(!value)return fitTrip();
 const {site,model}=netState.models[+value];
 const size=canvas.width,foot=dmrFoot=netFootprint([site.latitude,site.longitude],10,size);
 const layer=networkLayer(foot,model),ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,size,size);
 status.textContent='Modeling '+site.callsign+'…';
 try{
  let last=performance.now(),known=0;
  for(let j=0;j<size;j++){
   layer.row(j);
   if(performance.now()-last>22){
    await new Promise(resolve=>setTimeout(resolve,0));
    if(dmrFoot!==foot)return;
    last=performance.now();
   }
  }
  for(let k=0;k<foot.mask.length;k++){
   if(!foot.mask[k])continue;
   const score=layer.scores[k];
   if(Number.isFinite(score))known++;
   ctx.fillStyle=dmrGrade(score,disc.dmr.fade).color;
   ctx.fillRect(k%size,Math.floor(k/size),1,1);
  }
  status.textContent=site.callsign+' · '+known+' of '+foot.inside+' cells modeled. Gray means unknown.';
  canvas.hidden=false;
  const k=Math.min(surface.clientWidth*.72,Math.max(95,surface.clientHeight-320))/(2*foot.span);
  move(foot.x,foot.y+36/k,k/baseScale());
  if(media.matches)$('map').scrollIntoView({block:'start'});
 }catch{if(foot===dmrFoot)status.textContent='Unable to model this site. Check terrain availability.'}
};
