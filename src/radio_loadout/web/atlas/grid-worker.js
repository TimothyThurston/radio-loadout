// ATL-028. One outstanding strip per worker. Only local DFW arrays cross
// this boundary. Route rasters and UI state stay on the main thread.
importScripts('logic.js','geo.js','antenna.js','environment.js','itm.js','radio.js','network.js');
let dem,cover,models,foot,radius;
self.onmessage=async({data})=>{
 try{
  if(data.key==='dem'){dem=data.raster;return}
  if(data.key==='cover'){cover=data.raster;return}
  if(data.study){
   ({models,foot,radius}=data.study);
   for(const tx of models){
    tx.grid=dem;tx.p.cover=cover;
   }
   if(foot)foot.xy=networkCoordinates(foot);
   if(models.some(tx=>tx.p.itm))await loadITM();
  }
  const {index,start,rows}=data,tx=models[index];
  const strip=foot?networkLayer(foot,tx,rows):rfGrid(tx,radius,data.size,rows);
  for(let i=0;i<rows;i++)strip.row(start+i,i);
  const arrays=Object.fromEntries(Object.entries(strip).filter(([,v])=>ArrayBuffer.isView(v)));
  self.postMessage({arrays},Object.values(arrays).map(v=>v.buffer));
 }catch{self.postMessage({failed:true})}
};
