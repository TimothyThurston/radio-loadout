// Illustrative peak gain (dBi), full horizontal half-power beamwidth,
// and maximum off-axis loss. A 360 degree pattern is uniform in azimuth.
const antennas={
 compact:['Handheld whip',-4,360,0],
 whip:['Quarter-wave whip',2,360,0],
 vertical:['Vertical',3,360,0],
 collinear:['Collinear vertical',5,360,0],
 panel:['Sector panel',8,90,16],
 yagi:['Yagi',9,60,18],
 longYagi:['Long Yagi',12,38,22],
 omni:['Custom omni',0,360,0],
 beam:['Custom beam',8,75,15]
};
// Loss samples in dB/100 ft at MHz, from the manufacturer sheets in README.
const cableTypes={
 direct:['Direct mount'],
 rg58:['RG-58 · Belden 8259',[[100,5.4],[200,8.1],[400,12.4],[700,17.7]]],
 lmr240:['LMR-240',[[50,1.7],[150,3],[220,3.7],[450,5.3],[900,7.6]]],
 lmr400:['LMR-400',[[50,.9],[150,1.5],[220,1.9],[450,2.7],[900,3.9]]],
 custom:['Custom cable']
};
function cableRate(a,hz){
 if(a.cable==='direct')return 0;
 if(a.cable==='custom')return a.rate;
 const rows=cableTypes[a.cable][1],f=hz/1e6;
 if(f<rows[0][0]||f>rows.at(-1)[0])throw RangeError('Outside cable data');
 for(let i=1;i<rows.length;i++){
  const [f0,y0]=rows[i-1],[f1,y1]=rows[i];
  if(f<=f1)return y0+(y1-y0)*(f-f0)/(f1-f0);
 }
}
const isBeam=a=>a.width<360;
const wrapAz=x=>x>=0?x%360:(x%360+360)%360;
function patternLoss(a,bearing){
 if(!isBeam(a))return 0;
 const delta=wrapAz(bearing-a.az+180)-180;
 return Math.min(a.cap,12*(delta/a.width)**2);
}
function antennaPreset(type,az=0){
 const [,peak,width,cap]=antennas[type];
 return {type,peak,width,cap,az,cable:'direct',length:0,unit:'ft',count:0,each:.1,rate:4};
}
function factoryAntenna(id){
 return antennaPreset(({handheld:'compact',mobile:'whip',base:'collinear'})[id]||'vertical');
}
function lineAt(a,hz){
 const rate=cableRate(a,hz),feet=a.cable==='direct'?0:a.length/(a.unit==='m'?.3048:1);
 const coax=rate*feet/100,connectors=a.count*a.each;
 return {rate,feet,coax,connectors,net:a.peak-coax-connectors};
}
function antennaSystem(site,station,repeater){
 const end=a=>({a,down:lineAt(a,site.output_hz),up:lineAt(a,site.input_hz)});
 return {station:end(station),repeater:end(repeater)};
}
function endpointReport(end,az){
 const pattern=patternLoss(end.a,az);
 return {...end,az,pattern,downNet:end.down.net-pattern,upNet:end.up.net-pattern};
}
function hardwareBudget(sys,up,siteAz,stationAz){
 const {repeater:s,station:t}=sys,k=up?'up':'down';
 return s[k].net+t[k].net-patternLoss(s.a,siteAz)-patternLoss(t.a,stationAz);
}
function antennaCSV(prefix,report){
 const {a,az,pattern,down,up,downNet,upNet}=report;
 const fields={type:a.type,peak_dbi:a.peak,pattern_width_deg:a.width,pattern_cap_db:a.cap,
  aim_deg_true:isBeam(a)?a.az:'',path_deg_true:az,off_axis_loss_db:pattern,
  cable:a.cable,length_ft:down.feet,connectors:a.count,db_per_connection:a.each,
  connector_loss_db:down.connectors,down_db_per_100ft:down.rate,up_db_per_100ft:up.rate,
  down_coax_db:down.coax,up_coax_db:up.coax,down_net_dbi:downNet,up_net_dbi:upNet};
 return Object.fromEntries(Object.entries(fields).map(([k,v])=>[prefix+'_'+k,typeof v==='number'?+v.toFixed(6):v]));
}
