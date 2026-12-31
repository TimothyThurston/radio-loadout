// ATL-005. Snapshots contain physical inputs only. Never fit a corrected prediction.
const fieldVersion='Atlas-DFW-005.1';
const maxReadings=1500;
function fieldAssert(ok,message='Invalid field notebook.'){if(!ok)throw Error(message)}
const bounded=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
function fieldSite(s,dem){
 const original=sites.find(site=>site.id===s.id);
 if(original)return original;
 fieldAssert(typeof s.callsign==='string'&&/^[A-Z0-9][A-Z0-9-]{0,9}$/.test(s.callsign),'Use a site ID of 1–10 letters, digits or hyphens.');
 fieldAssert(bounded(s.latitude,31,35)&&bounded(s.longitude,-100,-94)&&Number.isFinite(elevation(dem,...position(s.latitude,s.longitude))),'Site must lie inside the DFW terrain grid.');
 for(const f of [s.output_hz,s.input_hz])fieldAssert(Number.isSafeInteger(f)&&bounded(f,105900000,466475000),'Both frequencies must be within 105.9–466.475 MHz.');
 fieldAssert(bounded(s.startWatts,.1,500)&&bounded(s.startHeight,1,600)&&Number.isInteger(s.startWatts*10)&&Number.isInteger(s.startHeight*10),'Invalid initial power or height.');
 fieldAssert(!sites.some(t=>t.callsign===s.callsign),'Choose a site ID outside the practice catalog.');
 return {startWatts:s.startWatts,startHeight:s.startHeight,id:'local-'+s.callsign,callsign:s.callsign,site_name:'Local · '+s.callsign,latitude:s.latitude,longitude:s.longitude,output_hz:s.output_hz,input_hz:s.input_hz,mode:'Local',band:s.output_hz<300e6?'2m':'70cm',local:true};
}
function fieldSnapshot(site,profile,p){
 const {tx,rx,watts,stationWatts,threshold,siteThreshold,env,system}=p;
 const hardware=({a})=>({type:a.type,peak:a.peak,width:a.width,cap:a.cap,az:a.az,cable:a.cable,length:a.length,unit:a.unit,count:a.count,each:a.each,rate:a.rate});
 // Drop inactive overrides so an unused entry box cannot separate identical setups.
 const e={...envDefaults,mode:env.mode};
 if(e.mode==='fixed')e.fixed=env.fixed;
 else{
  e.entry=env.entry;if(e.entry==='custom')e.custom=env.custom;
  if(env.treeOverride){e.treeOverride=true;e.treeDepth=env.treeDepth}
 }
 return {site:site.id,profile,tx,rx,watts,stationWatts,threshold,siteThreshold,env:e,station:hardware(system.station),repeater:hardware(system.repeater)};
}
const fieldKey=(config,direction)=>JSON.stringify([config,direction]);
function validateSetup(c,site){
 fieldAssert(site&&site.id===c.site&&typeof c.profile==='string'&&Object.hasOwn(stationProfiles,c.profile));
 for(const [v,l,h] of [[c.tx,1,600],[c.rx,.5,300],[c.watts,.1,500],[c.stationWatts,.1,500],[c.threshold,-145,-50],[c.siteThreshold,-145,-50]])
  fieldAssert(bounded(v,l,h)&&Number.isInteger(v*10));
 const e=c.env;
 fieldAssert(typeof e.mode==='string'&&Object.hasOwn(environments,e.mode)&&typeof e.entry==='string'&&Object.hasOwn(entries,e.entry));
 fieldAssert(bounded(e.custom,0,100)&&bounded(e.fixed,0,100)&&typeof e.treeOverride==='boolean'&&bounded(e.treeDepth,0,500));
 for(const a of [c.station,c.repeater]){
  fieldAssert(typeof a.type==='string'&&Object.hasOwn(antennas,a.type)&&typeof a.cable==='string'&&Object.hasOwn(cableTypes,a.cable));
  fieldAssert(antennas[a.type][2]===360?a.width===360&&a.cap===0:bounded(a.width,5,180)&&bounded(a.cap,3,40));
  fieldAssert(['ft','m'].includes(a.unit)&&Number.isInteger(a.count));
  for(const [v,l,h] of [[a.az,0,360],[a.peak,-30,40],[a.length,0,a.unit==='ft'?5000:1524],[a.count,0,30],[a.each,0,10],[a.rate,0,100]])fieldAssert(bounded(v,l,h));
 }
}
function rawAt(c,site,lat,lon,dir,dem,cover){
 fieldAssert(bounded(lat,31,35)&&bounded(lon,-100,-94),'Enter coordinates inside the DFW terrain grid.');
 const p={...c,cover,system:antennaSystem(site,c.station,c.repeater)};
 const r=pathModel(txModel(site,dem,p),...position(lat,lon));
 fieldAssert(r,'Choose a point inside the DFW grid at least 64 m from the site.');
 return {power:linkReadings(p,r)[dir],mi:r.mi,area:r.context.category};
}
// Optional evidence travels with the original observation. Rebuild derived
// GPS errors and model scores on import, never accept them from a file.
function fieldEvidence(input){
 const {method='',outcome='unknown',gps}=input;
 fieldAssert(typeof method==='string'&&method.length<=100&&!/[\x00-\x1f]/.test(method),'Enter a single line for the radio and method.');
 fieldAssert(['unknown','worked','failed'].includes(outcome),'Invalid two-way observation.');
 const evidence={method,outcome};
 if(gps!==undefined){
  fieldAssert(gps&&bounded(gps.accuracy,0,100)&&bounded(gps.timestamp,0,8640000000000000)&&
   Number.isInteger(gps.offsetMinutes)&&bounded(gps.offsetMinutes,-840,840)&&
   new Date(gps.timestamp-gps.offsetMinutes*60000).toISOString().slice(0,16)===input.time,'Invalid GPS accuracy or time.');
  const {accuracy,timestamp,offsetMinutes,reference}=gps;
  evidence.gps={accuracy,timestamp,offsetMinutes};
  if(reference!==undefined){
   fieldAssert(reference&&bounded(reference.lat,-90,90)&&bounded(reference.lon,-180,180),'Enter both reference coordinates or leave both blank.');
   evidence.gps.reference={lat:reference.lat,lon:reference.lon};
  }
 }
 return evidence;
}
function fieldRecord(input,site,dem,cover){
 const {lat,lon,dir,measured,time,role,note}=input,c=input.config;
 validateSetup(c,site);
 fieldAssert(['down','up'].includes(dir)&&['fit','check'].includes(role));
 fieldAssert(typeof note==='string'&&note.length<=160&&!/[\x00-\x1f]/.test(note),'Use a single note of up to 160 characters.');
 fieldAssert(typeof time==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(time)&&Number.isFinite(Date.parse(time+'Z'))&&new Date(time+'Z').toISOString().slice(0,16)===time,'Enter a valid date and time.');
 fieldAssert((role==='check'&&measured===null)||bounded(measured,-180,30),'Enter received power in dBm from −180 to +30.');
 const config=fieldSnapshot(site,c.profile,{...c,system:antennaSystem(site,c.station,c.repeater)});
 const {power,mi,area}=rawAt(config,site,lat,lon,dir,dem,cover);
 fieldAssert(Number.isFinite(power));
 return {config,lat,lon,dir,measured,time,role,note,...fieldEvidence(input),raw:power,mi,area,
  key:fieldKey(config,dir),residual:measured===null?null:measured-power};
}
const fieldIdentity=r=>JSON.stringify([r.key,r.lat,r.lon,r.time,r.measured]);
const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
function fieldMetrics(errors,offset=0){
 if(!errors.length)return null;
 const diff=errors.map(x=>x-offset);
 return {n:diff.length,bias:mean(diff),mae:mean(diff.map(Math.abs)),rmse:Math.sqrt(mean(diff.map(x=>x*x)))};
}
// Average repeat measurements near the first point of each group. Keep checks
// separated from every training observation, including non-center members.
function fieldAnalysis(rows){
 const near=(a,b)=>distance([a.lat,a.lon],{latitude:b.lat,longitude:b.lon})*metrePerMile<100;
 const training=rows.filter(r=>r.role==='fit'),checks=rows.filter(r=>r.role==='check');
 const excluded=new Set(checks.filter(r=>training.some(t=>near(t,r))));
 function areas(records){
  const groups=[];
  for(const r of records){
   const g=groups.find(g=>near(g.anchor,r));
   if(g)g.values.push(r.residual);else groups.push({anchor:r,values:[r.residual]});
  }
  return groups.map(g=>mean(g.values));
 }
 const fit=areas(training),test=areas(checks.filter(r=>!excluded.has(r)&&Number.isFinite(r.residual)));
 const offset=fit.length>=3?mean(fit):null;
 return {fit:fieldMetrics(fit),before:fieldMetrics(test),after:offset===null?null:fieldMetrics(test,offset),offset,excluded};
}
function fieldBackup(local,readings){
 return JSON.stringify({version:fieldVersion,sites:local,readings:readings.map(({key,residual,mi,area,...record})=>record)},null,2);
}
function fieldMerge(text,existing,rows,dem,cover){
 const data=JSON.parse(text);
 fieldAssert(data?.version===fieldVersion&&Array.isArray(data.sites)&&Array.isArray(data.readings)&&data.readings.length<=maxReadings,'Select an Atlas ATL-005 JSON backup.');
 const local=existing.slice(),merged=rows.slice(),seen=new Set(rows.map(fieldIdentity));
 for(const src of data.sites){
  const site=fieldSite(src,dem);
  fieldAssert(site.local&&site.id===src.id);
  const match=local.find(s=>s.id===site.id);
  if(match)fieldAssert(JSON.stringify(match)===JSON.stringify(site),'A local site ID has different coordinates or frequencies. No changes made.');
  else local.push(site);
 }
 fieldAssert(local.length<=100,'Limit of 100 local sites reached.');
 const catalog=[...sites,...local];
 let skipped=0;
 for(const item of data.readings){
  const r=fieldRecord(item,catalog.find(s=>s.id===item.config.site),dem,cover);
  fieldAssert(Number.isFinite(item.raw)&&Math.abs(item.raw-r.raw)<.0001,'Prediction mismatch. Check the model version and setup.');
  const id=fieldIdentity(r);
  if(seen.has(id)){skipped++;continue}
  seen.add(id);merged.push(r);
 }
 fieldAssert(merged.length<=maxReadings,'This merge would exceed 1,500 readings.');
 return {local,merged,skipped};
}
function fieldCSV(rows,catalog,enabled){
 const headings=['source','site_id','site_lat','site_lon','profile','direction','frequency_hz','device_local_time','latitude','longitude','use','distance_mi','area','predicted_dbm','measured_dbm','measured_minus_predicted_db','fit_offset_db','active_offset_db','adjusted_dbm','adjusted_error_db','note','setup_json','radio_method','two_way','fix_utc','accuracy_m','reference_lat','reference_lon'];
 const quote=v=>{
  const text=typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:String(v);
  return '"'+text.replaceAll('"','""')+'"';
 };
 const analyses=new Map();
 const lines=rows.map(r=>{
  const s=catalog.find(s=>s.id===r.config.site);
  if(!analyses.has(r.key))analyses.set(r.key,fieldAnalysis(rows.filter(item=>item.key===r.key)));
  const a=analyses.get(r.key),off=a.offset,active=enabled.get(r.key)??0;
  return [s.local?'local':'practice',s.id,s.latitude,s.longitude,r.config.profile,r.dir,r.dir==='down'?s.output_hz:s.input_hz,r.time,r.lat,r.lon,a.excluded.has(r)?'excluded-near-fit':r.role,r.mi,r.area,r.raw,r.measured??'',r.residual??'',off??'',active,off===null?'':r.raw+off,off===null||r.residual===null?'':r.residual-off,r.note,JSON.stringify(r.config),
   r.method,r.outcome,r.gps?new Date(r.gps.timestamp).toISOString():'',r.gps?.accuracy??'',r.gps?.reference?.lat??'',r.gps?.reference?.lon??''].map(quote).join(',');
 });
 return [headings.join(','),...lines].join('\r\n');
}
