// ATL-006. Every candidate is traced to exactly the same station coordinates.
// The network radius bounds the study area, never an individual link.
const netColors=['#43d6ef','#ffbd48','#ad8bff','#46eca7','#ff8ada','#8aafff','#d2ef64','#ff9857'];
const netGap='#ff405c',netMissing='#8996a5';
function networkCoordinates({x,y,step,size}){
 const mid=(size-1)/2;
 return (i,j)=>[x+step*(i-mid),y+step*(j-mid)];
}
function netFootprint(center,radius,size){
 const {x,y,span}=bounds({latitude:center[0],longitude:center[1]},radius);
 const step=span*2/size;
 const mask=new Uint8Array(size*size);
 let inside=0;
 const xy=networkCoordinates({x,y,step,size});
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const [lat,lon]=coords(...xy(i,j));
  if(distance(center,{latitude:lat,longitude:lon})<=radius){
   mask[j*size+i]=1;inside++;
  }
 }
 return {center,radius,size,x,y,span,step,xy,inside,mask};
}
function networkTrace(model,x,y){
 const path=pathModel(model,x,y);
 if(!path)return null;
 const {dm,um,down,up}=linkReadings(model.p,path);
 const link={dm,um,down,up,mi:path.mi,score:Math.min(dm,um)};
 if(path.itm){
  link.classicScore=Math.min(dm+path.loss-path.classic,um+path.upLoss-path.upClassic);
  link.itmFlags=path.itm.down.flags|path.itm.up.flags;
 }
 return link;
}
function networkLayer(foot,model,rows=foot.size){
 const {size,mask,xy}=foot;
 const scores=new Float64Array(size*rows).fill(NaN);
 function row(j,out=j){
  for(let i=0;i<size;i++){
   const k=j*size+i;
   if(!mask[k])continue;
   const result=networkTrace(model,...xy(i,j));
   if(result)scores[out*size+i]=result.score;
  }
 }
 return {scores,row};
}
// Ties use catalog order. A missing path prevents a definitive network result.
function networkRank(scores,minimum){
 let best=-Infinity,winner=-1,count=0,known=0;
 for(let i=0;i<scores.length;i++){
  const m=scores[i];if(!Number.isFinite(m))continue;
  known++;if(m>=minimum)count++;
  if(m>best){best=m;winner=i}
 }
 const complete=known===scores.length&&known>0;
 return {known,complete,count,best,winner,group:!complete?'unknown':count===0?'gap':count===1?'single':'overlap'};
}
function networkMarker(models,xy,minimum){
 const rows=models.map(({site,model},i)=>({site,i,link:networkTrace(model,...xy)}));
 const rank=networkRank(rows.map(row=>row.link?.score),minimum);
 rows.sort((a,b)=>(b.link?.score??-Infinity)-(a.link?.score??-Infinity)||a.i-b.i);
 return {...rank,rows};
}
function networkCombine(foot,layers,minimum){
 const n=foot.mask.length;
 const count=new Uint8Array(n),winner=new Int8Array(n).fill(-1),best=new Float64Array(n).fill(NaN);
 const totals={gap:0,single:0,overlap:0,unknown:0},wins=layers.map(()=>0),usable=layers.map(()=>0);
 const scores=layers.map(()=>0);
 for(let k=0;k<n;k++){
  if(!foot.mask[k])continue;
  for(let t=0;t<layers.length;t++)scores[t]=layers[t].scores[k];
  const r=networkRank(scores,minimum);
  totals[r.group]++;
  if(!r.complete)continue;
  count[k]=r.count;best[k]=r.best;
  if(!r.count)continue;
  wins[r.winner]++;winner[k]=r.winner;
  for(let t=0;t<layers.length;t++)if(scores[t]>=minimum)usable[t]++;
 }
 return {count,winner,best,totals,wins,usable,minimum,valid:foot.inside-totals.unknown};
}
function networkLegend(mode,list,minimum){
 const key=(color,label)=>({color,label});
 const gap=key(netGap,'Gap'),none=key(netMissing,'Unknown');
 if(mode==='best')return [...list.map((s,i)=>key(netColors[i],s.callsign)),gap,none];
 if(mode==='overlap')return [gap,key('#ffbe4e','1 site'),key('#42dfba','2 sites'),key('#42bcff','3 sites'),key('#b598ff','4+ sites'),none];
 if(mode==='gaps')return [gap,key('#58d3b3','Covered'),none];
 return [gap,key('#ffc558','+'+minimum+' to <+'+(minimum+5)),key('#42e7ba','+'+(minimum+5)+' to <+'+(minimum+10)),key('#58bcff','≥+'+(minimum+10)+' dB'),none];
}
function networkColor(mode,combined,k,n){
 const {best,count,winner,minimum}=combined;
 if(mode==='best')return !Number.isFinite(best[k])?n+1:count[k]?winner[k]:n;
 if(mode==='overlap')return !Number.isFinite(best[k])?5:Math.min(4,count[k]);
 if(mode==='gaps')return !Number.isFinite(best[k])?2:count[k]?1:0;
 const extra=best[k]-minimum;
 return !Number.isFinite(extra)?4:extra<0?0:extra<5?1:extra<10?2:3;
}
function networkLayerKey(foot,site,id,p){
 return JSON.stringify([foot.center,foot.radius,foot.size,site.latitude,site.longitude,site.input_hz,site.output_hz,
  fieldSnapshot(site,id,p),p.itm,p.downAdjust,p.upAdjust]);
}
function netPointCSV(result,xy,models,profile,minimum){
 const ll=coords(...xy).map(v=>v.toFixed(8));
 const records=[['station_lat','station_lon','profile','minimum_db','status','rank','site_id','source','site_lat','site_lon','down_hz','up_hz','distance_mi','down_dbm','up_dbm','down_margin_db','up_margin_db','two_way_margin_db','qualifies','best_qualifying_site','down_offset_db','up_offset_db','applied_setup_json']];
 const config=models[0]?.model.p.itm;
 if(config)records[0].push(...Object.keys(itmColumns(config)),'atlas_margin_db','itm_flags');
 result.rows.forEach(({site:s,i,link:r},index)=>{
  const p=models[i].model.p;
  records.push([...ll,profile,minimum,result.group,r?index+1:'',s.id,s.local?'local':'practice',s.latitude,s.longitude,s.output_hz,s.input_hz,
   ...[r?.mi,r?.down,r?.up,r?.dm,r?.um,r?.score].map(v=>v??''),r?+(r.score>=minimum):'',result.complete?+(i===result.winner&&!!result.count):'',
   p.downAdjust??0,p.upAdjust??0,'"'+JSON.stringify(fieldSnapshot(s,profile,p)).replaceAll('"','""')+'"']);
  if(config)records.at(-1).push(...Object.values(itmColumns(config)),r?.classicScore??'',r?.itmFlags??'');
 });
 return records.map(row=>row.join(',')).join('\r\n');
}
function netGridCSV(foot,combined,sites,layers,profile,config=null){
 const options=config?itmColumns(config):{};
 const {size,mask,xy}=foot,{count,winner,best,minimum}=combined;
 const records=[['latitude','longitude','profile','minimum_db','status','qualifying_sites','best_qualifying_site','best_margin_db',...sites.map(s=>s.id+'_margin_db'),...Object.keys(options)].join(',')];
 for(let k=0;k<mask.length;k++){
  if(!mask[k])continue;
  const known=Number.isFinite(best[k]);
  const status=!known?'unknown':!count[k]?'gap':count[k]===1?'single':'overlap';
  records.push([...coords(...xy(k%size,Math.floor(k/size))).map(x=>x.toFixed(8)),profile,minimum,status,known?count[k]:'',sites[winner[k]]?.id??'',known?best[k]:'',
   ...layers.map(l=>Number.isFinite(l.scores[k])?l.scores[k]:''),...Object.values(options)].join(','));
 }
 return records.join('\r\n');
}
