// Exercise details stay in this tab. Only an explicit file export persists them.
(()=>{
 const dialog=$('emDialog'),results=$('emResults'),paper=$('emPaper');
 const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
 };
 const option=(text,value)=>new Option(text,value);
 const states={dual:'With backup',single:'Primary only',gap:'Coverage gap',unknown:'Unknown'};
 const mapPoint=()=>coords(...rf.rx).map(n=>Number(n.toFixed(6)));
 let locations=[],index=0,models=[],scores=new Map(),dirty=false;
 const catalog=()=>models.map(m=>m.site);
 const point=(name,role,[lat,lon])=>({name,role,lat,lon});
 const channels=[0,1].map(i=>{
  const wrap=node('div',undefined,'emChannel');
  const fields=['Channel name','MHz','Mode / access'].map((s,k)=>{
   const label=node('label',s),input=node('input');
   input.maxLength=[32,11,64][k];input.setAttribute('aria-label','Simplex '+(i+1)+' '+s);
   if(k===1)input.inputMode='decimal';
   label.append(input);wrap.append(label);return input;
  });
  $('emSimplex').append(wrap);return fields;
 });
 function preferences(primary,backup){
  for(const [id,value,placeholder] of [['emPrimary',primary,'Strongest shared'],['emBackup',backup,'Best alternate'],['emOutage','','No outage']]){
   const select=$(id);
   select.replaceChildren(option(placeholder,''));
   for(const s of catalog())select.add(option(s.callsign+' · '+mhz(s),emergencyKey(s)));
   if(value&&![...select.options].some(o=>o.value===value))select.add(option('Unavailable · reset preference',value));
   select.value=value;
  }
 }
 function showLocation(i){
  index=i;
  $('emWhich').replaceChildren(...locations.map((l,j)=>option((j?j+' · ':'Control · ')+l.name,j)));
  $('emWhich').value=i;
  const l=locations[i];
  $('emPlace').value=l.name;$('emRole').value=l.role;
  $('emLat').value=l.lat??'';$('emLon').value=l.lon??'';
  $('emControl').disabled=!i;$('emRemove').disabled=locations.length===1;
  $('emAdd').disabled=locations.length>=24;
 }
 function apply(plan){
  locations=plan.locations;
  $('emName').value=plan.title;$('emPeriod').value=plan.period;$('emNotes').value=plan.notes;
  channels.forEach(([name,mhz,access],i)=>{
   const f=plan.fallbacks[i];
   name.value=f?.name||'';mhz.value=f?displayMHz(f.hz):'';access.value=f?.access||'';
  });
  preferences(plan.primary,plan.backup);showLocation(0);dirty=false;render();
 }
 function draft(){
  const fallbacks=[];
  for(const [name,mhz,access] of channels){
   if(![name,mhz,access].some(el=>el.value.trim()))continue;
   if(!name.value.trim()||!mhz.value.trim())throw Error('Enter a name and MHz for each simplex channel.');
   fallbacks.push({name:name.value,hz:emergencyHz(mhz.value),access:access.value});
  }
  return emergencyPlan({version:1,title:$('emName').value,period:$('emPeriod').value,notes:$('emNotes').value,
   locations,fallbacks,primary:$('emPrimary').value,backup:$('emBackup').value});
 }
 function matrix(plan){
  return plan.locations.map(({lat,lon})=>{
   const key=lat+','+lon;
   if(!scores.has(key)){
    if(scores.size>=128)scores.delete(scores.keys().next().value);
    scores.set(key,models.map(({model})=>{
     if(!model)return null;
     try{return networkTrace(model,...position(lat,lon))?.score??null}
     catch{return null}
    }));
   }
   return scores.get(key);
  });
 }
 function table(headings,rows){
  const el=node('table'),head=el.createTHead().insertRow(),body=el.createTBody();
  for(const h of headings)head.append(node('th',h));
  for(const row of rows){
   const tr=body.insertRow();
   row.forEach((value,i)=>{
    const td=tr.insertCell();td.dataset.field=headings[i];td.append(value);
   });
  }
  return el;
 }
 function cell(title,sub,cls){
  const div=node('div');div.append(node('b',title,cls));
  if(sub)div.append(node('small',sub));
  return div;
 }
 function assignment(r){
  return r?cell(r.site.callsign,mhz(r.site)+' MHz · '+signed(r.margin)+' dB'):'—';
 }
 function report(plan,analysis){
  const {rows,counts,failed}=analysis;
  const stats=node('div',undefined,'emStats');
  for(const [state,title] of Object.entries(states))stats.append(cell(counts[state],title,'em-'+state));
  results.replaceChildren(stats);
  if(failed){
   const changes=rows.filter(row=>row.previous);
   const lost=changes.filter(row=>!row.primary);
   results.append(node('p','SIMULATED OUTAGE · '+failed.callsign+' and co-located repeaters excluded. '+
    changes.length+' assignments changed · '+lost.length+' lost their primary without replacement.','emWarn'));
  }
  if([plan.primary,plan.backup].some(key=>key&&!catalog().some(s=>emergencyKey(s)===key)))
   results.append(node('p','A preferred repeater is no longer selected or has changed. Review the automatic assignments.','emWarn'));
  results.append(node('h3','Assignments to net control'),table(['Location','Primary','Backup','Status'],rows.map(({location:l,primary,backup,state,missing,previous},i)=>[
   cell((i?'':'Control · ')+l.name,(l.role?l.role+' · ':'')+l.lat.toFixed(5)+', '+l.lon.toFixed(5)),
   assignment(primary),assignment(backup),cell(states[state],[
    previous?'Was '+previous.primary.site.callsign+' / '+(previous.backup?.site.callsign||'—'):'',
    missing?missing+' unresolved':''
   ].filter(Boolean).join(' · '),'em-'+state)
  ])));
  const summary=node('p','Both ends must meet ≥ '+netMin()+' dB in both directions. Margins show the weakest link. Preferences apply when usable, then strongest wins. Backups require different coordinates, inputs and outputs.');
  results.append(summary);
  if(rows.some(row=>row.missing))results.append(node('p','Unresolved paths lack usable model data. Unknown means no qualifying repeater is known and a path remains unresolved.','emWarn'));
  if(rows.length<2)results.append(node('p','Add a field location to check a link to net control.','emWarn'));
  const primaries=new Set(rows.map(r=>r.primary?.key).filter(Boolean));
  if(primaries.size>1)results.append(node('p','Multiple primaries. Arrange monitoring at control for every assigned repeater.','emWarn'));
  results.append(node('h3','Repeater directory'),table(['Repeater','RX MHz','TX MHz','Access'],catalog().map(s=>[
   cell(s.callsign,failed&&emergencySameSite(s,failed)?'Simulated offline':nameOf(s)),mhz(s),displayMHz(s.input_hz),
   s.local?'Mode & tones unverified':s.mode+' · TX '+tone(s.input_tone)+' / RX '+tone(s.output_tone)
  ])));
  results.append(node('h3','Shared simplex fallback'));
  if(plan.fallbacks.length)results.append(table(['Channel','RX = TX MHz','Mode / access'],plan.fallbacks.map(f=>[f.name,displayMHz(f.hz),f.access||'Unspecified'])));
  else results.append(node('p','No simplex channels assigned.','emWarn'));
  results.append(node('p','Simplex reach is untested and excluded from redundancy. Verify access, availability, shared infrastructure and all paths in the field. Predictions only.'));
  results.append(node('h3','Operating instructions'),node('p',plan.notes||'No instructions entered.','emNotes'));
 }
 function error(message){
  $('emError').hidden=!message;$('emError').textContent=message;
 }
 function render(){
  error('');$('emStatus').textContent='';
  try{
   const plan=draft();
   report(plan,emergencyAnalysis(plan,catalog(),matrix(plan),netMin(),$('emOutage').value));
   $('emSave').disabled=$('emPrint').disabled=false;
   return plan;
  }catch(e){
   results.replaceChildren();error(e.message);$('emSave').disabled=$('emPrint').disabled=true;
  }
 }
 $('emOpen').onclick=()=>{
  scores.clear();
  models=netState.models||netSites().map(site=>({site,model:null}));
  $('emContext').textContent=[netState.local?'Local · unverified':'Fictional DFW exercise · Not for on-air use',
   profileNames[rf.station],$('netPropagation').querySelector('strong').textContent,
   netState.models?$('netSetup').textContent:'Terrain unavailable · reopen after Network loads'].join(' · ');
  if(!locations.length){
   const initial=[point('Command post','Coordinator',mapPoint())];
   if(!netState.local)initial.push(point('West staging','Logistics',[32.75,-97.33]),point('East shelter','Field team',[32.83,-96.72]));
   apply({title:'Communications exercise',period:'',notes:'',locations:initial,fallbacks:[],primary:'',backup:''});
  }else{
   preferences($('emPrimary').value,$('emBackup').value);render();
  }
  dialog.showModal();dialog.scrollTop=0;
 };
 $('emView').onclick=()=>{$('emOutage').focus();dialog.querySelector('.emReport').scrollIntoView()};
 $('emEdit').onclick=()=>{$('emName').focus();dialog.scrollTop=0};
 $('emClose').onclick=()=>dialog.close();
 $('emWhich').onchange=()=>showLocation(+$('emWhich').value);
 function change(i){dirty=true;showLocation(i);render()}
 $('emAdd').onclick=()=>{
  let n=locations.length+1;
  while(locations.some(l=>l.name.trim().toLowerCase()==='team '+n))n++;
  locations.push(point('Team '+n,'',mapPoint()));change(locations.length-1);$('emPlace').select();
 };
 $('emRemove').onclick=()=>{locations.splice(index,1);change(0)};
 $('emControl').onclick=()=>{locations.unshift(...locations.splice(index,1));change(0)};
 $('emPoint').onclick=()=>{const l=locations[index];locations[index]=point(l.name,l.role,mapPoint());change(index)};
 dialog.querySelector('.emEditor').oninput=e=>{
  if(e.target===$('emWhich'))return;
  const read=id=>Number.isFinite($(id).valueAsNumber)?$(id).valueAsNumber:null;
  locations[index]=point($('emPlace').value,$('emRole').value,[read('emLat'),read('emLon')]);
  $('emWhich').options[index].textContent=(index?index+' · ':'Control · ')+locations[index].name;
  dirty=true;render();
 };
 $('emOutage').onchange=render;
 $('emSave').onclick=()=>{
  const plan=render();if(!plan)return;
  const a=node('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)],{type:'application/json'}));
  a.download='atlas-emergency.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  $('emStatus').textContent='Plan download requested. Reopen with the same Network setup. Outages are temporary.';
  dirty=false;
 };
 $('emLoad').onclick=()=>$('emFile').click();
 $('emFile').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;e.target.value='';
  try{
   if(file.size>65536)throw Error('Choose a plan under 64 KiB.');
   const plan=emergencyPlan(JSON.parse(await file.text()));
   if(!dialog.open||dirty&&!confirm('Replace the current unsaved exercise?'))return;
   apply(plan);$('emStatus').textContent='Recomputed with the current Network settings.';
  }catch(err){error(err instanceof SyntaxError?'Invalid plan JSON.':err.message)}
 };
 function printCopy(){
  const plan=render();if(!plan)return;
  paper.replaceChildren(node('h1',plan.title),node('p','Operational period · '+(plan.period||'Unspecified')),
   node('p','Atlas exercise · Generated '+new Date().toISOString()),node('p',$('emContext').textContent),
   ...Array.from(results.children,el=>el.cloneNode(true)));
  document.body.classList.add('emPrinting');
 }
 $('emPrint').onclick=()=>{printCopy();if(paper.childElementCount)window.print()};
 window.addEventListener('beforeprint',()=>{if(dialog.open)printCopy()});
 function clearPrint(){document.body.classList.remove('emPrinting');paper.replaceChildren()}
 window.addEventListener('afterprint',clearPrint);
 dialog.addEventListener('close',clearPrint);
})();
