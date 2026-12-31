// Distances and heights are in metres unless a name includes another unit.
const metrePerMile=1609.344, terrainWidth=2560, terrainScale=zScale(11);
const gridX=ref[0]*524288-467*256-.5,gridY=ref[1]*524288-822*256-.5;
// tx and rx retain the original downlink naming for the two antenna heights.
const stationProfiles={
 handheld:{stationWatts:5,rx:1.5,rxGain:-4,threshold:-108},
 mobile:{stationWatts:50,rx:1.8,rxGain:2,threshold:-110},
 base:{stationWatts:50,rx:10,rxGain:5,threshold:-112}
};
const repeaterDefaults={watts:20,tx:45,siteGain:3,siteThreshold:-110,extra:22};
const radioDefaults={...repeaterDefaults,...stationProfiles.handheld};
const twoWayNames=['Strong two-way','Marginal two-way','Receive only','Transmit only','Neither'];
function twoWayClass(down,up){
 if(down>=0&&up>=0)return Math.min(down,up)>=10?0:1;
 return down>=0?2:up>=0?3:4;
}
function marginClass(m){return m>=10?0:m>=0?1:2}
function clearanceClass(zone){return zone>=.6?0:zone>0?1:2}
function linkReadings(p,r){
 const down=budget(p,false,r.siteAz,r.stationAz)-r.loss-(r.envDown?.total??0),up=budget(p,true,r.siteAz,r.stationAz)-r.upLoss-(r.envUp?.total??0);
 const dm=down-p.threshold,um=up-p.siteThreshold;
 return {down,up,dm,um,kind:twoWayClass(dm,um)};
}
function cellClass(g,i,mode,p){
 if(!Number.isFinite(g.loss[i])||!Number.isFinite(g.upLoss[i]))return -1;
 if(mode==='environment')return envClass(g.envDown[i]);
 if(mode==='zone')return clearanceClass(Math.min(g.zone[i],g.upZone[i]));
 const siteAz=g.siteAz?.[i],stationAz=g.stationAz?.[i];
 const dm=budget(p,false,siteAz,stationAz)-g.loss[i]-(g.envDown?.[i]??0)-p.threshold;
 const um=budget(p,true,siteAz,stationAz)-g.upLoss[i]-(g.envUp?.[i]??0)-p.siteThreshold;
 return mode==='down'?marginClass(dm):mode==='up'?marginClass(um):twoWayClass(dm,um);
}
function makeDEM(bytes){
 if(bytes.length!==terrainWidth**2+5120)throw Error('Incomplete terrain grid');
 const a=new Int16Array(terrainWidth**2);
 for(let y=0;y<terrainWidth;y++){
  let h=bytes[a.length+y*2]+256*bytes[a.length+y*2+1];
  for(let j=y*terrainWidth;j<(y+1)*terrainWidth;j++){
   h+=((bytes[j]<<24)>>24);
   if(h<1||h>1000)throw Error('Invalid terrain grid');
   a[j]=h;
  }
 }
 return a;
}
function elevation(grid,x,y){
 return grid.height?grid.height(x,y):demElevation(grid,x,y);
}
function demElevation(grid,x,y){
 const u=x*terrainScale+gridX,v=y*terrainScale+gridY;
 if(u<0||u>=terrainWidth-1||v<0||v>=terrainWidth-1)return NaN;
 const i=u|0,j=v|0,s=u-i,t=v-j,k=j*terrainWidth+i;
 return (grid[k]*(1-s)+grid[k+1]*s)*(1-t)+(grid[k+terrainWidth]*(1-s)+grid[k+terrainWidth+1]*s)*t;
}
function knife(v){
 return v<=-.78?0:6.9+20*Math.asinh(v-.1)/Math.LN10;
}
function fspl(m,hz){return 20*Math.log10(4*Math.PI*m*hz/299792458)}
function budget(p,up=false,siteAz,stationAz){
 const gain=p.system?hardwareBudget(p.system,up,siteAz,stationAz):p.siteGain+p.rxGain;
 return 30+10*Math.log10(up?p.stationWatts:p.watts)+gain-(p.env?0:p.extra)+((up?p.upAdjust:p.downAdjust)??0);
}
function txModel(site,grid,p){
 const ll=[site.latitude,site.longitude],[x,y]=position(...ll);
 if(![site.input_hz,site.output_hz].every(hz=>Number.isSafeInteger(hz)&&hz>0))throw Error('Both link frequencies are required');
 return {x,y,ll,grid,p,siteCover:p.env?localCover(p.cover,x,y):null,hz:site.output_hz,upHz:site.input_hz,lambda:299792458/site.output_hz,top:elevation(grid,x,y)+p.tx};
}
// Approximate the short great-circle arc by a quadratic through its spherical midpoint.
// Select the sample with the largest normalized obstruction for single-edge loss.
function pathModel(tx,x,y,profile=false){
 const {grid,p,ll,hz,lambda,top}=tx;
 const [latitude,longitude]=coords(x,y),target={latitude,longitude};
 const mi=distance(ll,target),D=mi*metrePerMile;
 const regional=!!grid.height;
 const rxTop=elevation(grid,x,y)+p.rx;
 if(!Number.isFinite(rxTop+top)||D<64)return null;
 const siteAz=bearingAngle(ll,target);
 const stationAz=bearingAngle([latitude,longitude],{latitude:ll[0],longitude:ll[1]});
 const [mx,my]=pointAt(ll,siteAz,mi/2);
 const dx=x-tx.x,dy=y-tx.y,ax=4*(mx-(tx.x+x)/2),ay=4*(my-(tx.y+y)/2);
 const n=Math.max(2,Math.ceil(D/100)),bulge=D*D/(2*(4/3)*6371000);
 // ITM consumes bare terrain, never the 4/3-Earth profile or antenna heights.
 const heights=p.itm?itmRuntime?.samples:null;
 if(p.itm){
  if(!heights||D<1000||n>=heights.length)return null;
  heights[0]=top-p.tx;heights[n]=rxTop-p.rx;
 }
 const points=profile?[]:null;
 const context=p.env?surroundings(tx,x,y,D,rxTop,ax,ay,bulge):null;
 if(p.env&&!context)return null;
 const lifted=context&&(context.liftSite>0||context.liftStation>0);
 let worst=-Infinity,refWorst=-Infinity,clear=Infinity,edge=0;
 if(profile)points.push({d:0,h:top-p.tx,line:top,r:0,b:0});
 for(let i=1;i<n;i++){
  const t=i/n,s=t*(1-t),b=bulge*s;
  const u=tx.x+t*dx+s*ax,vY=tx.y+t*dy+s*ay;
  const h=regional?grid.height(u,vY):demElevation(grid,u,vY);
  if(!Number.isFinite(h))return null;
  if(heights)heights[i]=h;
  const line=top+(rxTop-top)*t,r=Math.sqrt(lambda*D*s),gap=line-h-b;
  const v=-Math.SQRT2*gap/r;
  if(lifted)refWorst=Math.max(refWorst,-Math.SQRT2*(gap+context.liftSite*(1-t)+context.liftStation*t)/r);
  if(v>worst){worst=v;edge=i}
  if(gap<clear)clear=gap;
  if(profile)points.push({d:t*D,h,line,r,b});
 }
 if(profile)points.push({d:D,h:rxTop-p.rx,line:rxTop,r:0,b:0});
 const free=fspl(D,hz),dif=knife(worst),loss=free+dif;
 // Reverse the same physical path. The Fresnel radius scales with 1/sqrt(f)
 // at every sample, so the maximizing edge is invariant under reversal.
 const ratio=Math.sqrt(tx.upHz/hz),zone=-worst/Math.SQRT2;
 const upFree=fspl(D,tx.upHz),upDif=knife(worst*ratio),upLoss=upFree+upDif;
 const envDown=context?environmentLoss(p,context,hz,dif,lifted?knife(refWorst):dif):null;
 const envUp=context?environmentLoss(p,context,tx.upHz,upDif,lifted?knife(refWorst*ratio):upDif):null;
 const result={mi,context,envDown,envUp,siteAz,stationAz,free,dif,loss,clear,edge,points,obscured:clear<=0,zone,rxTop,
         upFree,upDif,upLoss,upZone:zone*ratio,upRadiusScale:1/ratio};
 if(heights){
  const itm=itmRuntime.pair(n,D,p,hz,tx.upHz);
  if(!itm)return null;
  // ITM already includes free space and terrain. Keep the original terms for
  // comparison and the common Atlas environmental calculation only.
  Object.assign(result,{itm,classic:loss,upClassic:upLoss,loss:itm.down.loss,upLoss:itm.up.loss});
 }
 return result;
}
function bounds(site,radius){
 const [x,y]=position(site.latitude,site.longitude);
 const span=radius*Math.cos(32.76*rad)/Math.cos(site.latitude*rad)*1.012;
 return {x,y,span};
}
function rfGrid(tx,radius,size=301,rows=size){
 const {x,y,span}=bounds({latitude:tx.ll[0],longitude:tx.ll[1]},radius);
 const loss=new Float32Array(size*rows).fill(NaN),zone=new Float32Array(size*rows);
 const upLoss=new Float32Array(size*rows).fill(NaN),upZone=new Float32Array(size*rows);
 const siteAz=new Float32Array(size*rows),stationAz=new Float32Array(size*rows);
 const envDown=new Float32Array(size*rows),envUp=new Float32Array(size*rows);
 const step=2*span/size,mid=(size-1)/2;
 function row(j,out=j){
  for(let i=0;i<size;i++){
   const dx=i-mid,dy=j-mid;
   if(dx*dx+dy*dy>size*size/4)continue;
   const result=pathModel(tx,x+step*dx,y+step*dy);
   if(!result||result.mi>radius)continue;
   envDown[i+out*size]=result.envDown?.total??0;
   envUp[i+out*size]=result.envUp?.total??0;
   siteAz[i+out*size]=result.siteAz;
   stationAz[i+out*size]=result.stationAz;
   loss[i+out*size]=result.loss;
   zone[i+out*size]=result.zone;
   upLoss[i+out*size]=result.upLoss;
   upZone[i+out*size]=result.upZone;
  }
 }
 return {x,y,span,size,loss,zone,upLoss,upZone,siteAz,stationAz,envDown,envUp,row};
}
