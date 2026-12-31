// ATL-017. Match the browser fix to the same spherical legs used by tripGeometry.
// Keep distance along the route independent of RF sample spacing and map zoom.
const gpsMetersPerMile=1609.344,gpsMaxAge=20000;
function gpsReading(fix,now){
 const {latitude,longitude,accuracy,speed,heading}=fix?.coords||{};
 if(!bounded(latitude,-90,90)||!bounded(longitude,-180,180)||!bounded(accuracy,0,Infinity)||
    !bounded(fix.timestamp,now-gpsMaxAge,now+1000))return null;
 return {latitude,longitude,accuracy,time:fix.timestamp,
  mph:bounded(speed,0,Infinity)?speed*3600/gpsMetersPerMile:null,
  heading:speed!==0&&bounded(heading,0,360)?Math.round(heading)%360:null};
}
function gpsMatch(geo,fix,previous){
 if(fix.accuracy>100)return {state:'inaccurate'};
 let closest=Infinity;
 const candidates=[];
 for(const [i,leg] of geo.legs.entries()){
  const d=distance(leg.from,fix);
  if(d>leg.mi+.2)continue;
  const angle=((bearingAngle(leg.from,fix)??leg.heading)-leg.heading)*rad;
  const along=earth*Math.atan2(Math.sin(d/earth)*Math.cos(angle),Math.cos(d/earth));
  const offset=along<=0?d:along>=leg.mi?distance(geo.vertices[i+1],fix):
   earth*Math.abs(Math.asin(Math.sin(d/earth)*Math.sin(angle)));
  const meters=offset*gpsMetersPerMile;
  if(meters>150)continue;
  // Snap numerical roundoff at vertices, including the exact route end.
  const mile=along<=1e-8?leg.start:along>=leg.mi-1e-8?geo.miles[i+1]:leg.start+along;
  candidates.push({mile,meters});
  closest=Math.min(closest,meters);
 }
 if(!candidates.length)return {state:'off'};
 // At a crossing, use a recent unambiguous approach, otherwise withhold advice.
 const near=candidates.filter(c=>c.meters<=closest+Math.max(5,fix.accuracy));
 let best=near.find(c=>c.meters===closest);
 if(near.some(c=>Math.abs(c.mile-best.mile)>.15)){
  if(!previous||fix.time-previous.time>gpsMaxAge)return {state:'ambiguous'};
  // Allow 0.12 mi for fix uncertainty plus 126 mph between updates.
  const reach=.12+(fix.time-previous.time)*126/3600000;
  const reachable=near.filter(c=>Math.abs(c.mile-previous.mile)<=reach);
  if(!reachable.length)return {state:'ambiguous'};
  best=reachable.reduce((a,b)=>a.meters<=b.meters?a:b);
  if(reachable.some(c=>Math.abs(c.mile-best.mile)>.15))return {state:'ambiguous'};
 }
 return {state:'matched',mile:best.mile,time:fix.time};
}
function gpsPlan(plan,mile){
 const {legs,length}=plan;
 const index=legs.findIndex(leg=>mile<leg.end);
 const current=legs[index<0?legs.length-1:index];
 const ahead=index<0?[]:legs.slice(index+1);
 return {current,remaining:Math.max(0,length-mile),percent:100*mile/length,
  next:ahead.find(l=>l.primary>=0),gap:ahead.find(l=>l.status==='gap'),
  unknown:ahead.find(l=>l.status==='unknown')};
}
