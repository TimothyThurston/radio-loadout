// The host supplies only the bundled practice records and documented settings.
const atlasData = JSON.parse(document.getElementById('atlas-data').textContent);
const {sites, origins, drives:roadData, catalog:atlasCatalog} = atlasData;
const bfPilot = {...atlasCatalog.radio_profile, catalog_revision:atlasCatalog.catalog_revision,
 recommendation_id:atlasCatalog.recommendation_id};
const atlasValidator = RadioLoadoutDocument.createValidator([atlasCatalog], atlasData.limits);
const embedded = Object.fromEntries(atlasData.tiles.map(file=>[file.split('.')[0],'/atlas/files/assets/'+file]));

async function atlasPack(name) {
 const res=await fetch('/atlas/files/'+name,{mode:'same-origin',redirect:'error'});
 if(!res.ok || !res.body)throw Error('Atlas pack unavailable. Retry the analysis.');
 const stream=res.body.pipeThrough(new DecompressionStream('gzip'));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Start the default route's two local rasters before initializing the map.
// Keep the first failure for the normal Retry UI, then allow a fresh request.
const dfwRasters=()=>Promise.all([atlasPack('dfw-dem.gz'),atlasPack('dfw-cover.gz')]);
let initialRasters=dfwRasters();
initialRasters.catch(()=>{});
