// ATL-008 · Input coordinates are latitude first. Both service APIs return longitude first.
const roadProvider='https://router.project-osrm.org/route/v1/driving/';
const placeProvider='https://photon.komoot.io/api/';
const roadValid=p=>Array.isArray(p)&&bounded(p[0],24,50)&&bounded(p[1],-126,-65);
const roadKey=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['.]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function roadIndex(rows){
 return rows.map(([name,state,lat,lon])=>({
  label:state?name+', '+state:name+' ZIP area',ll:[lat,lon],
  key:roadKey(name+' '+state),name:roadKey(name),state
 }));
}
function roadMatches(index,query){
 const raw=query.trim();
 const pair=raw.match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/);
 if(pair){
  const ll=pair.slice(1).map(Number);
  return roadValid(ll)?[{label:ll.join(', '),ll,exact:true}]:[];
 }
 const key=roadKey(raw).replace(/ texas$/,' tx').replace(/^ft /,'fort ');
 if(key.length<2)return [];
 const buckets=Array.from({length:8},()=>[]);
 for(const p of index){
  const exact=key===p.key||key===p.name;
  const rank=key===p.key?0:exact?1:p.key.startsWith(key)?2:p.name.includes(' '+key)?3:-1;
  if(rank<0)continue;
  const group=buckets[rank*2+(p.state==='TX'?0:1)];
  if(group.length<8)group.push({label:p.label,ll:p.ll,exact});
 }
 return buckets.flat().slice(0,8);
}
function roadPlaceURL(text){
 const q=text.trim();
 tripAssert(q.length>=3&&q.length<=180,'Enter at least three characters and include a city or state.');
 return placeProvider+'?q='+encodeURIComponent(q)+'&limit=6&lang=en&bbox=-126,24,-65,50';
}
function roadPlaces(response){
 tripAssert(Array.isArray(response?.features),'The search service returned an unreadable response.');
 const out=[];
 for(const f of response.features.slice(0,12)){
  const p=f?.properties,c=f?.geometry?.coordinates;
  if(typeof p?.countrycode!=='string'||p.countrycode.toUpperCase()!=='US'||f.geometry?.type!=='Point'||!Array.isArray(c))continue;
  const ll=[c[1],c[0]];
  if(!roadValid(ll))continue;
  const clean=x=>typeof x==='string'?x.trim().slice(0,90):'';
  const street=[clean(p.housenumber),clean(p.street)].filter(Boolean).join(' ');
  const parts=[clean(p.name),street,clean(p.city)||clean(p.county),clean(p.state),clean(p.postcode)];
  if(!parts[0]&&!street&&!parts[2])continue;
  const label=[...new Set(parts.filter(Boolean))].join(', ').slice(0,180);
  out.push({label,ll});
 }
 return out;
}
function roadURL(ends){
 tripAssert(ends.length===2&&ends.every(p=>roadValid(p?.ll)),'Choose both endpoints in the contiguous US map region.');
 const coords=ends.map(({ll:[a,b]})=>b.toFixed(6)+','+a.toFixed(6));
 tripAssert(coords[0]!==coords[1],'Choose two different locations.');
 return roadProvider+coords.join(';')+'?overview=full&geometries=geojson&steps=false&alternatives=false&radiuses=1000;1000';
}
function roadDecode(ends,data,bundled=false){
 roadURL(ends);
 if(data?.code==='NoRoute'||data?.code==='NoSegment')throw Error('No drive found. Choose points closer to a connected road.');
 const route=data?.routes?.[0],w=data?.waypoints;
 tripAssert(data?.code==='Ok'&&route?.geometry?.type==='LineString'&&Array.isArray(route.geometry.coordinates)&&Array.isArray(w)&&w.length===2&&bounded(route.distance,1,8200000)&&bounded(route.duration,0,1e7),'The route service returned incomplete data.');
 const coords=route.geometry.coordinates;
 tripAssert(coords.length<=tripLimit,'This drive exceeds 20,000 track points. Try a shorter section.');
 const geo=tripGeometry(coords.map(c=>[c?.[1],c?.[0]]));
 const offsets=ends.map(({ll},i)=>{
  const [latitude,longitude]=i?geo.vertices.at(-1):geo.vertices[0];
  const offset=distance(ll,{latitude,longitude})*1609.344;
  const loc=w[i]?.location;
  tripAssert(bounded(w[i]?.distance,0,1001)&&offset<=1005&&Array.isArray(loc)&&roadValid([loc[1],loc[0]])&&distance([loc[1],loc[0]],{latitude,longitude})*1609.344<10,'A road endpoint is too far from the requested position. Choose another point.');
  return Math.round(offset);
 });
 tripAssert(Math.abs(geo.length*1609.344-route.distance)<Math.max(50,.05*route.distance),'Route distance disagrees with the road geometry. Try a different destination.');
 return {ends,geo,offsets,seconds:route.duration,metres:route.distance,bundled,title:ends.map(p=>p.label).join(' → ')};
}
function roadDuration(seconds){
 const n=Math.max(1,Math.round(seconds/60));
 return (n>=60?Math.floor(n/60)+' hr ':'')+(n%60)+' min';
}
function roadExport(drive){
 const feature=JSON.parse(tripGeojson(drive.geo));
 feature.properties={source:'OSRM · © OpenStreetMap contributors (ODbL)',attribution:'https://www.openstreetmap.org/copyright',duration_s:drive.seconds,distance_m:drive.metres};
 return JSON.stringify(feature);
}
