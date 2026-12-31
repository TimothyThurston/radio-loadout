const stars=new Set();
let band='all',savedOnly=false,selected=null,shown=[];
const icon=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const siteMode=s=>s.mode+(s.dmr?' · TG '+s.dmr.talkgroup:'');
const tiny=s=>s.callsign+' · '+siteMode(s);
const mi=s=>s.mi.toFixed(1)+' mi';
const media=matchMedia('(max-width:780px)');
const selectBand=value=>{
 band=value;
 for(const b of $('bands').children)b.setAttribute('aria-pressed',b.dataset.band===value);
};
function reset(){
 exploreLimit=100;
 selectBand('all');$('mode').value='all';$('query').value='';$('radius').value='50';
}
function highlight(id){
 for(const el of document.querySelectorAll('[data-site]'))el.classList.toggle('highlight',el.dataset.site===id);
}
function toggle(id){
 const detailOpen=!!selected;
 if(stars.has(id))stars.delete(id);else stars.add(id);
 render();if(view.auto)home();
 const focus=detailOpen&&selected?$('detail').querySelector('.saveAction'):$('star-'+id)||$('saved');
 focus.focus({preventScroll:true});
}
function back(){
 const id=selected?.id;selected=null;render();
 if(id)$('row-'+id)?.focus();
}
function inspect(site){
 selected=site;drawDetail();paint();
 reveal(site);
 if(expanded){$('openSite').focus({preventScroll:true});return}
 $('detail').querySelector('.back').focus({preventScroll:true});
 if(media.matches)$('map').scrollIntoView({block:'start'});
}
function drawDetail(){
 const s=selected,detail=$('detail');
 $('directory').hidden=!!s;detail.hidden=!s;highlight(s?.id);
 if(!s)return;
 const saved=stars.has(s.id);
 detail.innerHTML='<button class="back">Back to '+(savedOnly?'saved':'results')+'</button>'+
 '<div class="detailHead band'+s.band+'"><div class="medal">'+icon('mast')+'</div><div><h2></h2><div class="sub">'+tiny(s)+' · '+mi(s)+' from <span class="centerName"></span></div></div></div>'+
 '<button class="saveAction" aria-pressed="'+saved+'">'+icon('star')+(saved?'Remove from saved':'Save repeater')+'</button>'+
 (s.sharedOutput||conflict(s,stars,exploreSites())?'<p class="warning">Another site shares '+mhz(s)+' MHz. Compare both before choosing a channel.</p>':'')+
 '<dl>'+[['Output · listen',mhz(s)+' MHz'],['Input',displayMHz(s.input_hz)+' MHz'],['Offset',((s.input_hz>s.output_hz)?'+':'')+displayMHz(s.input_hz-s.output_hz)+' MHz'],['Bearing from center',bearing(explorePoint(),s)],['Band',s.band==='2m'?'2 m':'70 cm'],...(s.dmr?[['Network',s.dmr.network],['DMR access',dmrLabel(s)]]:[['Input tone',tone(s.input_tone)],['Output tone',tone(s.output_tone)]]),['Site',s.latitude.toFixed(4)+'°, '+s.longitude.toFixed(4)+'°']].map(([key,val])=>'<dt>'+key+'</dt><dd>'+val+'</dd>').join('')+'</dl><p class="small"></p>';
 detail.querySelector('h2').textContent=nameOf(s);
 detail.querySelector('.centerName').textContent=exploreLabel();
 detail.querySelector('p.small').textContent=siteSources(s);
 const zoomBtn=document.createElement('button');zoomBtn.className='demo';zoomBtn.textContent='Zoom to site';
 zoomBtn.onclick=()=>{$('streetZoom').click();if(media.matches)$('map').scrollIntoView({block:'start'})};
 const coverage=document.createElement('button');coverage.className='demo';coverage.textContent='Model RF coverage';coverage.onclick=()=>startRF(s.id);
 if(s.directory){
  coverage.textContent='Plan a route with this directory';
  coverage.onclick=()=>{
   if(s.dmr){
    $('tripStyle').value='voice';
    const {rx,site,fade}=disc.dmr||dmrDefaults;
    Object.assign(disc,{on:true,mode:'DMR',band:'all',dmr:{...dmrDefaults,rx,site,fade,
     network:s.dmr.network,talkgroup:s.dmr.talkgroup}});
   }else if(disc.mode==='DMR')Object.assign(disc,{mode:'all',dmr:null});
   startNetwork(true);
  };
 }
 const send=document.createElement('button');send.id='sendSite';send.className='sendAtlas';send.textContent='Send repeater to Builder';
 if(s.dmr){send.disabled=true;send.textContent='DMR · Planning only'}
 detail.querySelector('.saveAction').after(send,coverage,zoomBtn);
 detail.querySelector('.back').onclick=back;detail.querySelector('.saveAction').onclick=()=>toggle(s.id);
 detail.scrollTop=0;
}
function render(){
 $('sendSaved').hidden=!stars.size;
 $('sendSaved').textContent='Send all saved to Builder ('+stars.size+')';
 $('total').textContent=stars.size;$('saved').setAttribute('aria-pressed',savedOnly);
 $('directory').querySelector('h1').textContent=savedOnly?'Saved repeaters':'Explore repeaters';
 directoryHeading();
 const records=exploreSites();
 $('sendSaved').disabled=records.some(s=>s.dmr&&stars.has(s.id));
 if($('sendSaved').disabled)$('sendSaved').textContent='Saved set contains DMR · Planning only';
 const matches=results({zip:$('origin').value,radius:Number($('radius').value),query:$('query').value,mode:$('mode').value,band,savedOnly},stars,records,explorePoint());
 shown=matches.slice(0,exploreLimit);
 $('moreResults').hidden=matches.length<=shown.length;
 if(selected)selected=shown.find(s=>s.id===selected.id)||null;
 $('count').textContent=(shown.length<matches.length?shown.length+' of ':'')+matches.length+(matches.length===1?' repeater':' repeaters')+' · Nearest first';
 const list=$('list'),pins=$('pins');
 pins.innerHTML='<div class="origin" id="dot"><span class="originText"></span></div>';
 list.replaceChildren();
 if(!shown.length)list.innerHTML='<p class="empty">'+(savedOnly&&!stars.size?'No saved sites yet. Turn off Saved and select a star to keep a site here.':'No matches. Try a wider radius or reset your filters.')+'</p>';
 const savedOutputs=new Set();
 const shared=savedOnly&&records.find(s=>{
  if(!stars.has(s.id))return false;
  if(savedOutputs.has(s.output_hz))return true;
  savedOutputs.add(s.output_hz);
  return false;
 });
 if(savedOnly&&shared)list.innerHTML+='<p class="warning">Two saved sites share '+mhz(shared)+' MHz. Compare their modes and tones.</p>';
 for(const s of shown){
   const row=document.createElement('div'),saved=stars.has(s.id);
   const title=nameOf(s),label=title+', '+s.callsign+', '+mhz(s)+' MHz, '+s.mode+', '+mi(s);
   row.className='row band'+s.band;row.dataset.site=s.id;
   row.innerHTML='<button id="row-'+s.id+'" class="rowMain"><span class="medal">'+icon('mast')+'</span><span><strong></strong><small>'+tiny(s)+'</small></span><span class="freq"><b>'+mhz(s)+'</b><small>'+mi(s)+'</small></span></button><button class="star" id="star-'+s.id+'" aria-pressed="'+saved+'">'+icon('star')+'</button>';
   row.querySelector('strong').textContent=title;
   row.lastElementChild.setAttribute('aria-label','Save '+title);
   if(s.sharedOutput){
    const badge=document.createElement('span');badge.className='shared';badge.textContent='Shared output';
    row.querySelector('strong').parentElement.append(badge);
   }
   row.firstElementChild.onclick=()=>inspect(s);row.lastElementChild.onclick=()=>toggle(s.id);list.append(row);
   const pin=document.createElement('button');
   pin.className='pin band'+s.band+(saved?' saved':'');pin.dataset.site=s.id;pin.coords=[s.latitude,s.longitude];
   pin.site=s;pin.innerHTML='<span class="mapFreq"></span>'+icon('mast');
   pin.setAttribute('aria-label',pinName(s,title+' · '+siteMode(s)+' · '+mi(s)));pin.title=label;
   pin.onclick=()=>inspect(s);
   pin.onfocus=()=>{if(pin.matches(':focus-visible'))reveal(s)};
   pins.append(pin);
   for(const node of [row,pin]){
     node.onmouseenter=()=>highlight(s.id);node.onmouseleave=()=>highlight(selected?.id);
   }
 }
 drawDetail();paint();
}
$('saved').onclick=()=>{if(rf.on)leaveRF();selected=null;savedOnly=!savedOnly;reset();render();home();if(media.matches)$('directory').scrollIntoView({block:'nearest'})};
$('reset').onclick=()=>{reset();render();home()};
$('query').oninput=()=>{exploreLimit=100;render();if(view.auto)home()};
for(const key of ['origin','radius','mode'])$(key).onchange=()=>{exploreLimit=100;render();home()};
for(const b of $('bands').children)b.onclick=()=>{selectBand(b.dataset.band);exploreLimit=100;render();if(view.auto)home()};
$('about').onclick=()=>$('info').showModal();$('closeInfo').onclick=()=>$('info').close();
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||$('emDialog').open||$('hfDialog').open||$('satDialog').open||$('terrainDialog').open||$('itmDialog').open||$('offlineDialog').open||$('projectDialog').open||$('areaDialog').open||$('info').open||$('equipmentDialog').open||$('discoverDialog').open||$('regionDialog').open||$('roadDialog').open||$('tripGuide').open||$('tripEditor').open||$('netDialog').open||$('netMethod').open||$('fieldDialog').open||$('envDialog').open||$('gearDialog').open||$('method').open)return;
 if(!$('layerPanel').hidden)layers(false,true);
 else if(expanded)expandMap(false);
 else if(trip.active&&trip.drawing)$('tripDiscard').click();else if(rf.on)leaveRF();else if(selected)back()});
selectBand('all');rf.site=sites.find(s=>s.id==='dfw-north');startNetwork(true);new ResizeObserver(()=>view.auto?home():paint()).observe(surface);
