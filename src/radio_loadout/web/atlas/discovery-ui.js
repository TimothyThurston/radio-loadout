const discPractice={...directoryRead(practiceBook,'2026-12-28'),name:'Texas practice'};
const disc={on:true,device:null,book:discPractice,file:null,radius:35,budget:6,band:'all',mode:'all',result:null,job:0};
function discDownload(obj,name){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
 a.download=name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
async function discStart(g,token){
 disc.result=null;eqStart();
 $('discTitle').textContent=disc.on?'Repeater discovery':'Manual selection';
 $('discManualRow').hidden=disc.on;
 for(const button of [$('discSave'),$('sendRoute')]){button.disabled=true;button.hidden=!disc.on}
 $('discDetails').hidden=true;$('discList').replaceChildren();
 $('discSource').textContent=disc.on?(disc.book.practice?'Fictional practice':'Imported catalog')+' · '+disc.radius+' mi · '+(disc.band==='all'?'Both bands':disc.band)+' · '+(disc.mode==='all'?'FM + NFM':disc.mode):'Use Settings to scan a directory along the route.';
 $('discStatus').textContent=disc.on?'Checking route…':'';
 if(!disc.on)return null;
 const run=directoryScan(g,disc.book.approved,disc);
 let tick=performance.now(),step=run.next();
 while(!step.done){
  if(performance.now()-tick>24){
   $('discStatus').textContent='Checked '+step.value+' of '+disc.book.approved.length+' sites…';
   await new Promise(resolve=>setTimeout(resolve,0));
   if(token!==rf.job)return null;
   tick=performance.now();
  }
  step=run.next();
 }
 const scan=step.value;
 $('discStatus').textContent='Testing '+scan.pool.length+' of '+scan.total+' nearby sites…';
 return scan;
}
function discRender(plan){
 if(!disc.on||!disc.result)return;
 const {stats,pool,total,eligible,budget,exact}=disc.result,n=plan.used.length;
 plan.directorySource=disc.book.practice?'fictional-practice':'directory-unverified';plan.radius=disc.radius;plan.budget=budget;plan.method=exact?'exact':'greedy';
 eqRender(plan);
 $('sendRoute').disabled=$('discSave').disabled=!n;
 $('discStatus').textContent=!total?'No matching sites. Widen the radius, change filters or import a catalog.':
  !budget?'No memory available for route analysis.':!eligible?total+' nearby · All excluded by the radio profile.':
  total+' nearby · '+(total>pool.length?pool.length+' tested · ':'')+n+' of '+budget+' channels used'+
  (!n?' · No confirmed two-way links. Check terrain and minimum.':' · '+tripDistance(plan.covered)+' mi covered');
 $('discDetails').hidden=!pool.length;
 $('discSummary').textContent='Compare '+pool.length+' candidate'+(pool.length===1?'':'s');
 $('discMethod').textContent=disc.book.name+' · '+disc.book.approved.length+' approved · '+disc.book.skipped+' excluded by review. '+
  (eligible>pool.length?'Only the closest sites in successive route sectors were tested. Narrow filters to refine. ':'')+
  (n?(exact?'Exact search':'Greedy search')+' within tested sites. One channel per output.':'Showing up to eight sites for diagnosis only.')+
  ' Site assumptions · 20 W, 45 m, −110 dBm. Distances use the current two-way minimum.';
 const box=$('discList');box.replaceChildren();
 for(const {site:s,selected,pass,missing,conflict} of stats){
  const row=document.createElement('article'),b=document.createElement('b'),f=document.createElement('span'),info=document.createElement('span'),ref=document.createElement('small');
  if(selected)row.className='chosen';
  const use=plan.used.findIndex(c=>c.site===s);
  const why=use>=0?'CH '+(use+1):selected?'Reserve':!pass?(missing?'Unconfirmed':'No qualifying samples'):conflict?'Shared output':n>=budget?'Channel limit':'No added miles';
  b.textContent=s.callsign+' · '+mhz(s)+' '+s.mode+' · '+why;
  f.textContent=tripDistance(s.near)+' mi away at mile '+tripDistance(s.mile);
  info.textContent=tripDistance(pass)+' mi qualify'+(missing?' · '+tripDistance(missing)+' mi unknown':'');
  ref.textContent=s.site_name+' · '+s.recordId+' · '+s.source_ref+' · '+s.last_verified_on;
  row.append(b,f,info,ref);box.append(row);
 }
}
function discError(message=''){
 $('discError').textContent=message;$('discError').hidden=!message;
}
function discMeta(){
 const f=disc.pending,s=$('discBook').value==='file'&&f?f:discPractice;
 $('discBook').querySelector('[value="file"]').disabled=!f;
 $('discMeta').textContent=s.name+' · '+s.approved.length+' approved · '+s.skipped+' excluded by review'+(s.practice?' · Fictional records':' · Unverified import');
}
function discOpen(){
 disc.job++;disc.pending=disc.file;discError();
 $('discApply').disabled=false;
 $('discBook').value=disc.book===discPractice?'demo':'file';
 for(const key of ['Radius','Budget','Band','Mode'])$('disc'+key).value=disc[key.toLowerCase()];
 discMeta();$('discoverDialog').showModal();
}
$('discEdit').onclick=discOpen;
$('discClose').onclick=()=>$('discoverDialog').close();
$('discBook').onchange=()=>{discError();discMeta()};
$('discTemplate').onclick=()=>discDownload(practiceBook,'Atlas-Fictional-Catalog-v1');
$('discLoad').onclick=()=>$('discFile').click();
$('discFile').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 const token=++disc.job;
 $('discApply').disabled=true;discError();
 try{
  tripAssert(file.size<=5*1024*1024,'Use a JSON file up to 5 MB.');
  const text=await file.text();if(token!==disc.job||!$('discoverDialog').open)return;
  disc.pending={...directoryRead(JSON.parse(text)),name:file.name};
  $('discBook').querySelector('[value="file"]').disabled=false;
  $('discBook').value='file';discMeta();
 }catch(err){
  if(token===disc.job)discError(err instanceof SyntaxError?'Invalid JSON. Select a v1 repeater catalog.':err.message);
 }finally{if(token===disc.job)$('discApply').disabled=false}
};
$('discApply').onclick=()=>{
 const radius=+$('discRadius').value,budget=+$('discBudget').value;
 if(!Number.isInteger(radius)||!bounded(radius,1,100)||!Number.isInteger(budget)||!bounded(budget,1,8))
  return discError('Use whole numbers from 1 to 100 miles and 1 to 8 channels.');
 Object.assign(disc,{on:true,radius,budget,band:$('discBand').value,mode:$('discMode').value,
  book:$('discBook').value==='file'?disc.pending:discPractice,file:disc.pending});
 $('discoverDialog').close();updateTrip();
};
$('discManual').onclick=()=>{disc.on=false;$('discoverDialog').close();updateTrip()};
$('discSave').onclick=()=>{
 if(!disc.on||!trip.plan?.used.length||trip.drawing)return;
 try{
  const draft=directoryDraft(trip.plan);
  atlasValidator.validate(draft);
  discDownload(draft,'Atlas-'+(disc.book.practice?'Practice-':'')+'RX-Loadout');
 }catch{tripError('Builder could not validate this draft. No file was downloaded.')}
};
