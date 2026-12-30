// ATL-019. One directory record represents one declared network/group/slot.
const dmrDefaults={rx:-116,site:-116,fade:6,cc:-1,slot:0};
function dmrAccess(d){
 const int=(v,min,max)=>Number.isInteger(v)&&bounded(v,min,max);
 return !!d&&typeof d==='object'&&!Array.isArray(d)&&
  Object.keys(d).every(k=>['network','talkgroup','color_code','slot'].includes(k))&&
  typeof d.network==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(d.network)&&
  int(d.talkgroup,1,16777214)&&int(d.color_code,0,15)&&int(d.slot,1,2);
}
function dmrSettings(input){
 const {network,talkgroup,cc,slot,rx,site,fade}=input??{};
 tripAssert(dmrAccess({network,talkgroup,color_code:0,slot:1})&&
  [cc,slot,rx,site,fade].every(Number.isInteger)&&bounded(cc,-1,15)&&bounded(slot,0,2)&&
  bounded(rx,-140,-60)&&bounded(site,-140,-60)&&bounded(fade,2,20),
  'Check DMR access, sensitivity (−140 to −60 dBm) and fade range (2 to 20 dB). Use whole numbers.');
 return {network,talkgroup,cc,slot,rx,site,fade};
}
function dmrMatches(s,d){
 const a=s.dmr;
 return !!a&&!!d&&a.network===d.network&&a.talkgroup===d.talkgroup&&
  (d.cc===-1||d.cc===a.color_code)&&(d.slot===0||d.slot===a.slot);
}
function dmrLabel(s){
 const d=s?.dmr;
 return d?'CC '+d.color_code+' · TS '+d.slot+' · TG '+d.talkgroup:'';
}
function dmrParameters(p,settings){
 return {...p,threshold:settings.rx,siteThreshold:settings.site};
}
// Ordinal risk bands around the receiver threshold. No BER or MOS inference.
const dmrGrades=[
 {name:'Clear',color:'#48e0b5'}, {name:'Marginal',color:'#f5d458'},
 {name:'Breakup risk',color:'#ff933c'}, {name:'Below threshold',color:'#ff5475'},
 {name:'Unknown',color:'#8996a5'}
];
function dmrGrade(margin,fade){
 return dmrGrades[!Number.isFinite(margin)?4:margin<0?3:margin<fade/2?2:margin<fade?1:0];
}
function dmrPoint(row,fade){
 let index=row.primary;
 if(index<0&&row.group!=='unknown'){
  let top=-Infinity;
  row.links.forEach((link,i)=>{
   if(!row.excluded?.[i]&&Number.isFinite(link?.score)&&link.score>top){index=i;top=link.score}
  });
 }
 const link=row.links[index];
 return {index,link,grade:dmrGrade(link?.score,fade)};
}
function dmrExample(records){
 const digital=records.map((s,i)=>({
  ...s,id:'dmr-'+(i+1),callsign:'TESTD'+(i+1),site_name:'DMR demo '+(i+1),
  mode:'DMR',input_tone:null,output_tone:null,source_ref:'Atlas synthetic DMR example',
  dmr:{network:'Practice',talkgroup:91,color_code:i%2+1,slot:i%2+1}
 }));
 const extra=digital.slice(0,3).map((s,i)=>({...s,id:s.id+'-local',
  dmr:{...s.dmr,talkgroup:3100,slot:3-s.dmr.slot}}));
 return {schema_version:2,records:[...digital,...extra]};
}
