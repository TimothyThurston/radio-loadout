const displayMHz=hz=>(hz/1e6).toFixed(6).replace(/(\.\d{3}\d*?)0+$/,'$1');
const mhz = site => displayMHz(site.output_hz);
const nameOf = site => site.local||site.directory?site.site_name:site.site_name.replace(/^SYNTH DFW /,'DFW ').replace(/\b[A-Z]+\b/g,word=>word==='DFW'?word:word[0]+word.slice(1).toLowerCase());
function distance([lat, lon],site){
 const r = Math.PI/180;
 const a = Math.sin((site.latitude-lat)*r/2)**2
     + Math.cos(lat*r)*Math.cos(site.latitude*r)*Math.sin((site.longitude-lon)*r/2)**2;
 return 2 * 3958.7613 * Math.asin(Math.sqrt(Math.min(1,a)));
}
function results({zip,radius,band,mode,query,savedOnly},saved,records=sites,origin=origins[zip]){
 if(!origin||!Number.isInteger(radius)||radius<1||radius>100)return [];
 return records.filter(s=>s.review_status==='approved'&&(!savedOnly||saved.has(s.id)))
   .filter(s=> (band==='all'||band===s.band)&&(mode==='all'||mode===s.mode))
   .filter(s=>[s.site_name,s.callsign,mhz(s),s.recordId||s.id].some(v=>v.toUpperCase().includes(query.trim().toUpperCase())))
   .map(s=>({...s,mi:distance(origin,s)})).filter(s=>s.mi<=radius+1e-9)
   .sort((a,b)=>a.mi-b.mi||a.id.localeCompare(b.id));
}
function conflict(site,saved,records=sites){
 return records.some(other=>other.id!==site.id&&other.output_hz===site.output_hz&&saved.has(other.id));
}
function tone(t){
 if(!t)return 'None';
 return t.kind==='ctcss'?'CTCSS '+t.frequency_hz.toFixed(1)+' Hz':'DCS '+t.code+' ('+t.polarity+')';
}
function bearingAngle([lat,lon],site){
 const rad=Math.PI/180, a=lat*rad,b=site.latitude*rad,d=(site.longitude-lon)*rad;
 if(lat===site.latitude&&lon===site.longitude)return null;
 const angle=(Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d))/rad+360)%360;
 return angle;
}
function bearing(start,site){
 const angle=bearingAngle(start,site);
 if(angle===null)return 'At origin';
 const compass=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
 return String(Math.round(angle)%360).padStart(3,'0')+'° '+compass[Math.round(angle/22.5)%16];
}
function framing(points,w,h,expanded=false){
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 const narrow=w<540,topPad=w<=760?119:100,bottomPad=expanded?Math.min(158,h*.34):100;
 const leftPad=narrow?38:104,rightPad=narrow?78:100;
 const goal=Math.min((w-leftPad-rightPad)/Math.max(9,right-left),(h-topPad-bottomPad)/Math.max(9,bottom-top),Math.min(w/53,h/43)*3.5);
 const k=Math.max(1,goal);
 return [(left+right)/2+(rightPad-leftPad)/(2*k),(top+bottom)/2+(bottomPad-topPad)/(2*k),k];
}
