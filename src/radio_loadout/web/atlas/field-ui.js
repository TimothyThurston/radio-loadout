// Notebook changes stay in memory until the user saves a project or exports a backup.
const notebook={local:[],rows:[],enabled:new Map(),page:'measure',dirty:false};
const catalogRF=()=>[...sites,...notebook.local];
const fieldDialog=$('fieldDialog');
const fieldDir=()=>$('fieldDir').value;
const fieldSetup=()=>fieldSnapshot(rf.site,rf.station,rf.p);
const currentFieldKey=()=>fieldKey(fieldSetup(),fieldDir());
const fieldDb=(n,places=1)=>(n>0?'+':'')+n.toFixed(places);
const fieldStamp=()=>{
 const now=new Date();
 return new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
function withCorrection(p,profile=rf.station,site=rf.site){
 if(p.itm)return {...p,downAdjust:0,upAdjust:0};
 const config=fieldSnapshot(site,profile,p);
 const get=dir=>notebook.enabled.get(fieldKey(config,dir))??0;
 return {...p,downAdjust:get('down'),upAdjust:get('up')};
}
function fieldBadge(){
 if(rf.p.itm){
  rf.fieldDots=[];$('fieldMapKey').hidden=$('fieldActive').hidden=true;
  $('fieldLabel').textContent='Switch to Atlas to use field corrections';
  return;
 }
 const c=fieldSetup(),keys=['down','up'].map(d=>fieldKey(c,d));
 rf.fieldDots=notebook.rows.filter(r=>keys.includes(r.key));
 const n=rf.fieldDots.length;
 $('fieldMapKey').hidden=!n;
 const adjustments=keys.map((k,i)=>notebook.enabled.has(k)?(i?'↑ ':'↓ ')+fieldDb(notebook.enabled.get(k))+' dB':'').filter(Boolean);
 $('fieldLabel').textContent=(rf.site.local?'Local':'Practice')+' · '+(adjustments.length?adjustments.join('  '):n+' here · '+notebook.rows.length+' total');
 $('fieldActive').hidden=!adjustments.length;
 $('fieldActive').textContent=(rf.site.local?'Calibrated':'Practice correction')+' · '+adjustments.join('  ');
}
function fieldRefresh(){
 rf.p=paramsFor(rf.station);
 if(rf.tx)rf.tx.p=rf.p;
 fieldBadge();if(rf.tx)readPath();recolor();paint();
}
function fieldNotice(message='',warn=false,undo=null){
 const box=$('fieldNotice');box.hidden=!message;box.classList.toggle('warn',warn);box.textContent=message;
 if(undo){
  const b=document.createElement('button');b.textContent='Undo';b.onclick=undo;box.append(b);
 }
 if(message)fieldDialog.scrollTop=0;
}
function fieldTab(page){
 validation.leave();
 notebook.page=page;fieldNotice();
 for(const b of $('fieldNav').children){
  b.setAttribute('aria-pressed',b.dataset.page===page);
  $(b.dataset.page+'Page').hidden=b.dataset.page!==page;
 }
 fieldDialog.scrollTop=0;
 if(page==='history')renderLog();
 if(page==='validate')validation.open();
 if(page==='measure'){previewReading();renderAnalysis()}
}
function fieldMarker(){
 validation.clearFix();
 const [a,b]=coords(...rf.rx);
 $('fieldLat').value=a.toFixed(7);$('fieldLon').value=b.toFixed(7);previewReading();
}
function fieldHeader(){
 $('fieldWhere').textContent=nameOf(rf.site)+' · '+profileNames[rf.station]+' · '+$('envLabel').textContent;
 $('fieldPractice').hidden=!!rf.site.local;
 $('fieldCount').textContent=notebook.rows.length;
 $('fieldSave').textContent=rf.site.local?'Log reading':'Log practice reading';
 $('fieldCSV').disabled=!notebook.rows.length;
 $('fieldBackup').disabled=!notebook.rows.length&&!notebook.local.length;
}
function openField(){
 validation.reset();$('fieldMethod').value='';$('fieldCapture').hidden=!rf.site.local;
 fieldHeader();
 $('fieldDir').value=rf.mode==='up'||(rf.mode==='two'&&rf.p.upAdjust&&!rf.p.downAdjust)?'up':'down';
 $('fieldTime').value=fieldStamp();$('fieldPower').value='';$('fieldNote').value='';
 fieldMarker();fieldTab('measure');fieldDialog.showModal();fieldDialog.scrollTop=0;
}
function previewReading(){
 const dir=fieldDir(),f=dir==='down'?rf.site.output_hz:rf.site.input_hz;
 $('fieldHint').textContent=(dir==='down'?'Read dBm at the station on ':'Use dBm reported by the site receiver on ')+displayMHz(f)+' MHz. Signal bars cannot be used.';
 $('fieldDelta').textContent=$('fieldRaw').textContent='—';
 try{
  const {power,mi,area}=rawAt(fieldSetup(),rf.site,$('fieldLat').valueAsNumber,$('fieldLon').valueAsNumber,dir,rf.dem,rf.cover);
  $('fieldRaw').textContent=power.toFixed(1)+' dBm';
  $('fieldLocation').textContent=mi.toFixed(2)+' mi · '+environments[area].name+' · '+entries[rf.p.env.entry];
  if(area==='fixed')$('fieldLocation').textContent=mi.toFixed(2)+' mi · Fixed '+rf.p.env.fixed+' dB';
  const m=$('fieldPower').valueAsNumber;
  if(bounded(m,-180,30))$('fieldDelta').textContent=fieldDb(m-power)+' dB';
 }catch(e){$('fieldLocation').textContent=e.message}
}
function plotField(records,a){
 const rows=records.filter(r=>r.measured!==null&&!a.excluded.has(r));
 $('errorPlot').hidden=!rows.length;if(!rows.length)return;
 const scale=Math.max(5,Math.ceil(Math.max(...rows.map(r=>Math.abs(r.residual)))/5)*5);
 const y=v=>59-44*v/scale;
 let svg='';
 for(const v of [scale,0,-scale]){
  svg+='<path d="M43 '+y(v)+'H350" stroke="'+(v?'#27404a':'#627c88')+'"/><text x="36" y="'+(y(v)+4)+'" fill="#b7ced9" font-size="11" text-anchor="end">'+v+'</text>';
 }
 if(a.offset!==null)svg+='<path d="M43 '+y(a.offset)+'H350" stroke="#6aeabc" stroke-width="2" stroke-dasharray="5 4"/>';
 rows.forEach((r,i)=>{
  const x=47+298*(i+.5)/rows.length;
  svg+='<circle cx="'+x+'" cy="'+y(r.residual)+'" r="'+(rows.length>50?2.6:4.3)+'" fill="'+(r.role==='fit'?'#75c6ff':'#ffbf67')+'"><title>'+r.time+' · '+fieldDb(r.residual)+' dB</title></circle>';
 });
 $('fitPlot').innerHTML=svg;
}
function renderAnalysis(){
 const key=currentFieldKey(),rows=notebook.rows.filter(r=>r.key===key),a=fieldAnalysis(rows);
 const count=a.fit?.n||0,active=notebook.enabled.has(key),ready=a.offset!==null;
 $('fitTitle').textContent=(fieldDir()==='up'?'Uplink':'Downlink')+' calibration';
 $('fitCount').textContent=rows.length+' reading'+(rows.length===1?'':'s');
 const all=fieldMetrics(rows.filter(r=>r.measured!==null).map(r=>r.residual));
 $('fieldAll').hidden=!all;
 $('fieldAll').textContent=all?'All raw readings · MAE '+all.mae.toFixed(2)+' · RMSE '+all.rmse.toFixed(2):'';
 $('fitValue').textContent=ready?fieldDb(a.offset,2)+' dB':'—';
 $('fitToggle').disabled=!ready;
 $('fitToggle').setAttribute('aria-pressed',active);
 $('fitToggle').textContent=active?'Remove offset':'Apply to map';
 $('fitHelp').textContent=ready?(active?'Applied to this direction and setup. Raw readings stay unchanged.':'Preview only. Apply to update this direction for the current setup.'):'Log calibration readings at '+(3-count)+' more location'+(count===2?'':'s')+', at least 100 m apart. Reserve separate places for validation.';
 const metric=(title,m)=>'<tr><th>'+title+(m?' ('+m.n+')':'')+'</th>'+['bias','mae','rmse'].map(k=>'<td>'+(m?m[k].toFixed(2):'—')+'</td>').join('')+'</tr>';
 $('fitStats').innerHTML=metric('Calibration',a.fit)+metric('Validation',a.before)+metric('After offset',a.after);
 let note='Counts are locations. Validation uses separate places to check the correction.';
 if(a.after){
  const change=a.before.mae-a.after.mae;
  note='Validation MAE '+(Math.abs(change)<.005?'is unchanged.':(change>0?'fell':'rose')+' by '+Math.abs(change).toFixed(2)+' dB.');
  if(a.after.n<5)note+=' Small sample. Collect more independent checks.';
 }else if(ready)note='No independent validation yet. The effect on new locations is unknown.';
 if(a.excluded.size)note+=' Excluded '+a.excluded.size+' validation reading(s) within 100 m of calibration.';
 $('fitVerdict').textContent=note;
 $('fieldDemo').hidden=!!rows.length;
 plotField(rows,a);
}
function fieldChanged(){
 notebook.dirty=true;fieldHeader();renderAnalysis();fieldRefresh();
 if(notebook.page==='history')renderLog();
}
function insertFields(values){
 fieldAssert(notebook.rows.length+values.length<=maxReadings,'Notebook limit reached. Save a backup before starting a fresh session.');
 const seen=new Set(notebook.rows.map(fieldIdentity));
 for(const r of values){
  const id=fieldIdentity(r);fieldAssert(!seen.has(id),'This measurement is already in the log.');seen.add(id);
 }
 for(const r of values)if(r.role==='fit')notebook.enabled.delete(r.key);
 notebook.rows.push(...values);fieldChanged();
}
function saveReading(event){
 event.preventDefault();
 try{
  const r=fieldRecord({config:fieldSetup(),dir:fieldDir(),lat:$('fieldLat').valueAsNumber,lon:$('fieldLon').valueAsNumber,...validation.evidence(),time:$('fieldTime').value,role:$('fieldRole').value,note:$('fieldNote').value.trim()},rf.site,rf.dem,rf.cover);
  const reset=r.role==='fit'&&notebook.enabled.has(r.key);
  insertFields([r]);setRX(position(r.lat,r.lon));validation.reset();
  $('fieldPower').value='';$('fieldNote').value='';$('fieldTime').value=fieldStamp();previewReading();
  fieldNotice(r.measured===null?'Validation logged without a signal reading.':'Logged '+r.measured+' dBm · raw error '+fieldDb(r.residual)+' dB.'+(reset?' Calibration changed. Offset switched off.':''));
 }catch(e){fieldNotice(e.message,true)}
}
function demoReadings(){
 if(rf.site.local)return;
 try{
  const config=fieldSetup(),dir=fieldDir(),time=fieldStamp();
  const batch=[-6,-4,-5,-7,-3,-5].map((error,i)=>{
   const [lat,lon]=coords(...pointAt(rf.tx.ll,i*60+10,2+i*.8));
   const reading=rawAt(config,rf.site,lat,lon,dir,rf.dem,rf.cover);
   return fieldRecord({config,lat,lon,measured:reading.power+error,dir,time,role:i<3?'fit':'check',note:'Generated example '+(i+1)},rf.site,rf.dem,rf.cover);
  });
  insertFields(batch);fieldNotice('Six simulated readings added. Compare validation errors before applying the practice offset.');
 }catch(e){fieldNotice(e.message,true)}
}
function fieldToggle(){
 const key=currentFieldKey(),a=fieldAnalysis(notebook.rows.filter(r=>r.key===key));
 if(a.offset===null)return;
 if(notebook.enabled.has(key))notebook.enabled.delete(key);
 else notebook.enabled.set(key,a.offset);
 fieldRefresh();renderAnalysis();
 fieldNotice(notebook.enabled.has(key)?'Offset applied. Close the notebook to inspect coverage.':'Original prediction restored.');
}
function siteOptions(){
 const sel=$('rfSite');sel.replaceChildren();
 for(const s of catalogRF())sel.add(new Option(nameOf(s),s.id));
 sel.value=rf.site.id;
}
function registerSite(s){
 notebook.local.push(s);
 rf.repeaters[s.id]={watts:s.startWatts,tx:s.startHeight,siteThreshold:-110};
}
function addFieldSite(event){
 event.preventDefault();
 try{
  const site=fieldSite({callsign:$('localName').value.trim().toUpperCase(),latitude:$('localLat').valueAsNumber,longitude:$('localLon').valueAsNumber,output_hz:Math.round($('localDown').valueAsNumber*1e6),input_hz:Math.round($('localUp').valueAsNumber*1e6),startWatts:$('localWatts').valueAsNumber,startHeight:$('localHeight').valueAsNumber},rf.dem);
  fieldAssert(!catalogRF().some(s=>s.id===site.id||s.callsign===site.callsign),'Choose an unused site ID.');
  fieldAssert(notebook.local.length<100,'Notebook limit of 100 sites reached.');
  registerSite(site);siteOptions();notebook.dirty=true;fieldDialog.close();event.target.reset();startRF(site.id);
 }catch(e){fieldNotice(e.message,true)}
}
function restoreField(r){
 const c=r.config;rf.site=catalogRF().find(s=>s.id===c.site);rf.station=c.profile;
 rf.repeaters[c.site]={tx:c.tx,watts:c.watts,siteThreshold:c.siteThreshold};
 rf.stations[c.profile]={rx:c.rx,stationWatts:c.stationWatts,threshold:c.threshold};
 activeEnvironment={...c.env};gear.stations[c.profile]={...c.station};gear.sites[c.site]={...c.repeater};
 rf.rx=position(r.lat,r.lon);rf.isZip=false;rf.mode=r.dir;
 $('rfSite').value=c.site;fieldDialog.close();sitePins();fillSettings();updateModel();fitLink();
}
function renderLog(){
 const target=$('fieldRows');target.replaceChildren();
 const current=currentFieldKey();
 const rows=notebook.rows.filter(r=>!$('fieldFilter').checked||r.key===current);
 if(!rows.length)target.textContent='No matching readings yet.';
 const checks=new Map();
 for(const r of rows.slice().reverse()){
  const s=catalogRF().find(site=>site.id===r.config.site);
  const item=document.createElement('article');item.className='fRow';
  const make=(tag,text,parent=item)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el};
  const head=make('div','');head.className='fHead';
  make('strong',(s.local?'Local':'Practice')+' · '+s.callsign+' · '+profileNames[r.config.profile]+' · '+(r.dir==='down'?'↓ Down':'↑ Up'),head);
  make('span',r.time.replace('T',' '),head);
  make('p',r.measured===null?'Signal unknown · Raw '+r.raw.toFixed(2)+' dBm':'Measured '+r.measured.toFixed(2)+' dBm · Raw '+r.raw.toFixed(2)+' dBm · Error '+fieldDb(r.residual,2)+' dB');
  if(!checks.has(r.key))checks.set(r.key,fieldAnalysis(notebook.rows.filter(q=>q.key===r.key)));
  const a=checks.get(r.key);
  const role=r.role==='fit'?'Calibration':a.excluded.has(r)?'Validation excluded · near calibration':'Validation';
  make('p',role+' · '+r.lat.toFixed(6)+', '+r.lon.toFixed(6)+' · '+environments[r.area].name+(a.offset===null||r.measured===null?'':' · Proposed error '+fieldDb(r.residual-a.offset,2)+' dB'));
  make('p','Two-way '+r.outcome+(r.gps?' · GPS ±'+r.gps.accuracy.toFixed(1)+' m':' · Manual position')+(r.method?' · '+r.method:''));
  if(r.note)make('p',r.note);
  const actions=make('div','');actions.className='fActions';
  make('button','Open setup',actions).onclick=()=>restoreField(r);
  if(r.measured!==null)make('button',r.role==='fit'?'Use for validation':'Use for calibration',actions).onclick=()=>{
   r.role=r.role==='fit'?'check':'fit';notebook.enabled.delete(r.key);fieldChanged();fieldNotice('Reading group changed. Any offset for that setup and direction is off.');
  };
  make('button','Delete',actions).onclick=()=>{
   const i=notebook.rows.indexOf(r);notebook.rows.splice(i,1);if(r.role==='fit')notebook.enabled.delete(r.key);
   fieldChanged();fieldNotice('Reading removed.',false,()=>{notebook.rows.splice(i,0,r);notebook.enabled.delete(r.key);fieldChanged();fieldNotice('Restored reading.')});
  };
  target.append(item);
 }
}
function fieldDownload(json){
 const content=json?fieldBackup(notebook.local,notebook.rows):fieldCSV(notebook.rows,catalogRF(),notebook.enabled);
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:json?'application/json':'text/csv;charset=utf-8'}));
 a.download='Atlas-Field-'+fieldStamp().replace(':','-')+(json?'.json':'.csv');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 if(json)notebook.dirty=false;
 fieldNotice(json?'Backup requested. Check the download before closing this tab.':'CSV requested. Use Save backup for a restorable notebook.');
}
async function importFields(){
 const input=$('fieldFile'),file=input.files[0];input.value='';if(!file)return;
 try{
  fieldAssert(file.size<8*1024*1024,'Choose a JSON backup smaller than 8 MB.');
  const text=await file.text(),{local,merged,skipped}=fieldMerge(text,notebook.local,notebook.rows,rf.dem,rf.cover);
  const added=merged.slice(notebook.rows.length),newSites=local.slice(notebook.local.length);
  for(const s of newSites)registerSite(s);
  siteOptions();for(const r of added)if(r.role==='fit')notebook.enabled.delete(r.key);
  notebook.rows=merged;$('fieldFilter').checked=false;fieldChanged();fieldTab('history');
  fieldNotice('Imported '+added.length+' reading'+(added.length===1?'':'s')+' and '+newSites.length+' site'+(newSites.length===1?'':'s')+'. Skipped '+skipped+' duplicate'+(skipped===1?'':'s')+'. Open a setup to review calibration.');
 }catch(e){fieldNotice('Import stopped. Use an intact Atlas ATL-005 backup. '+(e instanceof SyntaxError?'Invalid JSON.':e.message),true)}
}
$('showReadings').onchange=paint;
$('fieldBtn').onclick=openField;$('fieldClose').onclick=()=>fieldDialog.close();
for(const b of $('fieldNav').children)b.onclick=()=>fieldTab(b.dataset.page);
$('fieldMarker').onclick=fieldMarker;$('fieldForm').onsubmit=saveReading;
$('fieldForm').oninput=e=>{previewReading();if(e.target===$('fieldDir')){fieldNotice();renderAnalysis()}};
$('fieldDemo').onclick=demoReadings;$('fitToggle').onclick=fieldToggle;
$('localForm').onsubmit=addFieldSite;$('fieldFilter').onchange=renderLog;
$('fieldBackup').onclick=()=>fieldDownload(true);$('fieldCSV').onclick=()=>fieldDownload(false);
$('fieldImport').onclick=()=>$('fieldFile').click();$('fieldFile').onchange=importFields;
window.addEventListener('beforeunload',e=>{if(notebook.dirty){e.preventDefault();e.returnValue=true}});
