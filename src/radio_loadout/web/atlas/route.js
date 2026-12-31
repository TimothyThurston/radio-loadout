// ATL-007. Distances are statute miles. Every sample uses the Network point
// prediction, including frequency-specific hardware, terrain and field offsets.
const tripLimit=20000;
function tripAssert(ok,msg){if(!ok)throw Error(msg)}
function tripGeometry(points){
 tripAssert(Array.isArray(points)&&points.length>=2&&points.length<=tripLimit,'Use 2 to 20,000 consecutive route points.');
 const legs=[],vertices=[],miles=[0];let length=0;
 for(const p of points){
  tripAssert(Array.isArray(p)&&bounded(p[0],24,50)&&bounded(p[1],-126,-65),'Use latitude 24 to 50 and longitude −126 to −65.');
  const ll=[p[0],p[1]],prev=vertices.at(-1);
  if(prev){
   const site={latitude:ll[0],longitude:ll[1]},mi=distance(prev,site);
   if(mi<1e-7)continue;
   legs.push({from:prev,heading:bearingAngle(prev,site),mi,start:length});
   length+=mi;miles.push(length);
  }
  vertices.push(ll);
 }
 tripAssert(length>.001&&length<=5000,'Use distinct points and a total distance between 0.001 and 5,000 miles.');
 function at(d){
  if(d<=0)return position(...vertices[0]);
  if(d>=length)return position(...vertices.at(-1));
  let lo=0,hi=legs.length;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(legs[mid].start<=d)lo=mid;else hi=mid}
  const leg=legs[lo];return pointAt(leg.from,leg.heading,d-leg.start);
 }
 return {length,vertices,legs,miles,at};
}
function tripSamples(geometry,spacing){
 tripAssert([.1,.25,.5,1].includes(spacing),'Invalid route sample spacing.');
 const length=geometry.length,n=Math.max(1,Math.ceil(length/spacing)),step=length/n;
 return Array.from({length:n+1},(_,i)=>{
  const mile=i===n?length:i*step;
  return {mile,xy:geometry.at(mile),start:i===0?0:(i-.5)*step,end:i===n?length:(i+.5)*step};
 });
}
function tripTrace(models,sample){
 sample.links=models.map(({model})=>networkTrace(model,...sample.xy));
 return sample;
}
// Maximize total margin × distance minus a cost per switch, on each continuous
// covered stretch. The previous site can never be retained below threshold.
function tripSequence(points,minimum,penalty){
 const n=points[0].links.length;
 let start=0;
 while(start<points.length){
  if(!points[start].count){start++;continue}
  const back=[];let prev,end=start;
  while(end<points.length&&points[end].count){
   const r=points[end],weights=Array(n).fill(-Infinity),parent=new Int8Array(n).fill(-1);
   for(let j=0;j<n;j++){
    const score=r.links[j]?.score??-Infinity;
    if(score<minimum)continue;
    const value=score*(r.end-r.start);
    if(!prev){weights[j]=value;continue}
    for(let k=0;k<n;k++){
     const candidate=prev[k]+value-(j===k?0:penalty);
     if(candidate>weights[j]){weights[j]=candidate;parent[j]=k}
    }
   }
   back.push(parent);prev=weights;end++;
  }
  let chosen=prev.indexOf(Math.max(...prev));
  for(let i=end-1;i>=start;i--){
   points[i].primary=penalty===0?points[i].best:chosen;
   chosen=back[i-start][chosen];
  }
  start=end;
 }
}
function tripPlan(samples,list,minimum,penalty){
 tripAssert(samples.length>=2&&list.length<=8&&bounded(minimum,0,30)&&bounded(penalty,0,50),'Check route analysis settings.');
 const points=samples.map(s=>{
  // Out-of-range sites cannot compete. No eligible site means unknown.
  const rank=networkRank(s.links.map((v,i)=>s.excluded?.[i]&&s.reason!=='no_nearby_site'?-1e9:v?.score),minimum);
  return {...s,group:rank.group,count:rank.complete?rank.count:0,best:rank.complete&&rank.count?rank.winner:-1,primary:-1,backup:-1};
 });
 tripSequence(points,minimum,penalty);
 const channels=list.map((site,index)=>({site,index,primary:0,backup:0,qualifies:0,first:Infinity}));
 const legs=[];let gap=0,unknown=0,covered=0,redundant=0,switches=0;
 for(let i=0;i<points.length;i++){
  const r=points[i],a=r.primary,mi=r.end-r.start;
  if(r.group==='unknown')unknown+=mi;
  else if(a<0)gap+=mi;
  else{
   covered+=mi;channels[a].primary+=mi;
   let candidates=[];
   r.links.forEach((l,j)=>{
    if(l&&l.score>=minimum){
     channels[j].qualifies+=mi;
     if(j!==a)candidates.push(j);
    }
   });
   const separate=j=>list[j].output_hz!==list[a].output_hz;
   candidates.sort((j,k)=>Number(separate(k))-Number(separate(j))||r.links[k].score-r.links[j].score||j-k);
   r.backup=candidates[0]??-1;
   if(r.backup!==-1){
    channels[r.backup].backup+=mi;
    if(separate(r.backup))redundant+=mi;
   }
   for(const j of [a,r.backup])if(j>=0)channels[j].first=Math.min(channels[j].first,r.start);
  }
  const status=a>=0?'covered':r.group;
  let leg=legs.at(-1);
  if(!leg||leg.primary!==a||leg.status!==status){
   const change=!!leg&&leg.primary>=0&&a>=0;
   if(change)switches++;
   leg={start:r.start,first:i,primary:a,status,change,backup:r.backup,worst:Infinity};legs.push(leg);
  }
  leg.last=i;leg.end=r.end;leg.mi=leg.end-leg.start;
  if(leg.backup!==r.backup)leg.backup=-2;
  if(a>=0)leg.worst=Math.min(leg.worst,r.links[a].score);
  r.leg=legs.length-1;
 }
 const gaps=legs.filter(l=>l.status==='gap');
 const used=channels.filter(c=>Number.isFinite(c.first)).sort((a,b)=>a.first-b.first||b.primary-a.primary||a.index-b.index);
 return {points,legs,gaps,used,minimum,penalty,covered,gap,unknown,redundant,switches,length:points.at(-1).end};
}
function tripGeojson(geometry){
 return JSON.stringify({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:geometry.vertices.map(([lat,lon])=>[lon,lat])}});
}
function tripFromJson(text){
 let g=JSON.parse(text);
 if(g?.type==='FeatureCollection'){
  tripAssert(g.features?.length===1,'Import a single continuous LineString.');g=g.features[0];
 }
 if(g?.type==='Feature')g=g.geometry;
 tripAssert(g?.type==='LineString'&&Array.isArray(g.coordinates),'Use one GeoJSON LineString.');
 return tripGeometry(g.coordinates.map(p=>[p?.[1],p?.[0]]));
}
function tripCSV(plan,list,profile,kind){
 const common=['source','profile','minimum_db','switch_cost_db_mi'];
 const settings=[plan.directorySource??(list[0]?.regional?'route-unverified':list[0]?.local?'local-unverified':'fictional-practice'),profile,plan.minimum,plan.penalty];
 if(plan.itm){
  const config=itmColumns(plan.itm);
  common.push(...Object.keys(config));settings.push(...Object.values(config));
 }
 if(plan.directorySource){common.push('radius_mi','channel_limit','method');settings.push(plan.radius,plan.budget,plan.method)}
 if(plan.equipment){
  const {device,requested,budget}=plan.equipment;
  common.push('radio_profile','revision','capacity','held','requested_channels','requested_watts');
  settings.push(device.id,device.revision??'',device.capacity,device.held,budget,requested);
 }
 const call=i=>list[i]?.callsign||'';
 const rows=[],ll=p=>coords(...p.xy).map(x=>x.toFixed(7));
 const mi=x=>x.toFixed(6);
 let header;
 if(kind==='channels'){
  header=['order','site','role','rx_mhz','tx_mhz','mode','input_tone','output_tone','first_mile','primary_mi','backup_mi','qualifying_mi','shared_output','use'];
  if(plan.directorySource)header.push('record_id','catalog_callsign','last_verified_on','source_ref');
  if(plan.equipment)header.push('channel_name','modeled_uplink_watts');
  for(const [i,c] of plan.used.entries()){
   const s=c.site;
   rows.push([i+1,s.callsign,c.primary&&c.backup?'primary+backup':c.primary?'primary':'backup',mhz(s),displayMHz(s.input_hz),s.local?'unknown':s.mode,
    s.local?'unknown':tone(s.input_tone),s.local?'unknown':tone(s.output_tone),mi(c.first),mi(c.primary),mi(c.backup),mi(c.qualifies),
    list.some(t=>t!==s&&t.output_hz===s.output_hz)?'yes':'no',s.local||(s.directory&&!s.practice)?'verify site and access':'fictional - do not program',...(plan.directorySource?[s.recordId,s.rawCall,s.last_verified_on,/^\s*[=+@-]/.test(s.source_ref)?"'"+s.source_ref:s.source_ref]:[])]);
   if(plan.equipment){
    const alias=plan.equipment.names[i];
    rows.at(-1).push(/^[=+@-]/.test(alias)?"'"+alias:alias,plan.equipment.watts[i]);
   }
  }
 }else if(kind==='legs'){
  header=['start_mi','end_mi','length_mi','status','switch','primary','backup','weakest_primary_db','first_sample_lat','first_sample_lon','last_sample_lat','last_sample_lon'];
  for(const l of plan.legs)rows.push([mi(l.start),mi(l.end),mi(l.mi),l.status,+l.change,call(l.primary),l.backup===-2?'varies':call(l.backup),l.primary<0?'':plan.directorySource?l.worst.toFixed(4):l.worst,...ll(plan.points[l.first]),...ll(plan.points[l.last])]);
 }else{
  header=['mile','latitude','longitude','start_mi','end_mi','status','qualifying_sites','strongest','planned','backup',...list.flatMap(s=>[s.callsign+'_down_db',s.callsign+'_up_db'])];
  const regional=!!plan.points[0].excluded;
  if(regional)header.push('ground_m','built_fraction','tree_fraction','unknown_reason',plan.radius?'excluded_over_'+plan.radius+'mi':'excluded_over_250mi');
  for(const r of plan.points)rows.push([mi(r.mile),...ll(r),mi(r.start),mi(r.end),r.group,r.group==='unknown'?'':r.count,call(r.best),call(r.primary),call(r.backup),...r.links.flatMap(v=>[v?.dm??'',v?.um??'']),
   ...(!regional?[]:[Number.isFinite(r.ground)?r.ground.toFixed(1):'',r.land?.built.toFixed(4)??'',r.land?.trees.toFixed(4)??'',r.reason,list.filter((s,i)=>r.excluded[i]).map(s=>s.callsign).join(' ')])]);
 }
 if(plan.itm&&kind==='samples'){
  header.push(...list.flatMap(s=>[s.callsign+'_atlas_margin_db',s.callsign+'_itm_flags']));
  rows.forEach((row,i)=>row.push(...plan.points[i].links.flatMap(v=>[v?.classicScore??'',v?.itmFlags??''])));
 }
 if(plan.dmr){
  const d=plan.dmr;
  common.push('network','talkgroup','radio_rx_dbm','repeater_rx_dbm','fade_db','filter_cc','filter_slot');
  settings.push(d.network,d.talkgroup,d.rx,d.site,d.fade,d.cc<0?'any':d.cc,d.slot||'either');
  header.push('color_code','time_slot');
  if(kind==='samples')header.push('voice_site','voice_quality','down_dbm','up_dbm');
  rows.forEach((row,i)=>{
   const voice=kind==='samples'?dmrPoint(plan.points[i],d.fade):null;
   const site=kind==='channels'?plan.used[i].site:list[voice?voice.index:plan.legs[i].primary];
   row.push(site?.dmr?.color_code??'',site?.dmr?.slot??'');
   if(voice)row.push(site?.callsign??'',voice.grade.name,voice.link?.down??'',voice.link?.up??'');
  });
 }
 return [[...common,...header],...rows.map(r=>[...settings,...r])].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
