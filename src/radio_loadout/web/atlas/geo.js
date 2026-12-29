// An origin near DFW keeps SVG coordinates small even at street scale.
// The map and all overlays share one Web Mercator transform.
const rad=Math.PI/180, earth=3958.7613;
const world=2*Math.PI*earth*Math.cos(32.76*rad);
function unit(lat,lon){
 return [(lon+180)/360,(1-Math.asinh(Math.tan(lat*rad))/Math.PI)/2];
}
const ref=unit(32.76,-97.05);
function position(lat,lon){
 const [u,v]=unit(lat,lon);return [(u-ref[0])*world,(v-ref[1])*world]
}
function coords(x,y){
 return [Math.atan(Math.sinh(Math.PI*(1-2*(y/world+ref[1]))))/rad,360*(x/world+ref[0])-180];
}
function pointAt([lat,lon],bearingDeg,miles){
 const d=miles/earth,a=lat*rad,b=bearingDeg*rad;
 const t=Math.asin(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(b));
 return position(t/rad,lon+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(t))/rad);
}
function ring(origin,miles){
 const points=[];
 for(let a=0;a<360;a+=1)points.push(pointAt(origin,a,miles).map(n=>n.toFixed(6)).join(' '));
 return 'M'+points.join('L')+'Z'
}
const source={
 streets:{name:'Streets',max:16,id:'USGSTopo',pack:'t'},
 terrain:{name:'Terrain',max:16,id:'USGSShadedReliefOnly'},
 sat:{name:'Satellite',max:14},
 aerial:{name:'Aerial',max:16,id:'USGSImageryOnly',pack:'a'}
};
const usgs='https://basemap.nationalmap.gov/arcgis/rest/services/';
function tileURL(layer,z,x,y){
 return layer==='sat'?'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/'+z+'/'+y+'/'+x+'.jpg'
 :usgs+source[layer].id+'/MapServer/tile/'+z+'/'+y+'/'+x;
}
const zScale=z=>256*2**z/world;
const zoomAt=k=>Math.log2(k*world/256);
function extent(x,y,k,w,h,z){
 const size=world*k/(2**z),cx=(x/world+ref[0])*2**z,cy=(y/world+ref[1])*2**z;
 const result=[];
 for(let i=Math.floor(cx-w/(2*size));i<cx+w/(2*size);i++)
 for(let j=Math.floor(cy-h/(2*size));j<cy+h/(2*size);j++){
  const left=(i-cx)*size+w/2,top=(j-cy)*size+h/2;
  result.push({x:i,y:j,z,left,top,size,priority:(i+.5-cx)**2+(j+.5-cy)**2});
 }
 return result.sort((a,b)=>a.priority-b.priority);
}
