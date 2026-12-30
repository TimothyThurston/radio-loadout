// One revision covers the manifests and all referenced tiles. A failed write
// leaves the previous revision usable, including tiles shared by other packs.
const offlineStore=(()=>{
 let dbPromise;
 function connect(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const req=indexedDB.open('radio-loadout-offline',1);
   req.onupgradeneeded=()=>{
    req.result.createObjectStore('index');
    req.result.createObjectStore('tiles');
   };
   req.onerror=()=>reject(req.error);
   req.onblocked=()=>reject(Error('Close other Atlas tabs and retry.'));
   req.onsuccess=()=>{
    const db=req.result;
    db.onversionchange=()=>{db.close();dbPromise=null};
    resolve(db);
   };
  }).catch(e=>{dbPromise=null;throw e});
  return dbPromise;
 }
 async function transaction(write,run){
  const db=await connect();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['index','tiles'],write?'readwrite':'readonly');
   let value;
   tx.oncomplete=()=>resolve(value);
   tx.onabort=()=>reject(tx.error||Error('Storage transaction canceled.'));
   run(tx.objectStore('index'),tx.objectStore('tiles'),v=>{value=v});
  });
 }
 function read(keys){
  return transaction(false,(_,tiles,done)=>{
   const data=new Map();
   for(const key of keys){
    const req=tiles.get(key);
    req.onsuccess=()=>{if(req.result)data.set(key,req.result)};
   }
   done(data);
  });
 }
 function list(){
  return transaction(false,(index,_,done)=>{
   const req=index.get('state');
   req.onsuccess=()=>done(req.result||{revision:0,packs:[]});
  });
 }
 function commit(previous,packs,added=new Map()){
  const before=offlineIndex(previous.packs),after=offlineIndex(packs);
  tripAssert(after.bytes<=offlineMaxBytes,'Atlas storage limit reached. Remove a download or choose a smaller area.');
  const next={revision:previous.revision+1,packs};
  return transaction(true,(index,tiles,done)=>{
   const req=index.get('state');
   req.onsuccess=()=>{
    if((req.result?.revision??0)!==previous.revision)return done(null);
    for(const key of before.keys.keys())if(!after.keys.has(key))tiles.delete(key);
    for(const [key,value] of added)tiles.put(value,key);
    index.put(next,'state');done(next);
   };
  });
 }
 return {list,read,commit};
})();
const offline={keys:new Map(),bytes:0,packs:[],revision:0};
function offlineUse(state){
 Object.assign(offline,state,offlineIndex(state.packs));
}
const offlineReady=offlineStore.list().then(offlineUse).catch(()=>{});
// Only read terrain intersecting the current propagation paths. Never mix
// persisted rasters into the temporary cache that the user can clear.
async function offlineTerrain(plan,session){
 await offlineReady;
 if(!offline.keys.size||plan.tooLarge)return session;
 const keys=[];
 for(const {tile,cover} of plan.jobs.values()){
  for(const type of cover?['h','c']:['h']){
   const key=type+'-'+tile;
   if(offline.keys.has(key))keys.push(key);
  }
 }
 if(!keys.length)return session;
 const result=new Map(session);
 try{
  const rows=await offlineStore.read(keys);
  for(const {tile,x,y} of plan.jobs.values()){
   const h=rows.get('h-'+tile),c=rows.get('c-'+tile);
   const row={...result.get(tile)};
   if(h instanceof Int16Array&&h.length===65536)row.h=h;
   if(c instanceof Uint8Array&&c.length===65536){
    row.c=c;row.sheets=new Set(regionSheets(x,y));delete row.partial;
   }
   if(row.h||row.c)result.set(tile,row);
  }
 }catch{return session}
 return result;
}
