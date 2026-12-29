// The dialog owns a draft. Only a validated drive can replace an active plan.
const roadDialog=$('roadDialog'),roadInputs=[$('roadFrom'),$('roadTo')],roadHints=[$('roadInfoA'),$('roadInfoB')];
const roads={ends:[null,null],query:0,active:null,index:null,cache:new Map(),last:new Map()};
const roadExample=n=>roadDecode(roadData[n].ends,roadData[n].response,true);
const roadInfo=(msg,error=false)=>{$('roadStatus').textContent=msg;$('roadStatus').dataset.error=String(error)};
const roadText=p=>p.ll.map(v=>v.toFixed(5)).join(', ');
const roadEmpty=()=>$('roadOptions').replaceChildren();
function roadCancel(){
 roads.query++;roads.active?.abort();roads.active=null;
 $('roadGo').disabled=$('roadFindA').disabled=$('roadFindB').disabled=false;
}
function roadCached(url){
 const hit=roadData.find(d=>roadURL(d.ends)===url);
 return hit?{response:hit.response,bundled:true}:roads.cache.get(url);
}
function roadRefresh(){
 let stored;
 if(roads.ends.every(Boolean)&&roadText(roads.ends[0])!==roadText(roads.ends[1]))stored=roadCached(roadURL(roads.ends));
 $('roadGo').textContent=stored?(stored.bundled?'Analyze included drive':'Analyze recent drive'):'Get driving route online';
}
function roadWrite(i,p){
 roads.ends[i]=p;roadInputs[i].value=p?.label||'';
 roadHints[i].textContent=p?roadText(p):'City, ZIP, coordinates or address';
}
function roadChoose(i,p){
 roadCancel();roadWrite(i,p);roadEmpty();roadRefresh();roadInfo('');
}
function roadShow(i,items,online=false){
 roadEmpty();
 const title=i?'destination':'start';
 if(!items.length){
  roadInfo(online?'No US match found. Add the city and state, or try coordinates.':'No offline match. For an address or landmark, select Search online.',online);return;
 }
 roadInfo('Choose '+title+' · '+(online?'Photon / OpenStreetMap':'Offline results'));
 for(const item of items){
  const b=document.createElement('button'),small=document.createElement('small');
  b.textContent=item.label;small.textContent=roadText(item);b.append(small);
  b.onclick=()=>{roadChoose(i,item);(roads.ends[1-i]?$('roadGo'):roadInputs[1-i]).focus()};
  $('roadOptions').append(b);
 }
}
function roadLoadPlaces(){
 if(!roads.index)roads.index=(async()=>{
  return roadIndex(JSON.parse(new TextDecoder().decode(await atlasPack('places.json.gz'))));
 })().catch(error=>{roads.index=null;throw error});
 return roads.index;
}
async function roadSuggest(i,accept=false){
 roadCancel();roadEmpty();roadInfo('');
 const q=roadInputs[i].value.trim(),token=roads.query;
 roads.ends[i]=null;roadHints[i].textContent='Choose a match';roadRefresh();
 if(q.length<2){roadInfo('Enter at least two characters.');return}
 try{
  const index=await roadLoadPlaces();
  if(token!==roads.query||!roadDialog.open)return;
  const options=roadMatches(index,q);
  const exact=options.filter(p=>p.exact);
  if(exact.length===1){
   roads.ends[i]=exact[0];roadHints[i].textContent=roadText(exact[0]);roadRefresh();
   if(accept){roadWrite(i,exact[0]);roadEmpty();roadInfo('');return}
  }
  roadShow(i,options);
 }catch{roadInfo('Offline search unavailable. Search online or use an included drive.',true)}
}
async function roadFetch(url,what,done){
 const host=new URL(url).origin;
 tripAssert([new URL(roadProvider).origin,new URL(placeProvider).origin].includes(host),'Unsupported service.');
 const now=performance.now(),last=roads.last.get(host);
 if(last!==undefined&&now-last<1100){roadInfo('Please wait a second before requesting again.',true);return}
 roadCancel();roadEmpty();roadInfo(what);
 const token=roads.query,ctrl=roads.active=new AbortController();
 $('roadGo').disabled=$('roadFindA').disabled=$('roadFindB').disabled=true;
 roads.last.set(host,now);
 const timer=setTimeout(()=>ctrl.abort(),20000);
 try{
  const response=await fetch(url,{signal:ctrl.signal,credentials:'omit',redirect:'error',cache:'no-store'});
  if(token!==roads.query)return;
  if(response.status===429){roadInfo('Service limit reached. Please try later or use an included drive.',true);return}
  if(!response.ok&&response.status!==400)throw Error();
  const data=await response.json();
  if(token!==roads.query||!roadDialog.open)return;
  try{done(data)}catch(err){roadInfo(err.message,true)}
 }catch{
  if(token===roads.query)roadInfo((ctrl.signal.aborted?'Request timed out.':'Online service unavailable.')+' Your route is unchanged. Try an included drive or import a track.',true);
 }finally{
  clearTimeout(timer);
  if(token===roads.query)roadCancel();
 }
}
function roadOnline(i){
 try{
  const url=roadPlaceURL(roadInputs[i].value);
  return roadFetch(url,'Searching Photon…',data=>roadShow(i,roadPlaces(data),true));
 }catch(e){roadInfo(e.message,true)}
}
function roadApply(d){
 roadCancel();roadDialog.close();
 replaceTrip(d.geo,d.title,d.bundled?'Included drive':'Driving route',d);
 if(media.matches)$('map').scrollIntoView({block:'start'});
}
async function roadSubmit(){
 if(roads.active)return;
 for(const i of [0,1]){
  if(!roads.ends[i]){
   const resolving=roadSuggest(i,true),token=roads.query;
   await resolving;
   if(roads.query!==token||!roads.ends[i]||!roadDialog.open)return;
  }
 }
 const ends=roads.ends.slice();
 try{
  const url=roadURL(ends),cached=roadCached(url);
  if(cached){roadApply(roadDecode(ends,cached.response,cached.bundled));return}
  await roadFetch(url,'Finding a driving route with OSRM…',data=>{
   const drive=roadDecode(ends,data);
   if(roads.cache.size>=8)roads.cache.delete(roads.cache.keys().next().value);
   roads.cache.set(url,{response:data,bundled:false});roadApply(drive);
  });
 }catch(e){roadInfo(e.message,true)}
}
function roadOpen(reverse=false){
 roadCancel();roadEmpty();roadInfo('');
 const pts=trip.geo.vertices;
 const ends=trip.drive?trip.drive.ends.slice():[pts[0],pts.at(-1)].map(ll=>({label:roadText({ll}),ll}));
 if(reverse)ends.reverse();
 ends.forEach((p,i)=>roadWrite(i,p));roadRefresh();
 roadDialog.showModal();roadInputs[0].focus();roadInputs[0].select?.();
 roadLoadPlaces().catch(()=>{roads.index=null});
}
function roadSummary(){
 const d=trip.drive;
 $('roadSummary').hidden=!d;$('roadCredit').hidden=!d||!trip.active;
 $('tripFlip').textContent=d?'Return trip':'Reverse';
 $('tripEdit').textContent=d?'Edit points':'Edit route';
 $('roadOpen').disabled=!!trip.drawing;
 if(!d)return;
 $('tripDesc').textContent=tripDistance(d.geo.length)+' mi · ~'+roadDuration(d.seconds)+' · Driving';
 $('roadSnap').textContent='Road access points are '+d.offsets[0]+' m and '+d.offsets[1]+' m from the chosen endpoints. ';
}
roadInputs.forEach((input,i)=>{
 input.oninput=()=>roadSuggest(i);
 input.onkeydown=e=>{
  if(e.key==='Enter'){e.preventDefault();if(!roads.ends[i])roadSuggest(i,true);else (roads.ends[1-i]?$('roadGo'):roadInputs[1-i]).focus()}
 };
});
$('roadFindA').onclick=()=>roadOnline(0);$('roadFindB').onclick=()=>roadOnline(1);
$('roadSwap').onclick=()=>{
 const ends=roads.ends.slice().reverse(),texts=roadInputs.map(input=>input.value).reverse();
 roadCancel();roadInfo('');roadEmpty();
 ends.forEach((p,i)=>{roadWrite(i,p);if(!p)roadInputs[i].value=texts[i]});roadRefresh();
};
$('roadGo').onclick=roadSubmit;
$('roadOpen').onclick=()=>roadOpen();
$('roadClose').onclick=()=>{roadCancel();roadDialog.close()};
roadDialog.oncancel=roadCancel;
for(const [i,d] of roadData.entries()){
 const b=document.createElement('button');
 b.textContent=d.ends.map(p=>p.label.split(',')[0]).join(' → ');
 b.onclick=()=>roadApply(roadExample(i));$('roadExamples').append(b);
}
const firstDrive=roadExample(0);
Object.assign(trip,{drive:firstDrive,geo:firstDrive.geo,title:firstDrive.title,source:'Included drive'});
