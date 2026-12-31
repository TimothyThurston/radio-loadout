// ATL-028. Share a bounded worker pool across Coverage and Network.
// A superseded calculation can never populate a cache or publish a partial grid.
const gridJobs=(()=>{
 const pool=[];
 let cancel=null,idle;
 function release(){
  clearTimeout(idle);
  for(const worker of pool)worker.terminate();
  pool.length=0;
 }
 function next(){
  if(cancel)cancel();
  return ++rf.job;
 }
 function parallel(models,foot,radius,size,outputs,progress){
  const count=navigator.hardwareConcurrency>=4&&(navigator.deviceMemory??4)>=4?2:1;
  const study={
   models:models.map(({grid,p,...tx})=>({...tx,p:{...p,cover:null}})),
   foot:foot?{...foot,xy:null}:null,radius
  };
  clearTimeout(idle);
  return new Promise((resolve,reject)=>{
   let index=0,start=0,done=0,closed=false,ready=0;
   const timers=new Set();
   function finish(ok,error=false){
    if(closed)return;
    closed=true;cancel=null;
    for(const timer of timers)clearTimeout(timer);
    for(const worker of pool)worker.onmessage=worker.onerror=worker.onmessageerror=null;
    if(ok&&ready===count)idle=setTimeout(release,45000);
    else release();
    if(error)reject(Error('Background calculation unavailable.'));
    else resolve(ok);
   }
   cancel=()=>finish(false);
   function dispatch(worker,initial){
    if(closed||index>=models.length)return;
    const rows=Math.min(16,size-start),task={index,start,rows,size};
    start+=rows;
    if(start===size){index++;start=0}
    const timer=setTimeout(()=>finish(false,true),30000);
    timers.add(timer);
    worker.onmessage=({data})=>{
     if(closed)return;
     clearTimeout(timer);timers.delete(timer);
     try{
      if(!data.arrays)throw Error();
      const target=outputs[task.index];
      for(const [key,array] of Object.entries(target)){
       if(!ArrayBuffer.isView(array))continue;
       const strip=data.arrays[key];
       if(!(strip instanceof array.constructor)||strip.length!==rows*size)throw Error();
       array.set(strip,task.start*size);
      }
      done+=rows;
      progress(done/(size*models.length));
      if(done===size*models.length)finish(true);
      else dispatch(worker);
     }catch{finish(false,true)}
    };
    try{worker.postMessage({...task,...initial})}catch{finish(false,true)}
   }
   async function initialize(){
    for(let i=0;i<count&&!closed;i++){
     const fresh=!pool[i];
     const worker=pool[i]??=new Worker('/atlas/files/grid-worker.js');
     worker.onerror=worker.onmessageerror=e=>{e.preventDefault();finish(false,true)};
     // Transfer copies in separate tasks. The originals must remain usable
     // for live markers, field validation and Route even during a grid run.
     if(fresh){
      for(const key of ['dem','cover']){
       await atlasYield();
       if(closed)return;
       const raster=rf[key].slice();
       worker.postMessage({key,raster},[raster.buffer]);
      }
     }
     ready++;dispatch(worker,{study});
    }
   }
   initialize().catch(()=>finish(false,true));
  });
 }
 async function calculate(token,models,foot,radius,progress){
  if(!models.length)return [];
  const outputs=models.map(tx=>foot?networkLayer(foot,tx):rfGrid(tx,radius));
  const size=foot?.size??outputs[0].size;
  if(typeof Worker==='function'){
   try{
    if(!await parallel(models,foot,radius,size,outputs,progress))return null;
    return outputs;
   }catch{
    // A worker can be blocked, fail to initialize WASM, or run out of
    // resources. Recompute the whole result using the same row functions.
    if(token!==rf.job)return null;
   }
  }
  let tick=performance.now();
  for(let i=0;i<outputs.length;i++){
   for(let j=0;j<size;j++){
    outputs[i].row(j);
    if(performance.now()-tick>=8){
     progress((i+(j+1)/size)/outputs.length);
     await atlasYield();
     if(token!==rf.job)return null;
     tick=performance.now();
    }
   }
  }
  return outputs;
 }
 return {next,calculate};
})();
function atlasYield(){
 return globalThis.scheduler?.yield?globalThis.scheduler.yield():new Promise(resolve=>setTimeout(resolve,0));
}
