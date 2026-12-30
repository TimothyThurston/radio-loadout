// ATL-021. Local metres along the link, to its right, and above sea level.
// Reuse the exact profile on the centre row. The surrounding swath follows
// the same quadratic arc as pathModel and its longitudinal 4/3-Earth bulge.
function terrainMesh(tx,rx,path){
 const n=path.points.length-1,D=path.points[n].d;
 const dx=rx[0]-tx.x,dy=rx[1]-tx.y;
 const [mx,my]=pointAt(tx.ll,path.siteAz,path.mi/2);
 const ax=4*(mx-tx.x-dx/2),ay=4*(my-tx.y-dy/2);
 const sub=Math.max(1,Math.ceil(100/n)),length=sub*n;
 const pad=Math.ceil(length*.075),width=length+2*pad+1;
 const half=Math.min(88,Math.max(32,Math.round(28000/width)));
 const rows=2*half+1,depth=.30*D,step=D/length;
 const count=width*rows;
 const vertices=new Float64Array(count*3),map=new Float64Array(count*2);
 let min=Infinity,max=-Infinity,base=Infinity,top=-Infinity;
 for(let i=0;i<width;i++){
  const t=(i-pad)/length,s=t*(1-t),x=tx.x+t*dx+s*ax,y=tx.y+t*dy+s*ay;
  const vx=dx+(1-2*t)*ax,vy=dy+(1-2*t)*ay;
  const scale=Math.cos(32.76*rad)/Math.cos(coords(x,y)[0]*rad)/metrePerMile/Math.hypot(vx,vy);
  const centre=path.points[(i-pad)/sub];
  for(let j=0;j<rows;j++){
   const k=i+j*width,offset=(j-half)*depth/half;
   const u=x-vy*offset*scale,v=y+vx*offset*scale;
   map[k*2]=u;map[k*2+1]=v;
   const h=j===half&&centre?centre.h:elevation(tx.grid,u,v);
   if(Number.isFinite(h)){min=Math.min(min,h);max=Math.max(max,h)}
   vertices[k*3]=(i-pad)*step;vertices[k*3+1]=offset;
   const z=j===half&&centre?centre.h+centre.b:h+D*D*s/(2*(4/3)*6371000);
   vertices[k*3+2]=z;
   if(Number.isFinite(z)){base=Math.min(base,z);top=Math.max(top,z)}
  }
 }
 // Fit both carriers, including the bottom of the zone on flat paths.
 let low=base;
 for(const a of path.points){
  const r=a.r*Math.max(1,path.upRadiusScale);
  low=Math.min(low,a.line-r);top=Math.max(top,a.line+r);
 }
 const relief=Math.max(1,Math.min(80,Math.round(.22*D/Math.max(1,top-low))));
 return {vertices,map,width,rows,half,pad,sub,D,depth,min,max,base,low,top,relief,step};
}
function terrainCells(mesh,grid,mode,p){
 // The coverage canvas uses the same cell centres and has no interpolation
 // between classes. Neither absent cells nor points outside the grid are RF.
 const {size,x,y,span}=grid;
 const cells=new Int8Array(mesh.width*mesh.rows).fill(-1);
 for(let k=0;k<cells.length;k++){
  const i=Math.floor(((mesh.map[k*2]-x)/span+1)*size/2);
  const j=Math.floor(((mesh.map[k*2+1]-y)/span+1)*size/2);
  if(i>=0&&j>=0&&i<size&&j<size)cells[k]=cellClass(grid,i+j*size,mode,p);
 }
 return cells;
}
function terrainSample(path,index,up){
 const a=path.points[index],gap=a.line-a.h-a.b;
 const radius=a.r*(up?path.upRadiusScale:1);
 return {distance:a.d,ground:a.h,gap,radius,clearance:gap-.6*radius,
  state:gap<=0?'Blocked':gap<.6*radius?'Fresnel intrusion':'Clear'};
}
// Orthographic orbit. Greater projected depth is closer to the camera.
// Uniform fit includes the antenna tips and a skirt below the lowest vertex.
function terrainCamera(mesh,view,w,h){
 const a=view.yaw*rad,b=view.tilt*rad,c=Math.cos(a),s=Math.sin(a),u=Math.cos(b),v=Math.sin(b);
 const {D,depth,base,low,top,width,step}=mesh,e=view.relief;
 const bottom=Math.min(low,base-.065*D/e),z=(bottom+top)/2;
 const extent=(width-1)*step;
 const across=extent*Math.abs(c)+2*depth*Math.abs(s);
 const high=(extent*Math.abs(s)+2*depth*Math.abs(c))*v+(top-bottom)*e*u;
 const scale=Math.min(.94*w/across,.83*h/Math.max(1,high))*view.zoom;
 const x0=w/2+view.panX*w,y0=h*.51+view.panY*h;
 function project(x,y,alt,out=[],k=0){
  const along=x-D/2,toward=-s*along+c*y,height=e*(alt-z);
  out[k]=x0+scale*(c*along+s*y);
  out[k+1]=y0+scale*(v*toward-u*height);
  out[k+2]=u*toward+v*height;
  return out;
 }
 return {project,scale,nearSide:c>=0?1:-1};
}
