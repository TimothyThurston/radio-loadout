// ATL-015. Save the applied inputs, never a live model, connection or map tile.
(() => {
 const dialog=$('projectDialog'),maxBytes=16*1024*1024;
 const selects=['origin','radius','mode','rfRadius','netMin','netRadius','tripMin','tripCost','tripStep','tripStyle','pinMode'];
 const checks=['rings','night','gridToggle','netFine','showReadings'];
 const values=(keys,read)=>Object.fromEntries(keys.map(k=>[k,read(k)]));
 const check=ok=>tripAssert(ok,'Incomplete or invalid Atlas project.');
 const string=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x1f]/.test(s);
 const named=s=>string(s,64)&&s.trim()===s&&s.length>0;
 const integer=(x,l,h)=>Number.isInteger(x)&&bounded(x,l,h);
 const flag=x=>typeof x==='boolean';
 const ids=(list,valid,max)=>Array.isArray(list)&&list.length<=max&&new Set(list).size===list.length&&list.every(id=>valid.has(id));
 const pick=(obj,keys)=>values(keys,k=>obj[k]);
 const projectMode=()=>trip.active?'Route':netState.active?'Network':rf.on?'Coverage':'Explore';
 const regionText=()=>region.custom.map(s=>[s.callsign,s.latitude,s.longitude,s.output_hz/1e6,s.input_hz/1e6,s.watts,s.tx].join(',')).join('\n');
 function capture(name){
  const d=trip.drive;
  const [receiver,isZip]=trip.active?trip.prior:[rf.rx,rf.isZip];
  return {
   format:'radio-loadout-atlas',version:1,name,mode:projectMode(),propagation:activeITM,
   choices:values(selects,k=>$(k).value),checks:values(checks,k=>$(k).checked),
   map:{style,netAlpha:+$('netAlpha').value,alpha:+$('alpha').value,manual:view.auto?null:[view.x,view.y,scale]},
   explore:{area:exploreArea,query:$('query').value,band,stars:[...stars],savedOnly,selected:selected?.id??null},
   catalog:disc.book===discPractice?null:{schema_version:disc.book.version,records:disc.book.records},
   discovery:pick(disc,['on','radius','budget','band','mode','dmr']),
   radio:{target:disc.device?.kind||'generic',profiles:eqSaved},
   coverage:{site:rf.site.id,station:rf.station,mode:rf.mode,receiver,isZip,stations:rf.stations,
    repeaters:rf.repeaters,gear,environment:activeEnvironment},
   network:pick(netState,['practice','own','center','mode','local']),
   route:{vertices:trip.geo.vertices,title:trip.title,source:trip.source,tab:trip.tab,
    switching:switching.settings(),cursor:tripPoint()?.mile??trip.cursor??0,
    drive:d?{...pick(d,['ends','seconds','metres','bundled']),source:'OSRM · © OpenStreetMap contributors (ODbL)',
     attribution:'https://www.openstreetmap.org/copyright'}:null,
    custom:regionText(),using:region.using},
   field:JSON.parse(fieldBackup(notebook.local,notebook.rows)),
   corrections:[...notebook.enabled.keys()].map(key=>notebook.rows.findIndex(row=>row.key===key))
  };
 }
 function readRoute(r){
  check(string(r.title,512)&&r.title.trim()&&['plan','gaps','channels'].includes(r.tab));
  check(flag(r.using)&&typeof r.custom==='string'&&r.custom.length<=4096);
  const custom=r.custom?regionSites(r.custom):[];
  check(!r.using||custom.length);
  const geo=tripGeometry(r.vertices);
  check(bounded(r.cursor,0,geo.length+.00001));
  let drive=null;
  if(r.drive){
   const {ends,seconds,metres,bundled}=r.drive;
   check(Array.isArray(ends)&&ends.length===2&&ends.every(p=>string(p.label,200)&&roadValid(p.ll)&&p.ll.length===2));
   check(flag(bundled)&&r.source===(bundled?'Included drive':'Driving route'));
   const points=geo.vertices,offsets=ends.map(({ll},i)=>{
    const [latitude,longitude]=i?points.at(-1):points[0];
    const offset=distance(ll,{latitude,longitude})*1609.344;
    check(offset<=1005);return Math.round(offset);
   });
   check(bounded(seconds,0,1e7)&&bounded(metres,1,8200000)&&Math.abs(geo.length*1609.344-metres)<Math.max(50,.05*metres));
   drive={geo,ends,seconds,metres,bundled,offsets,title:r.title};
  }else check(r.drive===null&&['Example sketch','Waypoint route','Map sketch','Imported track'].includes(r.source));
  return {geo,drive,custom,switching:switchPolicy(r.switching===undefined?switchDefaults:r.switching)};
 }
 function readField(p){
  check(Array.isArray(p.field.sites)&&p.field.sites.length<=100&&Array.isArray(p.corrections));
  const {local,merged,skipped}=fieldMerge(JSON.stringify(p.field),[],[],rf.dem,rf.cover);
  check(!skipped&&local.length===p.field.sites.length&&p.corrections.length<=merged.length);
  const enabled=new Map();
  for(const i of p.corrections){
   check(integer(i,0,merged.length-1));
   const key=merged[i].key;
   check(!enabled.has(key));
   const {offset}=fieldAnalysis(merged.filter(r=>r.key===key));
   check(Number.isFinite(offset));enabled.set(key,offset);
  }
  return {local,rows:merged,enabled};
 }
 function readCoverage(c,catalog){
  const profiles=Object.keys(stationProfiles),stationIds=new Set(profiles),siteIds=new Set(catalog.map(s=>s.id));
  check(stationIds.has(c.station)&&siteIds.has(c.site)&&flag(c.isZip));
  check(['two','zone','up','down','environment'].includes(c.mode));
  check(Array.isArray(c.receiver)&&c.receiver.length===2&&c.receiver.every(Number.isFinite)&&tripInside(c.receiver));
  for(const [table,keys,fields] of [
   [c.stations,stationIds,['stationWatts','rx','threshold']],[c.repeaters,siteIds,['watts','tx','siteThreshold']],
   [c.gear.stations,stationIds,Object.keys(factoryAntenna('mobile'))],[c.gear.sites,siteIds,Object.keys(factoryAntenna('site'))]
  ]){
   check(table&&typeof table==='object'&&!Array.isArray(table));
   for(const [key,row] of Object.entries(table)){
    check(keys.has(key)&&Object.keys(row).length===fields.length&&fields.every(k=>Object.hasOwn(row,k)));
   }
  }
  for(const site of catalog)for(const profile of profiles){
   validateSetup({...stationProfiles[profile],...repeaterDefaults,...c.stations[profile],...c.repeaters[site.id],
    profile,site:site.id,env:c.environment,station:c.gear.stations[profile]||factoryAntenna(profile),
    repeater:c.gear.sites[site.id]||factoryAntenna('site')},site);
  }
  return catalog.find(s=>s.id===c.site);
 }
 function decode(text){
  tripAssert(typeof text==='string'&&new Blob([text]).size<=maxBytes,'Choose a project up to 16 MiB.');
  const p=JSON.parse(text);
  tripAssert(p?.format==='radio-loadout-atlas'&&p.version===1,'Choose an Atlas project JSON file (version 1).');
  check(named(p.name)&&['Route','Coverage','Network','Explore'].includes(p.mode));
  for(const id of selects)check([...$(id).options].some(o=>o.value===p.choices[id]));
  for(const id of checks)check(flag(p.checks[id]));
  p.propagation=p.propagation==null?null:itmSettings(p.propagation);
  const {map,explore:e,discovery:d,radio,network:n}=p;
  check(Object.hasOwn(credits,map.style)&&typeof map.style==='string'&&integer(map.alpha,0,85)&&integer(map.netAlpha,0,90));
  const v=map.manual;
  check(v===null||Array.isArray(v)&&v.length===3&&bounded(v[0],-2100,2300)&&bounded(v[1],-1700,900)&&bounded(v[2],.001,1e5));
  const book=p.catalog===null?discPractice:{...directoryRead(p.catalog),name:'Project directory'};
  check(!book.skipped);
  const valid=new Set((book===discPractice?sites:book.approved).map(s=>s.id));
  check(ids(e.stars,valid,10000)&&(e.selected===null||valid.has(e.selected))&&flag(e.savedOnly));
  check(e.area===null||roadValid(e.area.ll)&&e.area.ll.length===2&&string(e.area.label,200));
  check(string(e.query,4096)&&['all','2m','70cm'].includes(e.band));
  check(flag(d.on)&&integer(d.radius,1,100)&&integer(d.budget,1,8)&&['all','2m','70cm'].includes(d.band)&&['all','FM','NFM','DMR'].includes(d.mode));
  if(d.mode==='DMR'){
   d.dmr=dmrSettings(d.dmr);
   check(book.approved.some(s=>s.dmr?.network===d.dmr.network&&s.dmr.talkgroup===d.dmr.talkgroup));
  }else d.dmr=null;
  check(['generic','bf','custom'].includes(radio.target));
  const devices={generic:null};
  for(const kind of ['bf','custom']){
   const config=radio.profiles[kind];
   check(config.kind===kind&&string(config.rx,4096)&&string(config.tx,4096));
   devices[kind]=equipmentProfile(config);
  }
  const route=readRoute(p.route),field=readField(p);
  const site=readCoverage(p.coverage,[...sites,...field.local]);
  check(flag(n.local)&&Object.hasOwn(netNames,n.mode)&&typeof n.mode==='string');
  check(roadValid(n.center)&&n.center.length===2&&Number.isFinite(elevation(rf.dem,...position(...n.center))));
  check(ids(n.practice,new Set(sites.map(s=>s.id)),8)&&n.practice.length>0);
  check(ids(n.own,new Set(field.local.map(s=>s.id)),8)&&(!n.local||n.own.length>0));
  return {p,field,site,book,route,device:devices[radio.target]};
 }
 // All validation and reconstruction completes before changing the current tab.
 function restore({p,field,site,book,route,device}){
  const {coverage:c,explore:e,route:r,map}=p;
  $('network').checked=false;resetTiles();layers(false);
  if(rf.on)leaveRF();
  gridJobs.next();disc.job++;regionStop();
  applyPropagation(p.propagation);rf.cache.clear();netState.cache.clear();
  Object.assign(notebook,field,{dirty:false,page:'measure'});
  fieldNotice();$('fieldRows').replaceChildren();$('fieldFilter').checked=false;
  Object.assign(rf,pick(c,['mode','station','stations','repeaters','isZip']),
   {site,rx:c.receiver,point:null,grid:null,tx:null,fieldDots:[]});
  activeEnvironment=c.environment;
  gear.sites=c.gear.sites;gear.stations=c.gear.stations;
  siteOptions();$('assumptions').open=false;
  for(const id of selects)$(id).value=p.choices[id];
  for(const id of checks)$(id).checked=p.checks[id];
  $('netAlpha').value=map.netAlpha;$('netAlpha').oninput();
  $('alpha').value=map.alpha;$('alpha').oninput();
  Object.assign(netState,pick(p.network,['center','mode','practice','local','own']),
   {list:[],point:null,layers:null,combined:null,models:null});
  Object.assign(trip,pick(r,['cursor','title','source','tab']),
   {geo:route.geo,drive:route.drive,index:0,plan:null,samples:null,line:''});
  switching.restore(route.switching);
  region.using=r.using;region.custom=route.custom;$('regionRows').value=regionText();
  eqSaved.bf=p.radio.profiles.bf;eqSaved.custom=p.radio.profiles.custom;
  Object.assign(disc,pick(p.discovery,['on','band','mode','budget','radius','dmr']),
   {device,book,file:book===discPractice?null:book,host:null,pending:null,result:null});
  showArea(e.area);selectBand(e.band);$('query').value=e.query;
  stars.clear();for(const id of e.stars)stars.add(id);
  savedOnly=e.savedOnly;selected=null;
  if(e.selected){
   const matches=results({band,query:e.query,savedOnly,mode:p.choices.mode,radius:+p.choices.radius},stars,exploreSites(),explorePoint());
   const index=matches.findIndex(s=>s.id===e.selected);
   if(index>=0){selected=matches[index];exploreLimit=100*(1+Math.floor(index/100))}
  }
  render();changeStyle(map.style);
  if(p.mode==='Coverage')startRF(site.id,c.receiver,c.isZip);
  else if(p.mode==='Route'||p.mode==='Network')startNetwork(p.mode==='Route',true);
  else home();
  if(map.manual){
   const [x,y,k]=map.manual;move(x,y,k/baseScale());
  }
 }
 let rows=[],pending=null,busy=false,current='',opening=null;
 function status(message='',error=false){
  $('projectStatus').textContent=message;$('projectStatus').dataset.error=error;
 }
 function homePane(){
  pending=null;$('projectHome').hidden=false;$('projectReview').hidden=true;
  status();
 }
 function review(action,title,details,warning,execute){
  pending=execute;
  $('projectHome').hidden=true;$('projectReview').hidden=false;
  $('projectAction').textContent=title;$('projectDetails').textContent=details;
  $('projectWarning').textContent=warning;$('projectConfirm').textContent=action;
  dialog.scrollTop=0;
 }
 function run(task){
  return async()=>{
   // The dialog is interactive while its initial IndexedDB read is pending.
   // Wait for that read and its cleanup, but never queue behind a mutation.
   if(opening)await opening;
   if(busy)return;
   busy=true;dialog.setAttribute('aria-busy','true');status();
   try{await task()}
   catch(error){
    homePane();
    status(error instanceof DOMException?'Browser storage unavailable or full. Download JSON to keep a copy.':
     error instanceof SyntaxError||error instanceof TypeError?'Invalid project data. Check the file and try again.':error.message,true);
   }finally{
    busy=false;dialog.removeAttribute('aria-busy');
    if(pending)$('projectCancel').focus();
    else if(dialog.open&&$('projectStatus').textContent)$('projectStatus').scrollIntoView({block:'nearest'});
   }
  };
 }
 function stageOpen(text,expected){
  const decoded=decode(text),{p,field,book}=decoded;
  check(expected===undefined||p.name===expected);
  const count=book===discPractice?'Practice directory':book.approved.length+' directory sites';
  review('Open project','Open “'+p.name+'”?',p.mode+' · '+p.route.title+' · '+count+' · '+p.explore.stars.length+
   ' starred · '+field.rows.length+' readings · '+field.enabled.size+' active corrections',
   'This replaces unsaved work in this tab, including your notebook. Online tiles turn off. Coverage is recalculated using available terrain.',
   async()=>{
    if(p.propagation)await loadITM();
    if(!dialog.open)return;
    const before=decode(JSON.stringify(capture('Previous workspace'))),dirty=notebook.dirty;
    try{restore(decoded)}catch(error){restore(before);notebook.dirty=dirty;throw error}
    current=p.name;dialog.close();
   });
 }
 async function refresh(){
  const list=$('projectList');rows=[];list.textContent='Loading…';
  try{rows=await atlasProjects.list()}
  catch{list.textContent='Browser storage unavailable. You can still use JSON files.';return}
  list.replaceChildren();
  if(!rows.length)list.textContent='No saved projects yet.';
  for(const row of rows){
   const item=document.createElement('article'),info=document.createElement('div'),title=document.createElement('strong');
   const time=document.createElement('time'),open=document.createElement('button'),remove=document.createElement('button');
   title.textContent=row.name;time.textContent=new Date(row.saved).toLocaleString();
   open.textContent='Open';remove.textContent='Delete';remove.className='projectRemove';
   open.setAttribute('aria-label','Open '+row.name);remove.setAttribute('aria-label','Delete '+row.name);
   open.onclick=run(async()=>{
    const text=await atlasProjects.read(row);
    if(!text)return changed();
    await unpackTerrain();stageOpen(text,row.name);
   });
   remove.onclick=run(()=>review('Delete project','Delete “'+row.name+'”?','Saved '+time.textContent,
    'This permanently removes the browser copy. Your open workspace and downloaded files stay intact.',
    async()=>{
     if(!await atlasProjects.change(row.name,row.revision))return changed();
     if(current===row.name){current='';$('projectName').value=''}
     homePane();await refresh();status('Deleted “'+row.name+'”.');
    }));
   info.append(title,time);item.append(info,open,remove);list.append(item);
  }
 }
 async function changed(){
  homePane();await refresh();status('Projects changed in another tab. Review the updated list and try again.',true);
 }
 async function snapshot(){
  const name=$('projectName').value.trim();
  tripAssert(named(name),'Enter a project name of 1 to 64 characters.');
  await unpackTerrain();
  const text=JSON.stringify(capture(name));
  decode(text);
  return {name,text};
 }
 const openProjects=run(async()=>{
  homePane();$('projectName').value=current;
  $('projectScope').textContent=projectMode()+' · '+stars.size+' starred · '+notebook.rows.length+' readings · '+trip.title;
  dialog.showModal();dialog.scrollTop=0;
  $('projectName').focus();$('projectName').select();
  const sketch=!!trip.drawing;
  for(const key of ['Save','Export','Import'])$('project'+key).disabled=sketch;
  if(sketch){
   $('projectList').textContent='Finish or cancel the route sketch before using projects.';
   return;
  }
  await refresh();
 });
 $('projects').onclick=()=>{
  if(!busy&&!opening)opening=openProjects().finally(()=>{opening=null});
 };
 $('projectSave').onclick=run(async()=>{
  const {name,text}=await snapshot(),row=rows.find(item=>item.name===name);
  const save=async()=>{
   if(!await atlasProjects.change(name,row?.revision??null,text))return changed();
   current=name;notebook.dirty=false;homePane();await refresh();status('Saved “'+name+'” in this browser.');
  };
  if(row)review('Replace project','Replace “'+name+'”?','Saved '+new Date(row.saved).toLocaleString(),
   'This overwrites the saved project. Use a different name to keep both copies.',save);
  else await save();
 });
 $('projectExport').onclick=run(async()=>{
  const {name,text}=await snapshot();
  discDownload(JSON.parse(text),'Atlas-'+name.replace(/[^A-Za-z0-9_-]+/g,'-'),0);
  status('Download requested. Check the file before closing this tab.');
 });
 $('projectImport').onclick=()=>$('projectFile').click();
 $('projectFile').onchange=run(async()=>{
  const input=$('projectFile'),file=input.files[0];input.value='';
  if(!file)return;
  tripAssert(file.size<=maxBytes,'Choose a project up to 16 MiB.');
  await unpackTerrain();stageOpen(await file.text());
 });
 $('projectName').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('projectSave').click()};
 $('projectConfirm').onclick=run(()=>pending?.());
 $('projectCancel').onclick=()=>{if(!busy){homePane();$('projectName').focus()}};
 $('projectClose').onclick=()=>{if(!busy)dialog.close()};
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 dialog.onclose=()=>{pending=null};
})();
