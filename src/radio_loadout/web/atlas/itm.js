// ATL-020 · NTIA ITM P2P, mobile variability without location variability.
// See ATTRIBUTION.md and scripts/itm for the NTIA release and reproducible build.
const itmDefaults=Object.freeze({climate:5,n0:301,polarization:1,epsilon:15,sigma:0.005,reliability:50,confidence:50});
const itmModes=['Unknown','Line of sight','Diffraction','Troposcatter'];
function itmSettings(raw){
 const valid=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
 if(!raw||Object.keys(raw).some(k=>!Object.hasOwn(itmDefaults,k))||
  !Number.isInteger(raw.climate)||!valid(raw.climate,1,7)||![0,1].includes(raw.polarization)||
  !valid(raw.n0,250,400)||!valid(raw.epsilon,1,100)||!valid(raw.sigma,.00001,10)||
  !valid(raw.reliability,1,99)||!valid(raw.confidence,1,99))
  throw Error('Invalid Longley–Rice settings. Check the climate, ground and percentages.');
 return Object.freeze(Object.fromEntries(Object.keys(itmDefaults).map(k=>[k,raw[k]])));
}
function itmColumns(settings){
 return {propagation:'NTIA_ITM_P2P',itm_mdvar:12,itm_climate:settings.climate,itm_n0:settings.n0,
  itm_vertical:settings.polarization,itm_epsilon:settings.epsilon,itm_sigma_s_m:settings.sigma,
  itm_reliability_pct:settings.reliability,itm_confidence_pct:settings.confidence};
}
function itmEngine(wasm){
 const {memory,terrain,outputs,predict}=wasm;
 const samples=new Float64Array(memory.buffer,terrain(),8193);
 const values=new Float64Array(memory.buffer,outputs(),6);
 function run(n,step,tx,rx,mhz,c){
  const code=predict(n,step,tx,rx,mhz,c.climate,c.n0,c.polarization,c.epsilon,c.sigma,c.reliability,c.confidence);
  if((code!==0&&code!==1)||!Number.isFinite(values[0])||!itmModes[values[2]])return null;
  return {loss:values[0],deltaH:values[1],mode:itmModes[values[2]],ns:values[3],flags:values[4],free:values[5]};
 }
 // Each path fills this shared buffer and evaluates both frequencies synchronously.
 // Reverse both heights and terrain for the uplink. Keep no views in cached results.
 function pair(n,distance,p,hz,upHz){
  const step=distance/n;
  const down=run(n,step,p.tx,p.rx,hz/1e6,p.itm);
  if(!down)return null;
  samples.subarray(0,n+1).reverse();
  const up=run(n,step,p.rx,p.tx,upHz/1e6,p.itm);
  return up?{down,up}:null;
 }
 return {samples,run,pair};
}
let itmRuntime=null;
async function loadITM(){
 if(itmRuntime)return;
 try{
  const response=await fetch('/atlas/files/itm.wasm',{mode:'same-origin',redirect:'error'});
  if(!response.ok)throw Error();
  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer(),{env:Math});
  itmRuntime=itmEngine(instance.exports);
 }catch{throw Error('Could not load the local ITM module. Check WebAssembly support and retry.')}
}
