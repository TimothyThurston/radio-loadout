// ATL-023. Monthly F2 climatology. Geographic degrees, UTC, km and MHz.
// Named model inputs and simplifications are documented in docs/atlas.md.
const atlasHF=(()=>{
 const rad=Math.PI/180,km=6371,perMonth=2*(13*76+9*49),gridOffset=8+12*perMonth*8;
 const bands=[[80,3.65],[40,7.1],[30,10.125],[20,14.2],[17,18.1],[15,21.2],[12,24.94],[10,28.4]];
 const limit=x=>Math.max(-1,Math.min(1,x)),wrap=x=>((x+180)%360+360)%360-180;
 const flux=r=>63.75+.728*r+.00089*r*r;
 const r12=f=>(Math.sqrt(.728**2+4*.00089*(f-63.75))-.728)/.00178;
 function unpack(bytes){
  if(bytes.length!==gridOffset+91*181*4||new TextDecoder().decode(bytes.subarray(0,8))!=='ATLHF001')
   throw Error('Invalid HF coefficient pack.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const coeff=new Float64Array(12*perMonth);
  for(let i=0;i<coeff.length;i++){
   coeff[i]=view.getFloat64(8+i*8,true);
   if(!Number.isFinite(coeff[i]))throw Error('Invalid HF coefficient.');
  }
  function magnetic([lat,lon]){
   const u=(wrap(lon)+180)/2,v=(lat+90)/2,i=Math.floor(u),j=Math.min(89,Math.floor(v));
   const x=u-i,y=v-j;
   function interp(offset){
    const read=(a,b)=>view.getInt16(gridOffset+4*((j+b)*181+i+a)+offset,true);
    return (1-y)*((1-x)*read(0,0)+x*read(1,0))+y*((1-x)*read(0,1)+x*read(1,1));
   }
   const dip=interp(0)*.01*rad,nt=interp(2)*4;
   return {modip:Math.atan2(dip,Math.sqrt(Math.cos(lat*rad))),gyro:nt*.00002799249};
  }
  return {coeff,magnetic};
 }
 // USNO approximate solar coordinates. Equation of time moves the
 // subsolar longitude away from the mean noon meridian.
 function sun(t){
  const d=(t-Date.UTC(2000,0,1,12))/86400000;
  const g=(357.529+.98560028*d)*rad,q=280.459+.98564736*d;
  const l=(q+1.915*Math.sin(g)+.020*Math.sin(2*g))*rad,e=(23.439-.00000036*d)*rad;
  const ra=Math.atan2(Math.cos(e)*Math.sin(l),Math.cos(l))/rad;
  const decl=Math.asin(Math.sin(e)*Math.sin(l))/rad;
  return {decl,lon:wrap(ra-q-360*d),sin:Math.sin(decl*rad),cos:Math.cos(decl*rad)};
 }
 function altitude([lat,lon],s){
  return Math.asin(limit(Math.sin(lat*rad)*s.sin+Math.cos(lat*rad)*s.cos*Math.cos((lon-s.lon)*rad)))/rad;
 }
 // Monthly median E-layer critical frequency, ITU-R P.1239-1 §4.
 function foE(ll,s,f107){
  const [lat,lon]=ll,a=Math.abs(lat),c=Math.cos(lat*rad),chi=90-altitude(ll,s);
  const m=a<32?-1.93+1.92*c:.11-.49*c;
  const b=Math.cos(Math.min(80,Math.abs(lat-s.decl))*rad)**m;
  const p=a<=12?1.31:1.20;
  let d;
  if(chi<90){
   const adjust=chi<=73?0:6.27e-13*(chi-50)**8;
   d=Math.cos((chi-adjust)*rad)**p;
  }else{
   const sunset=-Math.tan(lat*rad)*Math.tan(s.decl*rad);
   const elapsed=sunset>=1?Infinity:((lon-s.lon-Math.acos(limit(sunset))/rad+720)%360)/15;
   d=.072**p*Math.exp(Math.max(-1.4*elapsed,25.2-.28*chi));
  }
  const value=(1+.0094*(f107-66))*b*(a<32?23+116*c:92+35*c)*d;
  return Math.max(value,.004*(1+.021*f107)**2)**.25;
 }
 // CCIR geographical and UTC Fourier expansions, at two solar epochs.
 function layers(pack,ll,month,hour,index){
  const {modip,gyro}=pack.magnetic(ll);
  const time=(hour*15-180)*rad,lat=ll[0]*rad,lon=ll[1]*rad;
  const diurnal=[1];
  for(let j=1;j<=6;j++)diurnal.push(Math.sin(j*time),Math.cos(j*time));
  function map(powers,n,size,offset){
   let k=(month-1)*perMonth+offset,value=0;
   const delta=size*n,w=index/100;
   for(const [j,count] of powers.entries()){
    const factors=j?[Math.cos(j*lon),Math.sin(j*lon)]:[1];
    let magnitude=Math.cos(lat)**j;
    for(let i=0;i<count;i++){
     for(const phase of factors){
      let term=0;
      for(let t=0;t<n;t++,k++)term+=diurnal[t]*((1-w)*pack.coeff[k]+w*pack.coeff[k+delta]);
      value+=magnitude*phase*term;
     }
     magnitude*=Math.sin(modip);
    }
   }
   return value;
  }
  return {fo:map([12,12,9,5,2,1,1,1,1],13,76,0),m:map([7,8,6,3,2,1,1],9,49,1976),gyro};
 }
 function path(a,b){
  for(const p of [a,b]){
   if(p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>90||Math.abs(p[1])>180)
    throw Error('Check latitude (±90°) and longitude (±180°).');
  }
  const target={latitude:b[0],longitude:b[1]};
  const angle=distance(a,target)/3958.7613,bearing=bearingAngle(a,target);
  if(angle*km<50)throw Error('Choose two points at least 50 km apart for skywave planning.');
  if(Math.PI-angle<1e-6)throw Error('Antipodes have no unique short path. Move one endpoint.');
  // Spherical interpolation in Cartesian coordinates stays defined when
  // either endpoint is a geographic pole.
  function vector([lat,lon]){
   return [Math.cos(lat*rad)*Math.cos(lon*rad),Math.cos(lat*rad)*Math.sin(lon*rad),Math.sin(lat*rad)];
  }
  const u=vector(a),v=vector(b);
  function point(f){
   const w=Math.sin((1-f)*angle),z=Math.sin(f*angle);
   const [x,y,h]=u.map((n,j)=>w*n+z*v[j]);
   return [Math.atan2(h,Math.hypot(x,y))/rad,Math.atan2(y,x)/rad];
  }
  return {a,b,point,km:angle*km,bearing};
 }
 // ITU-R P.533-14 equations 2–6, applied separately at each hop midpoint.
 function hopMUF(length,{fo,m,gyro},e){
  if(!(fo>0&&m>1&&e>0))return null;
  const x=Math.max(2,fo/e),height=Math.min(500,1490/m-176);
  const B=m-.124+(m*m-4)*(.0215+.005*Math.sin(7.854/x-1.9635));
  const dmax=Math.min(4000,4780+(12610+2140/x**2-49720/x**4+688900/x**6)*(1/B-.303));
  if(!(height>0&&dmax>0))return null;
  const arc=length/(2*km);
  const takeoff=Math.atan2(Math.cos(arc)-km/(km+height),Math.sin(arc))/rad;
  function C(d){
   const z=1-2*d/dmax;
   return .74-.591*z-.424*z**2-.090*z**3+.088*z**4+.181*z**5+.096*z**6;
  }
  const muf=(1+C(length)/C(3000)*(B-1))*fo+gyro/2*(1-length/dmax);
  if(!Number.isFinite(muf)||muf<=0)return null;
  return {muf,dmax,height,takeoff};
 }
 function predict(pack,route,t,index){
  const date=new Date(t),hour=date.getUTCHours(),month=date.getUTCMonth()+1,s=sun(t);
  const fluxValue=flux(index),result={hour,s,t,hops:[],best:null,muf:null,target:null};
  // Atlas multi-hop approximation: use the fewest equal hops that fit at
  // every midpoint. The weakest one sets the path ceiling.
  for(let n=Math.ceil(route.km/4000);n<=12;n++){
   const hops=[],length=route.km/n;
   for(let i=0;i<n;i++){
    const ll=route.point((i+.5)/n),f=layers(pack,ll,month,hour,index);
    const e=foE(ll,s,fluxValue),hop=hopMUF(length,f,e);
    if(!hop||hop.dmax<length||hop.takeoff<0)break;
    hops.push({...hop,...f,ll,e,alt:altitude(ll,s)});
   }
   if(hops.length!==n)continue;
   const weakest=hops.reduce((a,b)=>a.muf<=b.muf?a:b),muf=weakest.muf,target=.85*muf;
   const best=bands.findLast(([,mhz])=>mhz<=target)??null;
   return {...result,hops,muf,target,best,weakest,length};
  }
  return result;
 }
 function forecast(pack,a,b,day,index){
  if(!Number.isFinite(index)||index<0||index>160)throw Error('Use a smoothed sunspot index from 0 to 160.');
  if(!Number.isFinite(day)||day%86400000||day<Date.UTC(1957,0)||day>=Date.UTC(2100,0))
   throw Error('Choose a UTC date between 1957 and 2099.');
  const route=path(a,b);
  const hours=Array.from({length:24},(_,i)=>predict(pack,route,day+i*3600000,index));
  return {route,hours,index,day};
 }
 function status(row,f){
  if(row.muf===null)return 'unknown';
  if(f>row.muf)return 'above';
  if(f>row.target)return 'edge';
  return f===row.best?.[1]?'pick':'below';
 }
 return {bands,flux,r12,unpack,sun,altitude,foE,layers,path,hopMUF,forecast,status};
})();
