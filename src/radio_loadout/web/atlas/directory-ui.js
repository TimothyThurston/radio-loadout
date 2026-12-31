// Keep the Explore center independent of the DFW station and field notebook.
let exploreArea=null,areaRequest=0,exploreLimit=100;
const exploreSites=()=>disc.book===discPractice?sites:disc.book.approved;
const explorePoint=()=>exploreArea?.ll||origins[$('origin').value];
const exploreLabel=()=>exploreArea?.label||$('origin').value;
function directorySummary(book){
 return book.name+' · '+book.approved.length+(book.approved.length===1?' site':' sites')+
  ' · '+book.skipped+' excluded by review · '+book.duplicates+(book.duplicates===1?' duplicate combined':' duplicates combined');
}
function siteSources(site){
 return (site.references||[{recordId:site.id,...site}]).map(ref=>
  ref.recordId+' · '+ref.source_ref+' · '+(site.practice||!site.directory?'Fixture date ':'Verified ')+ref.last_verified_on
 ).join('\n');
}
function directoryHeading(){
 const demo=disc.book===discPractice;
 $('directorySource').textContent=demo?'Fictional practice · 5 DFW sites':directorySummary(disc.book);
 $('fixtureTag').textContent=disc.book.practice?'Demo sites':'Directory';
 $('dataNotice').textContent=disc.book.practice?'Synthetic data · Not for on-air use':'Approved in catalog · Verify access and current status';
}
function applyDirectory(book){
 if(disc.book!==book){
  selected=null;savedOnly=false;stars.clear();$('total').textContent='0';
  $('saved').setAttribute('aria-pressed','false');
  exploreLimit=100;
  $('network').checked=false;resetTiles();
 }
 disc.book=book;
}
function showArea(place){
 exploreArea=place;exploreLimit=100;
 $('origin').closest('label').hidden=!!place;
 $('clearArea').hidden=!place;
 $('findArea').textContent=place?'Center · '+place.label:'Find city, ZIP or coordinates';
 ringsCache.clear();
}
function setArea(place){
 showArea(place);$('areaDialog').close();selected=null;render();home();
}
$('findArea').onclick=()=>{
 $('areaResults').replaceChildren();$('areaMessage').textContent='';
 $('areaDialog').showModal();$('areaQuery').focus();$('areaQuery').select();
};
$('clearArea').onclick=()=>setArea(null);
$('closeArea').onclick=()=>$('areaDialog').close();
$('areaDialog').onclose=()=>{areaRequest++};
$('areaQuery').oninput=()=>{areaRequest++;$('areaResults').replaceChildren();$('areaMessage').textContent=''};
$('areaForm').onsubmit=async event=>{
 event.preventDefault();
 const id=++areaRequest,q=$('areaQuery').value.trim();
 $('areaResults').replaceChildren();$('areaMessage').textContent='Searching offline…';
 try{
  const index=await roadLoadPlaces();
  if(id!==areaRequest||!$('areaDialog').open)return;
  const places=roadMatches(index,q).filter(p=>roadValid(p.ll));
  $('areaMessage').textContent=places.length?'Choose a search center.':'No matches. Try a city and state, a ZIP, or decimal coordinates.';
  for(const place of places){
   const button=document.createElement('button');
   button.textContent=place.label;
   button.onclick=()=>setArea(place);
   $('areaResults').append(button);
  }
 }catch{
  if(id===areaRequest)$('areaMessage').textContent='Local place index unavailable. Try again.';
 }
};
$('moreResults').onclick=()=>{exploreLimit+=100;render();home()};
$('changeDirectory').onclick=discOpen;
