// A field fix is opt-in and independent of Route's continuous watcher.
const validation=(()=>{
 let ticket=0,fix=null,report=null,groups=[],generation=0;
 const paper=$('validationPaper'),results=$('validationResults'),setup=$('validationSetup'),area=$('validationArea');
 const number=n=>Number.isFinite(n)?n.toFixed(2):'—';
 const names={atlas:'Atlas',adjusted:'Atlas + fit',itm:'Longley–Rice'};
 function clearFix(message=''){
  ticket++;fix=null;$('fixStatus').textContent=message;
  $('fieldGPS').disabled=false;$('fieldReference').hidden=true;
  $('refLat').value=$('refLon').value='';
 }
 function syncMissing(){
  const enabled=$('fieldRole').value==='check';
  $('missingLabel').hidden=!enabled;
  if(!enabled)$('missingPower').checked=false;
  const missing=$('missingPower').checked;
  $('fieldPower').disabled=missing;$('fieldPower').required=!missing;
  if(missing)$('fieldPower').value='';
 }
 function reset(){
  clearFix();$('missingPower').checked=false;$('fieldOutcome').value='unknown';syncMissing();
 }
 function evidence(){
  fieldAssert(!$('fieldGPS').disabled,'Wait for the position or choose Use blue marker.');
  const input={measured:$('missingPower').checked?null:$('fieldPower').valueAsNumber,
   outcome:$('fieldOutcome').value,method:$('fieldMethod').value.trim()};
  if(fix){
   input.gps={...fix};
   if($('refLat').value||$('refLon').value)input.gps.reference={lat:$('refLat').valueAsNumber,lon:$('refLon').valueAsNumber};
  }
  return input;
 }
 $('fieldGPS').onclick=()=>{
  clearFix('Requesting one position…');
  const id=ticket;
  const valid=()=>id===ticket&&fieldDialog.open&&!document.hidden&&notebook.page==='measure';
  $('fieldGPS').disabled=true;
  const failed=e=>{
   if(valid())clearFix((e?.code===1?'Location permission denied.':'Position unavailable.')+' Use manual coordinates or retry.');
  };
  try{
   navigator.geolocation.getCurrentPosition(location=>{
    if(!valid())return;
    const point=gpsReading(location,Date.now());
    if(!point||point.accuracy>100)return clearFix('Fix expired or uncertainty exceeds 100 m. Retry or enter coordinates.');
    const {latitude,longitude,time,accuracy}=point;
    if(!bounded(latitude,31,35)||!bounded(longitude,-100,-94)||!Number.isFinite(elevation(rf.dem,...position(latitude,longitude))))return clearFix('Position outside the DFW grid. Coordinates unchanged.');
    const offsetMinutes=new Date(time).getTimezoneOffset();
    clearFix('GPS ±'+accuracy.toFixed(1)+' m · '+new Date(time).toISOString()+' · Review the position and time before logging.');
    fix={timestamp:time,offsetMinutes,accuracy};
    $('fieldLat').value=latitude;$('fieldLon').value=longitude;
    $('fieldTime').value=new Date(time-offsetMinutes*60000).toISOString().slice(0,16);
    $('fieldReference').hidden=false;previewReading();
   },failed,{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  }catch{failed()}
 };
 for(const id of ['fieldLat','fieldLon','fieldTime'])$(id).addEventListener('input',()=>clearFix('Manual position or time.'));
 $('fieldRole').addEventListener('change',syncMissing);
 $('missingPower').addEventListener('change',()=>{syncMissing();previewReading()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&$('fieldGPS').disabled)clearFix('Position request cancelled.')});
 function node(parent,tag,text){
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
 }
 function table(parent,title,headers,rows){
  const t=node(parent,'table','');node(t,'caption',title);
  const head=node(node(t,'thead',''),'tr','');
  for(const h of headers)node(head,'th',h).scope='col';
  const body=node(t,'tbody','');
  for(const cells of rows){
   const tr=node(body,'tr','');
   node(tr,'th',cells[0]).scope='row';
   for(const v of cells.slice(1))node(tr,'td',v);
  }
 }
 function summary(target,r){
  const scores=Object.entries(r.scores),gps=r.gps;
  const label=node(target,'strong',r.source+' · '+r.site.callsign+' · '+displayMHz(r.frequencyHz)+' MHz · '+(r.dir==='down'?'Downlink':'Uplink'));
  label.className='studySource';
  node(target,'p',profileNames[r.config.profile]+' · '+(r.area==='all'?'All environments':environments[r.area].name)+' · Threshold '+r.threshold+' dBm · '+r.generatedUTC);
  const stats=node(target,'div','');stats.className='studyStats';
  for(const [value,text] of [[r.checks,'Held out'],[r.paired,'Matched dBm'],[r.missing,'No reading'],[r.excluded,'Near fit']]){
   const cell=node(stats,'div','');node(cell,'b',value);node(cell,'span',text);
  }
  node(target,'p',r.fitLocations+' fit locations · '+(r.offset===null?'Need 3 for an offset.':'Proposed '+fieldDb(r.offset,2)+' dB, independent of map settings.')+
   ' Checks within 100 m of any fit in this setup are excluded.'+(r.checks?' Missing signal '+(100*r.missingFraction).toFixed(1)+'%.':''));
  if(!r.checks){
   node(target,'p','No eligible checks. Choose Validation under Measure and collect at separate locations.');return;
  }
  const metrics=key=>scores.map(([name,s])=>[names[name],s[key]?.n??0,number(s[key]?.bias),number(s[key]?.mae),number(s[key]?.rmse)]);
  const headings=['Model','N','Bias','MAE','RMSE'];
  table(target,'Matched signal errors · dB',headings,metrics('paired'));
  node(target,'p','Measured minus predicted. Positive bias means underprediction. Each matched reading counts once, including repeats.'+
   (r.paired<5?' Small sample. Collect more independent checks.':''));
  if(r.scores.adjusted?.paired){
   const diff=r.scores.adjusted.paired.rmse-r.scores.atlas.paired.rmse;
   node(target,'p','Proposed fit changes matched RMSE by '+fieldDb(diff,2)+' dB. Lower is better.');
  }
  if(r.itmUnavailable||r.warnings)node(target,'p','ITM unavailable on '+r.itmUnavailable+' checks · '+r.warnings+' with warnings. '+(r.itmLoaded?'Paths below 1 km or invalid paths are unknown.':'Module unavailable. Reopen Validate to retry.'));
  if(r.itmUnavailable)table(target,'All available readings · dB · sample sets may differ',headings,metrics('available'));
  function counts(title,key){
   table(target,title,['Model','Hit','Reject','False','Miss'],scores.filter(([,s])=>s[key]).map(([name,s])=>{
    const c=s[key];return [names[name],c.hit,c.correctMiss,c.falseCoverage,c.missedCoverage];
   }));
  }
  counts('Signal at or above threshold · '+r.paired+' matched', 'coverage');
  if(r.outcomes)counts('Two-way contact · '+r.pairedLinks+' matched of '+r.outcomes+' attempts','twoWay');
  if(r.itmUnavailable&&r.checks>r.missing+r.paired)counts('Signal · all available by model','allCoverage');
  if(r.pairedLinks<r.outcomes)counts('Two-way contact · all available by model','allTwoWay');
  node(target,'p','Hit and reject are correct calls. False means predicted coverage failed. Miss means unexpected coverage. Two-way requires both predicted margins ≥ 0 dB and a separate contact report.'+
   (r.outcomes?' The fit applies to one direction only.':' No contact outcomes logged.'));
  node(target,'h4','GPS checks');
  node(target,'p',gps.fixes+' fixes · '+gps.references+' known positions'+(gps.fixes?' · Mean reported accuracy '+number(gps.meanReportedM)+' m.':'.')+
   (gps.references?' Mean horizontal error '+number(gps.meanErrorM)+' m · RMS '+number(gps.rmsErrorM)+' m · '+gps.outside+' outside reported accuracy.':' Add reference coordinates to measure actual error.'));
  node(target,'h4','Study conditions');
  const c=r.config;
  node(target,'p','Site '+c.watts+' W at '+c.tx+' m · Station '+c.stationWatts+' W at '+c.rx+' m · '+environments[c.env.mode].name+
   ' · '+c.repeater.type+' / '+c.station.type+' · Down / up thresholds '+c.threshold+' / '+c.siteThreshold+' dBm.');
  node(target,'p',r.model+' · ITM defaults, 50% reliability and confidence. Unknown values are omitted. Results describe these observations only. No acceptance limits or digital voice quality tests are implied.');
 }
 function render(r){
  results.replaceChildren();summary(results,r);
  if(!r.checks)return;
  const details=node(results,'details','');node(details,'summary','Review held-out readings and predictions');
  for(const row of r.observations){
   if(row.use!=='validation')continue;
   const item=node(details,'article','');item.className='fBox';
   node(item,'strong','#'+row.id+' · '+row.time.replace('T',' ')+' · '+environments[row.area].name);
   node(item,'p','Measured '+number(row.measured)+' dBm · '+(row.observed===null?'Unknown':row.observed?'At or above threshold':'Below threshold')+
    ' · Contact '+(row.twoWay===null?'unknown':row.twoWay?'worked':'failed'));
   for(const key of Object.keys(r.scores)){
    node(item,'p',names[key]+' · '+(row.predicted[key]===null?'Unknown':number(row.predicted[key])+' dBm · Error '+number(row.error[key])+' dB'));
   }
   if(row.itmFlags)node(item,'p',itmWarnings(row.itmFlags));
   if(row.gps)node(item,'p','GPS ±'+number(row.gps.accuracy)+' m · Reference error '+number(row.horizontalErrorM)+' m');
   if(row.method||row.note)node(item,'p',[row.method,row.note].filter(Boolean).join(' · '));
  }
 }
 function clearPrint(){document.body.classList.remove('validationPrinting');paper.replaceChildren()}
 function leave(){
  if($('fieldGPS').disabled)clearFix();
  $('fieldWhere').hidden=false;generation++;report=null;groups=[];clearPrint();results.replaceChildren();$('validationActions').hidden=true;
 }
 fieldDialog.addEventListener('close',()=>{clearFix();leave()});
 function open(){
  $('fieldWhere').hidden=true;
  const byKey=new Map();
  for(const row of notebook.rows){
   if(!byKey.has(row.key))byKey.set(row.key,[]);
   byKey.get(row.key).push(row);
  }
  groups=[...byKey.values()];setup.replaceChildren();
  $('validationControls').hidden=!groups.length;
  if(!groups.length){
   $('validationStatus').textContent='Log a validation check under Measure. To explore a fictional site, use Try 6 samples.';return;
  }
  groups.forEach(([row],i)=>{
   const site=catalogRF().find(s=>s.id===row.config.site);
   setup.add(new Option((i+1)+' · '+(site.local?'Local':'Practice')+' · '+site.callsign+' · '+profileNames[row.config.profile]+' · '+(row.dir==='down'?'Down':'Up'),i));
   if(row.key===currentFieldKey())setup.value=String(i);
  });
  selectSetup();
 }
 function selectSetup(){
  area.replaceChildren(new Option('All environments','all'));
  for(const k of new Set(groups[setup.value].filter(r=>r.role==='check').map(r=>r.area)))area.add(new Option(environments[k].name,k));
  update();
 }
 async function update(){
  const id=++generation,rows=groups[setup.value],site=catalogRF().find(s=>s.id===rows[0].config.site);
  const status=$('validationStatus');
  report=null;results.replaceChildren();$('validationActions').hidden=true;
  status.textContent='Comparing held-out paths…';
  try{await loadITM()}catch{/* Keep Atlas-only results available. */}
  if(id!==generation||!fieldDialog.open)return;
  try{
   const model=(r,itm)=>itm&&!itmRuntime?null:validationPath(r,site,rf.dem,rf.cover,itm?itmDefaults:null);
   const data=validationStudy(rows,site,model,area.value);
   report={schema:'ATL-027/1',generatedUTC:new Date().toISOString(),model:fieldVersion+' · DFW terrain and land cover',
    itmLoaded:!!itmRuntime,itm:itmColumns(itmDefaults),units:{power:'dBm',error:'measured minus predicted in dB',time:'device local',distance:'mi',gps:'m'},
    ...data};
   render(report);status.textContent=data.paired?'':'No matched dBm readings for this comparison.';$('validationActions').hidden=false;
  }catch{report=null;status.textContent='Could not compare this setup. Check the observations and terrain.'}
 }
 setup.onchange=selectSetup;area.onchange=update;
 $('validationExport').onclick=()=>{
  if(!report)return;
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  a.download='Atlas-Validation-'+report.site.callsign+'-'+report.dir+'.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 };
 function printCopy(){
  if(!report||!fieldDialog.open)return;
  paper.replaceChildren();node(paper,'h1','Atlas · RF and GPS validation');summary(paper,report);
  document.body.classList.add('validationPrinting');
 }
 $('validationPrint').onclick=()=>{printCopy();if(report)window.print()};
 window.addEventListener('beforeprint',printCopy);window.addEventListener('afterprint',clearPrint);
 return {open,leave,reset,clearFix,evidence};
})();
