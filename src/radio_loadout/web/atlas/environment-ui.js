let activeEnvironment={...envDefaults};
const envColors=['#56dcc7','#9fbefa','#c391fd','#ffab52','#ff4565'];
function coverPercentages({built,trees}){
 const values=[built,trees,Math.max(0,1-built-trees)].map(v=>v*100);
 const counts=values.map(Math.floor);
 const order=[0,1,2].sort((a,b)=>(values[b]-counts[b])-(values[a]-counts[a]));
 const rest=100-counts.reduce((a,b)=>a+b);
 for(const i of order.slice(0,rest))counts[i]++;
 return counts.map(n=>n+'%');
}
const envPresets=[
 ['Mapped outdoors','mapped'],['Open field','open'],['Suburban','suburb'],['Woodland','woods'],
 ['Downtown','dense'],['Mapped · traditional','mapped','traditional'],['Mapped · efficient','mapped','efficient'],
 ['ATL-003 · 22 dB','fixed']
];
const envForm=$('envForm'),envDialog=$('envDialog');
for(const [id,item] of Object.entries(environments))$('envMode').add(new Option(item.name,id));
for(const [id,name] of Object.entries(entries))$('envEntry').add(new Option(name,id));
function showEnvironment(){
 const e=activeEnvironment;
 $('envLabel').textContent=e.mode==='fixed'?'Fixed · '+e.fixed+' dB':environments[e.mode].name+' · '+entries[e.entry]+(e.treeOverride?' · '+e.treeDepth+' m':'');
}
function envTable(r){
 const d=r.envDown,u=r.envUp;
 const line=(title,key,sign=1)=>hardwareRow(title,(sign*d[key]).toFixed(2),(sign*u[key]).toFixed(2));
 return (r.context.category==='fixed'?line('Fixed allowance','allowance'):
  line('Station clutter','stationClutter')+line('Repeater clutter','siteClutter')+
  line('Terrain credit','credit',-1)+line('Station foliage','stationTrees')+line('Repeater foliage','siteTrees')+
  line('Building entry','entry'))+hardwareRow('Added loss',d.total.toFixed(2),u.total.toFixed(2),true);
}
function renderEnvironment(r){
 const c=r.context,[built,trees]=coverPercentages(c.station);
 $('envTotal').textContent='↓ '+r.envDown.total.toFixed(1)+' · ↑ '+r.envUp.total.toFixed(1)+' dB';
 $('envLocal').textContent=c.category==='fixed'?'Fixed allowance replaces all mapped and indoor losses.':
  environments[c.category].name+' · '+entries[activeEnvironment.entry]+' · '+c.stationDepth.toFixed(1)+' m effective station foliage. Nearby map cells are '+built+' built-up and '+trees+' tree cover.';
 $('envRows').innerHTML=envTable(r);
 $('envExplanation').textContent=c.category==='fixed'?'': 'Terrain credit avoids charging the same diffraction twice. Extra loss is applied once to each direction.';
}
function scenario(e){
 if(!rf.dem||!rf.point)return null;
 const p=withCorrection({...rf.p,env:e});
 const r=pathModel(txModel(rf.site,rf.dem,p),...rf.rx);
 return {r,v:linkReadings(p,r)};
}
function readEnv(){
 return {mode:$('envMode').value,entry:$('envEntry').value,treeOverride:$('depthOverride').checked,
  treeDepth:+$('envDepth').value,custom:+$('envCustom').value,fixed:+$('envFixed').value};
}
function fillEnvironment(e){
 $('envMode').value=e.mode;$('envEntry').value=e.entry;
 $('depthOverride').checked=e.treeOverride;$('envCustom').value=e.custom;
 $('envFixed').value=e.fixed;$('envDepth').value=e.treeDepth;
 previewEnvironment();
}
function previewEnvironment(){
 const e=readEnv(),fixed=e.mode==='fixed',mapped=e.mode==='mapped',mode=environments[e.mode];
 $('fixedInputs').hidden=!fixed;$('envFixed').disabled=!fixed;
 $('modelInputs').hidden=fixed;
 $('depthField').hidden=$('envDepth').disabled=fixed||!e.treeOverride;
 $('entryField').hidden=$('envCustom').disabled=fixed||e.entry!=='custom';
 $('modeNote').textContent=mapped?'Estimate outdoor conditions at each map cell.':
  'Use '+mode.height+' m building clutter at every station location. The repeater still uses mapped surroundings.';
 $('envSummary').textContent='';$('previewRows').replaceChildren();
 for(const btn of $('scenarioRows').querySelectorAll('button'))btn.setAttribute('aria-pressed','false');
 if(!envForm.checkValidity()){
  $('envSummary').textContent='Check the highlighted value.';$('depthNote').textContent='';return;
 }
 const preview=scenario(e);
 if(!preview){$('envSummary').textContent='Pick a point within the DFW grid to compare.';return}
 const {r,v}=preview;
 $('depthNote').textContent='Station foliage · '+r.context.stationDepth.toFixed(1)+' m effective depth. '+(e.treeOverride?'Limited to half the path.':mapped?'Estimated along the path near your antenna.':'Illustrative depth for this setting.');
 $('envSummary').innerHTML='<strong style="color:'+twoColors[v.kind]+'">'+twoWayNames[v.kind]+'</strong><span>↓ '+signed(v.dm)+' dB &nbsp; ↑ '+signed(v.um)+' dB</span>';
 $('previewRows').innerHTML=envTable(r);
 for(const btn of $('scenarioRows').querySelectorAll('button')){
  const [,m,b='outside']=envPresets[+btn.dataset.case];
  btn.setAttribute('aria-pressed',fixed?m==='fixed'&&e.fixed===22:e.mode===m&&e.entry===b&&!e.treeOverride);
 }
}
function populateScenarios(){
 const ctx=rf.point?.context,local=ctx?.station;
 $('envWhere').textContent=profileNames[rf.station]+' · '+nameOf(rf.site)+(rf.isZip?' · '+$('origin').value:' · Map station');
 $('mappedCategory').textContent=local?environments[local.inferred].name+' estimate':'Unavailable';
 const [built,trees]=$('coverBar').children;
 const [b,t,o]=local?coverPercentages(local):['0%','0%','0%'];
 built.style.width=b;trees.style.width=t;
 $('coverStats').innerHTML=local?'<span>'+b+' built-up</span><span>'+t+' trees</span><span>'+o+' other</span>':'';
 $('scenarioRows').innerHTML=envPresets.map(([label,mode,entry='outside'],i)=>{
  const v=scenario({...envDefaults,mode,entry})?.v;
  const button='<button type="button" data-case="'+i+'">'+label+'</button>';
  const cell=n=>'<span style="color:'+marginColors[marginClass(n)]+'">'+signed(n)+'</span>';
  return hardwareRow(button,v?cell(v.dm):'—',v?cell(v.um):'—');
 }).join('');
}
$('scenarioRows').onclick=ev=>{
 const b=ev.target.closest('tr')?.querySelector('button');if(!b)return;
 const [,mode,entry='outside']=envPresets[+b.dataset.case];
 fillEnvironment({...envDefaults,mode,entry});
};
$('envBtn').onclick=()=>{
 populateScenarios();fillEnvironment(activeEnvironment);envDialog.showModal();envDialog.scrollTop=0;
};
$('envClose').onclick=()=>envDialog.close();
$('envReset').onclick=()=>fillEnvironment(envDefaults);
envForm.oninput=previewEnvironment;
envForm.onsubmit=ev=>{
 ev.preventDefault();
 const e=readEnv();
 if($('envFixed').disabled)e.fixed=activeEnvironment.fixed;
 if($('envCustom').disabled)e.custom=activeEnvironment.custom;
 if($('envDepth').disabled)e.treeDepth=activeEnvironment.treeDepth;
 activeEnvironment=e;
 envDialog.close();rf.p=paramsFor(rf.station);updateModel();
};
