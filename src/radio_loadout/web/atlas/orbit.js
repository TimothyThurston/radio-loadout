// ATL-022. UTC milliseconds, degrees, kilometres, km/s and Hz.
// Satellite.js supplies SGP4 and the TEME, Earth-fixed and WGS84 transforms.
const atlasOrbit=(()=>{
 const R=Math.PI/180,day=86400000,light=299792.458,omega=7.292115e-5;
 const demo='ATLAS-1 (fictional)\n1 99991U 26001A   26364.00000000  .00000000  00000-0  00000-0 0  0011\n2 99991  51.6400  45.0000 0005000  35.0000  25.0000 15.50000000000016';
 function check(ok,msg){if(!ok)throw Error(msg)}
 function bounded(x,lo,hi,name){
  check((typeof x==='number'||typeof x==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x.trim()))&&
    Number.isFinite(+x)&&+x>=lo&&+x<=hi,'Check '+name+' ('+lo+' to '+hi+').');
  return +x;
 }
 function tle(a,b){
  for(const [i,line] of [a,b].entries()){
   check(line?.length===69&&line.startsWith((i+1)+' ')&&/^[ -~]+$/.test(line),'Use two 69-column TLE lines, including checksums.');
   const sum=Array.from(line.slice(0,68)).reduce((n,c)=>n+(c==='-'?1:Number(c)||0),0);
   check(String(sum%10)===line[68],'Incorrect TLE checksum on line '+(i+1)+'.');
  }
  check(/^\d{5}$/.test(a.slice(2,7))&&a.slice(2,7)===b.slice(2,7),'Use matching five-digit TLE IDs or import GP JSON.');
  check(/^\d{5}\.\d{8}$/.test(a.slice(18,32))&&/^[ +-]\.\d{8}$/.test(a.slice(33,43))&&
   [a.slice(44,52),a.slice(53,61)].every(v=>/^[ +-]\d{5}[+-]\d$/.test(v))&&
   /^\d{7}$/.test(b.slice(26,33)),'Malformed TLE epoch, drag or eccentricity.');
  const yy=+a.slice(18,20),year=yy+(yy<57?2000:1900);
  const days=(Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/day;
  bounded(a.slice(20,32),1,days+.99999999,'UTC day of year');
  for(const [start,end,max] of [[8,16,180],[17,25,360],[34,42,360],[43,51,360],[52,63,18]]){
   const field=b.slice(start,end);
   check((start===52?/^ *\d{1,2}\.\d{8}$/:/^ *\d{1,3}\.\d{4}$/).test(field),'Malformed TLE orbital parameters.');
   bounded(field,start===52 ? .1 : 0,max,'TLE field at column '+(start+1));
  }
  return satellite.twoline2satrec(a,b);
 }
 function omm(row){
  check(row&&typeof row==='object'&&!Array.isArray(row),'Expected a GP JSON object.');
  for(const [k,v] of Object.entries({TIME_SYSTEM:'UTC',CENTER_NAME:'EARTH',REF_FRAME:'TEME',MEAN_ELEMENT_THEORY:'SGP4'})){
   check(row[k]===undefined||row[k]===v,'Only Earth, UTC, TEME and SGP4 elements are supported.');
  }
  const epoch=row.EPOCH;
  check(typeof epoch==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?Z?$/.test(epoch),'Expected a UTC GP epoch.');
  const ms=Date.parse(epoch.replace(/Z$/,'')+'Z');
  check(Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,19)===epoch.slice(0,19)&&ms>=Date.UTC(1957,0)&&ms<Date.UTC(2057,0),'Invalid GP epoch (1957–2056).');
  const fields={NORAD_CAT_ID:[1,999999999],INCLINATION:[0,180],RA_OF_ASC_NODE:[0,360],ECCENTRICITY:[0,.99999999],
   ARG_OF_PERICENTER:[0,360],MEAN_ANOMALY:[0,360],MEAN_MOTION:[.1,18],BSTAR:[-100,100],
   MEAN_MOTION_DOT:[-100,100],MEAN_MOTION_DDOT:[-100,100]};
  const data={EPOCH:epoch};
  for(const [k,range] of Object.entries(fields))data[k]=bounded(row[k],...range,k);
  check(Number.isInteger(data.NORAD_CAT_ID),'Invalid catalog number.');
  return satellite.json2satrec(data);
 }
 function catalog(text){
  check(typeof text==='string'&&text.length<=524288,'Use at most 512 KiB of elements.');
  text=text.trim();
  let entries=[];
  if(/^[\[{]/.test(text)){
   let json;
   try{json=JSON.parse(text)}catch{throw Error('Invalid GP JSON.')}
   entries=(Array.isArray(json)?json:[json]).map(row=>({name:row?.OBJECT_NAME,id:row?.NORAD_CAT_ID,load:()=>omm(row)}));
  }else{
   const lines=text.split(/\r?\n/).filter(l=>l.trim());
   for(let i=0;i<lines.length;){
    const name=lines[i].startsWith('1 ')?'':lines[i++].replace(/^0 /,'');
    const a=lines[i++],b=lines[i++];
    check(a&&b,'Paste a name (optional) and both TLE lines.');
    entries.push({name,id:a.slice(2,7),practice:a===demo.split('\n')[1],load:()=>tle(a,b)});
   }
  }
  check(entries.length>0&&entries.length<=512,'Choose a catalog with 1–512 objects.');
  return entries.map(({name,id,load,practice=false})=>{
   const title=typeof name==='string'&&name.trim()?name.trim().slice(0,60):'Satellite';
   const label=title+' · '+(['number','string'].includes(typeof id)?String(id).slice(0,9):'?');
   return {label,practice,read(){
    const rec=load();
    check(rec.error===0&&rec.no>0&&rec.no<.08&&rec.ecco>=0&&rec.ecco<1&&rec.altp>0&&
     [rec.no,rec.bstar,rec.jdsatepoch,rec.ndot,rec.nddot].every(Number.isFinite),'Invalid, decayed or unsupported orbit.');
    return {label,rec,epoch:Math.round((rec.jdsatepoch-2440587.5)*day),period:2*Math.PI/rec.no*60000};
   }};
  });
 }
 function station(lat,lon,metres){
  const geo={latitude:bounded(lat,-90,90,'latitude')*R,longitude:bounded(lon,-180,180,'longitude')*R,
   height:bounded(metres,-500,9000,'station height in metres')/1000};
  return {geo,pos:satellite.geodeticToEcf(geo)};
 }
 function state(orbit,t){
  const at=new Date(t),g=satellite.gstime(at),pv=satellite.propagate(orbit.rec,at);
  check(pv?.position&&pv.velocity,'SGP4 could not propagate this orbit.');
  const pos=satellite.eciToEcf(pv.position,g),v=satellite.eciToEcf(pv.velocity,g);
  const {latitude,longitude,height}=satellite.eciToGeodetic(pv.position,g);
  check(height>0&&Number.isFinite(latitude+longitude+height+v.x+v.y+v.z),'No valid position at this time.');
  // Rotating the inertial velocity alone misses the observer's Earth rotation.
  const velocity={x:v.x+omega*pos.y,y:v.y-omega*pos.x,z:v.z};
  return {t,pos,velocity,lat:latitude/R,lon:longitude/R,alt:height};
 }
 function look(s,observer){
  const {rangeSat,azimuth,elevation}=satellite.ecfToLookAngles(observer.geo,s.pos);
  const v=s.velocity;
  const rate=((s.pos.x-observer.pos.x)*v.x+(s.pos.y-observer.pos.y)*v.y+(s.pos.z-observer.pos.z)*v.z)/rangeSat;
  check(Number.isFinite(rate+azimuth+elevation),'Invalid viewing geometry.');
  return {...s,az:azimuth/R%360,el:elevation/R,range:rangeSat,rate};
 }
 function tuning(rate,down,up){
  const f=1-rate/light;
  return {rx:Math.round(down*f),tx:Math.round(up/f)};
 }
 function passes(orbit,observer,start,mask){
  const end=start+day,step=30000;
  check(Number.isFinite(start)&&Math.max(Math.abs(start-orbit.epoch),Math.abs(end-orbit.epoch))<=14*day,
   'Keep the full 24-hour window within 14 days of the epoch. Try Epoch or import newer elements.');
  const elevation=t=>look(state(orbit,t),observer).el;
  const samples=[];
  for(let t=start-step;t<=end+step;t+=step)samples.push({t,el:elevation(t)});
  // Refine even sub-mask local maxima so short grazing passes between ticks survive.
  const nodes=[];
  for(let i=1;i<samples.length-1;i++){
   const a=samples[i-1],b=samples[i],c=samples[i+1];
   nodes.push(b);
   if(b.el>=a.el&&b.el>c.el){
    let l=Math.max(start,a.t),r=Math.min(end,c.t);
    while(r-l>100){
     const d=Math.floor((r-l)/3);
     if(elevation(l+d)<elevation(r-d))l+=d;else r-=d;
    }
    const t=Math.round((l+r)/2);
    nodes.push({t,el:elevation(t)});
   }
  }
  nodes.sort((a,b)=>a.t-b.t);
  function crossing(a,b){
   let l=a.t,r=b.t;
   while(r-l>50){
    const mid=Math.floor((l+r)/2);
    if((elevation(mid)>=mask)===(a.el>=mask))l=mid;else r=mid;
   }
   return a.el>=mask?l:r;
  }
  const list=[];
  let pass=null,prev;
  for(const node of nodes){
   if(node.el>=mask){
    if(!pass)pass={rise:prev?crossing(prev,node):start,partialStart:!prev,peak:node};
    if(node.el>pass.peak.el)pass.peak=node;
   }else if(pass){
    list.push({...pass,set:crossing(prev,node),partialEnd:false});pass=null;
   }
   prev=node;
  }
  if(pass)list.push({...pass,set:end,partialEnd:true});
  return list;
 }
 // Solve for the sea-level elevation contour on the ellipsoid along
 // great-circle bearings in geographic coordinates, including near the poles.
 function footprint(s,mask){
  const lat=s.lat*R,lon=s.lon*R,ring=[];
  for(let i=0;i<=180;i++){
   const a=i*2*R;
   let low=0,high=Math.PI/2,p,q;
   for(let j=0;j<20;j++){
    const d=(low+high)/2;
    p=Math.asin(Math.max(-1,Math.min(1,Math.sin(lat)*Math.cos(d)+Math.cos(lat)*Math.sin(d)*Math.cos(a))));
    q=lon+Math.atan2(Math.sin(a)*Math.sin(d)*Math.cos(lat),Math.cos(d)-Math.sin(lat)*Math.sin(p));
    if(satellite.ecfToLookAngles({latitude:p,longitude:q,height:0},s.pos).elevation>=mask*R)low=d;else high=d;
   }
   ring.push([q/R,p/R]);
  }
  return ring;
 }
 return {demo,day,catalog,station,bounded,state,look,tuning,passes,footprint};
})();
