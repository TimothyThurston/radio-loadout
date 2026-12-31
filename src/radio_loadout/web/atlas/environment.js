// ATL-004. The two nibbles are rounded class shares (0..15) in the same
// pixel footprint as the DEM. Neighborhood density is a proxy, not a survey.
const environments={
 mapped:{name:'Mapped DFW',height:null,depth:null},
 open:{name:'Open field',height:0,depth:0},
 suburb:{name:'Suburban',height:10,depth:25},
 urban:{name:'Urban',height:15,depth:10},
 dense:{name:'Downtown',height:20,depth:0},
 woods:{name:'Woodland',height:0,depth:150},
 fixed:{name:'Fixed loss',height:0,depth:0}
};
const entries={outside:'Outdoors',traditional:'Traditional building',efficient:'Thermally efficient',custom:'Custom entry loss'};
const envDefaults={mode:'mapped',entry:'outside',custom:12,treeOverride:false,treeDepth:50,fixed:22};
function coverIndex(x,y){
 const i=Math.round(x*terrainScale+gridX),j=Math.round(y*terrainScale+gridY);
 return i<0||i>=terrainWidth||j<0||j>=terrainWidth?-1:i+j*terrainWidth;
}
function localCover(data,x,y){
 if(data?.neighborhood)return data.neighborhood(x,y);
 const k=coverIndex(x,y);
 if(k<0||!data||data.length!==terrainWidth**2)throw Error('No WorldCover data at this location');
 let b=0,t=0,n=0;
 for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
  const z=k+j*terrainWidth+i;
  if(z<0||z>=data.length||k%terrainWidth+i<0||k%terrainWidth+i>=terrainWidth)continue;
  b+=data[z]>>4;t+=data[z]&15;n++;
 }
 const built=b/(15*n),trees=t/(15*n);
 const inferred=built>=.75?'dense':built>=.45?'urban':built>=.15?'suburb':trees>=.4?'woods':'open';
 return {built,trees,inferred};
}
// P.2108-1 section 3.1, building-type terminal correction using a 27 m street.
function clutterDB(hz,height,roof){
 const gap=roof-height;
 if(gap<=0)return 0;
 const angle=Math.atan(gap/27)/rad;
 return Math.max(0,knife(.342*Math.sqrt(hz/1e9*gap*angle))-6.03);
}
// P.2109-2 median, horizontal incidence, omni reference.
function entryDB(hz,env){
 if(env.entry==='outside')return 0;
 if(env.entry==='custom')return env.custom;
 const log=Math.log10(hz/1e9),efficient=env.entry==='efficient';
 const a=efficient?28.19-3*log+8.48*log*log:12.64+3.72*log+.96*log*log;
 const b=efficient?27.8-2.9*log:9.1-3*log;
 return 10*Math.log10(10**(a/10)+10**(b/10)+10**(-.3));
}
// P.833-10 section 2.1, saturating terminal woodland approximation.
// Linear interpolation of two mixed-forest examples, not a North Texas fit.
function foliageDB(hz,depth){
 const f=hz/1e6;
 if(f<105.9||f>466.475)throw RangeError('Outside vegetation interpolation range');
 const w=(f-105.9)/(466.475-105.9),gamma=.04+.08*w,max=9.4+8.6*w;
 return -max*Math.expm1(-gamma*depth/max);
}
function surroundings(tx,x,y,D,rxTop,ax,ay,bulge){
 const {p,grid,top}=tx,e=p.env;
 const station=localCover(p.cover,x,y),site=tx.siteCover;
 if(!station||!site)return null;
 const fixed=e.mode==='fixed',mapped=e.mode==='mapped';
 const category=mapped?station.inferred:e.mode;
 const stationRoof=environments[category].height;
 const siteRoof=fixed?0:environments[site.inferred].height;
 const span=Math.min(250,D/2);
 // Trace 10 midpoints near each terminal. Ignore samples shadowed by
 // the ground or above the assumed 15 m canopy. Never overlap the ends.
 function trace(fromSite){
  let depth=0;
  for(let j=0;j<10;j++){
   const a=span*(j+.5)/(10*D),t=fromSite?a:1-a,s=t*(1-t);
   const u=tx.x+(x-tx.x)*t+s*ax,v=tx.y+(y-tx.y)*t+s*ay;
   const h=top+(rxTop-top)*t-elevation(grid,u,v)-bulge*s;
   if(!Number.isFinite(h))return NaN;
   if(h>0&&h<15){
    const value=p.cover.cell?p.cover.cell(u,v):p.cover[coverIndex(u,v)];
    if(!Number.isFinite(value))return NaN;
    depth+=(value&15)*span/150;
   }
  }
  return depth;
 }
 const stationDepth=fixed?0:e.treeOverride?Math.min(e.treeDepth,D/2):mapped?trace(false):Math.min(environments[category].depth,D/2);
 const siteDepth=fixed?0:trace(true);
 if(!Number.isFinite(stationDepth+siteDepth))return null;
 return {station,site,category,siteRoof,stationRoof,stationDepth,siteDepth,
  liftSite:Math.max(0,siteRoof-p.tx),liftStation:Math.max(0,stationRoof-p.rx)};
}
function environmentLoss(p,ctx,hz,physicalDif,referenceDif){
 const fixed=p.env.mode==='fixed';
 const siteClutter=clutterDB(hz,p.tx,ctx.siteRoof),stationClutter=clutterDB(hz,p.rx,ctx.stationRoof);
 // Credit the reduced diffraction on the raised reference path, without
 // allowing a clutter assumption to improve the bare-terrain result.
 const credit=Math.min(siteClutter+stationClutter,Math.max(0,physicalDif-referenceDif));
 const stationTrees=fixed?0:foliageDB(hz,ctx.stationDepth);
 const siteTrees=fixed?0:foliageDB(hz,ctx.siteDepth);
 const entry=fixed?0:entryDB(hz,p.env),allowance=fixed?p.env.fixed:0;
 const total=siteClutter+stationClutter-credit+stationTrees+siteTrees+entry+allowance;
 return {siteClutter,stationClutter,credit,stationTrees,siteTrees,entry,allowance,total};
}
function envClass(loss){return loss<5?0:loss<15?1:loss<25?2:loss<35?3:4}
function envKey(e){
 return e.mode==='fixed'?'fixed/'+e.fixed:[e.mode,e.entry,e.custom,e.treeOverride,e.treeDepth].join('/');
}
function envExport(r,e){
 const c=r.context,out={environment:e.mode,station_surroundings:c.category,site_surroundings:c.site.inferred,
 station_built_fraction:c.station.built,station_tree_fraction:c.station.trees,
 site_built_fraction:c.site.built,site_tree_fraction:c.site.trees,
 station_clutter_height_m:c.stationRoof,site_clutter_height_m:c.siteRoof,
 station_tree_depth_m:c.stationDepth,site_tree_depth_m:c.siteDepth,
 station_depth_override:e.mode!=='fixed'&&e.treeOverride?1:0,
 station_entry:e.mode==='fixed'?'disabled':e.entry,land_cover:'WorldCover_2021_v200'};
 for(const [prefix,d] of [['down',r.envDown],['up',r.envUp]]){
  for(const [k,v] of Object.entries(d))out[prefix+'_env_'+k+'_db']=v;
 }
 for(const key in out)if(typeof out[key]==='number')out[key]=+out[key].toFixed(6);
 return out;
}
