// ATL-027. One exact notebook setup and link direction per study.
// SHA-256 prefixes identify the bundled study inputs across releases.
const validationAssets=Object.freeze({
 'dfw-dem.gz':'5620c0e33c9d6129','dfw-cover.gz':'879ee9122dababad','itm.wasm':'012eddf8ae11f4b2'
});
// Reconstruct the unadjusted path from the saved hardware, never the live map.
function validationPath(row,site,dem,cover,settings){
 const c=row.config;
 const p={...c,cover,system:antennaSystem(site,c.station,c.repeater),itm:settings};
 const path=pathModel(txModel(site,dem,p),...position(row.lat,row.lon));
 if(!path)return null;
 const {up,down,dm,um}=linkReadings(p,path);
 if(!Number.isFinite(up)||!Number.isFinite(down))return null;
 return {up,down,twoWay:dm>=0&&um>=0,flags:path.itm?path.itm.up.flags|path.itm.down.flags:0};
}
function validationCounts(pairs){
 const result={n:0,hit:0,correctMiss:0,falseCoverage:0,missedCoverage:0};
 for(const [predicted,observed] of pairs){
  if(typeof predicted!=='boolean'||typeof observed!=='boolean')continue;
  result.n++;
  if(predicted)result[observed?'hit':'falseCoverage']++;
  else result[observed?'missedCoverage':'correctMiss']++;
 }
 return result;
}
function validationGPS(rows){
 const fixes=rows.filter(r=>r.gps),errors=fixes.filter(r=>Number.isFinite(r.horizontalErrorM));
 return {fixes:fixes.length,references:errors.length,
  meanReportedM:fixes.length?mean(fixes.map(r=>r.gps.accuracy)):null,
  meanErrorM:errors.length?mean(errors.map(r=>r.horizontalErrorM)):null,
  rmsErrorM:errors.length?Math.sqrt(mean(errors.map(r=>r.horizontalErrorM**2))):null,
  outside:errors.filter(r=>r.horizontalErrorM>r.gps.accuracy).length};
}
function validationStudy(rows,site,model,area='all'){
 const {config,dir,key}=rows[0];
 fieldAssert(site.id===config.site&&rows.every(r=>r.key===key),'Select a single setup and direction.');
 const threshold=dir==='down'?config.threshold:config.siteThreshold;
 const {fit,offset,excluded}=fieldAnalysis(rows);
 const models=offset===null?['atlas','itm']:['atlas','adjusted','itm'];
 const observations=rows.map((r,index)=>{
  const {lat,lon,measured,time,note,method,outcome,gps,mi,role,raw}=r;
  const ref=gps?.reference;
  const horizontalErrorM=ref?distance([lat,lon],{latitude:ref.lat,longitude:ref.lon})*metrePerMile:null;
  const use=role==='fit'?'calibration':excluded.has(r)?'near calibration':area!=='all'&&r.area!==area?'outside filter':'validation';
  const observed=measured===null?null:measured>=threshold;
  const twoWay=outcome==='worked'?true:outcome==='failed'?false:null;
  const sample={id:index+1,lat,lon,mi,area:r.area,time,method,note,gps,horizontalErrorM,use,measured,observed,twoWay,raw};
  if(use!=='validation')return sample;
  const classic=model(r,false);
  let itm=null;
  try{itm=model(r,true)}catch{/* A single failed ITM path must not discard the notebook. */}
  const predicted={atlas:raw,adjusted:offset===null?null:raw+offset,itm:itm?.[dir]??null};
  const error={},covered={};
  for(const [k,v] of Object.entries(predicted)){
   error[k]=v===null||measured===null?null:measured-v;
   covered[k]=v===null?null:v>=threshold;
  }
  return {...sample,predicted,error,covered,links:{atlas:classic?.twoWay??null,itm:itm?.twoWay??null},
   itmFlags:itm?.flags??null,paired:measured!==null&&Number.isFinite(predicted.itm)};
 });
 const checks=observations.filter(r=>r.use==='validation');
 const readings=checks.filter(r=>r.measured!==null);
 const paired=checks.filter(r=>r.paired);
 const links=checks.filter(r=>r.twoWay!==null&&r.links.atlas!==null&&r.links.itm!==null);
 function scores(name){
  const available=readings.filter(r=>r.predicted[name]!==null);
  return {allCoverage:validationCounts(available.map(r=>[r.covered[name],r.observed])),
   allTwoWay:name==='adjusted'?null:validationCounts(checks.map(r=>[r.links[name],r.twoWay])),
   available:fieldMetrics(available.map(r=>r.error[name])),
   paired:fieldMetrics(paired.map(r=>r.error[name])),
   coverage:validationCounts(paired.map(r=>[r.covered[name],r.observed])),
   twoWay:name==='adjusted'?null:validationCounts(links.map(r=>[r.links[name],r.twoWay]))};
 }
 return {assetSha256Prefixes:validationAssets,source:site.local?'Local · unverified':'Practice · fictional site',site,config,dir,area,
  frequencyHz:dir==='down'?site.output_hz:site.input_hz,threshold,offset,
  fitLocations:fit?.n??0,excluded:excluded.size,checks:checks.length,missing:checks.length-readings.length,
  missingFraction:checks.length?1-readings.length/checks.length:null,paired:paired.length,
  itmUnavailable:checks.filter(r=>r.predicted.itm===null).length,warnings:checks.filter(r=>r.itmFlags).length,
  outcomes:checks.filter(r=>r.twoWay!==null).length,pairedLinks:links.length,
  gps:validationGPS(checks),scores:Object.fromEntries(models.map(name=>[name,scores(name)])),observations};
}
