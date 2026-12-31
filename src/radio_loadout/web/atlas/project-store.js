// Named browser projects. Keep index rows small even for large directories.
// Compare the displayed revision inside the write transaction so another tab
// cannot silently replace or delete a more recent save.
const atlasProjects=(()=>{
 let connection;
 function open(){
  if(!connection)connection=new Promise((resolve,reject)=>{
   const request=indexedDB.open('radio-loadout-atlas',1);
   request.onupgradeneeded=()=>{
    request.result.createObjectStore('projects');
    request.result.createObjectStore('index');
   };
   request.onerror=()=>reject(request.error);
   request.onblocked=()=>reject(Error('Close other Atlas tabs and retry.'));
   request.onsuccess=()=>{
    const db=request.result;
    db.onversionchange=()=>{db.close();connection=null};
    resolve(db);
   };
  }).catch(error=>{connection=null;throw error});
  return connection;
 }
 async function transaction(write,run){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(['index','projects'],write?'readwrite':'readonly');
   let value;
   tx.oncomplete=()=>resolve(value);
   tx.onabort=()=>reject(tx.error||Error('Project transaction canceled.'));
   run(tx.objectStore('index'),tx.objectStore('projects'),result=>{value=result});
  });
 }
 function change(name,expected,text=null){
  const revision=crypto.randomUUID(),saved=Date.now();
  return transaction(true,(index,projects,done)=>{
   const current=index.get(name);
   current.onsuccess=()=>{
    if((current.result?.revision??null)!==expected)return done(false);
    if(text===null){
     index.delete(name);projects.delete(name);
    }else{
     index.put({name,saved,revision},name);projects.put(text,name);
    }
    done(true);
   };
  });
 }
 return {
  change,
  list:()=>transaction(false,(index,projects,done)=>{
   const all=index.getAll();
   all.onsuccess=()=>done(all.result.sort((a,b)=>b.saved-a.saved));
  }),
  read:row=>transaction(false,(index,projects,done)=>{
   const metadata=index.get(row.name),content=projects.get(row.name);
   content.onsuccess=()=>done(metadata.result?.revision===row.revision?content.result:null);
  })
 };
})();
