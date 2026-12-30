// A depth buffer keeps ridges and valley walls in the correct order during
// an orbit. Canvas 2D also works in browsers without hardware acceleration.
function terrainSurface(mesh){
 const {vertices:p,width,rows,step,depth,half,min,max}=mesh,count=width*rows;
 const xyz=new Float64Array(count*3),colors=new Float32Array(count*3);
 const stops=[[23,63,74],[32,98,103],[61,136,116],[131,167,111],[204,182,123],[245,222,177]];
 // Fixed hillshade in local coordinates. Changes in the height slider never
 // change the numeric elevation scale, RF classification or lighting.
 for(let i=0;i<count;i++){
  const k=i*3,z=p[k+2];
  if(!Number.isFinite(z))continue;
  const x=i%width,y=Math.floor(i/width);
  const dz=index=>Number.isFinite(p[index*3+2])?p[index*3+2]-z:0;
  const sx=(dz(x===width-1?i:i+1)-dz(x===0?i:i-1))/(2*step);
  const sy=(dz(y===rows-1?i:i+width)-dz(y===0?i:i-width))/(2*depth/half);
  const slope=Math.min(mesh.relief*.62,24);
  const lit=(.72+slope*(.56*sx+.42*sy))/Math.hypot(1,slope*sx,slope*sy);
  const light=.60+.56*lit;
  const d=p[k],bulge=d*(mesh.D-d)/(2*(4/3)*6371000);
  const t=clamp((z-bulge-min)/Math.max(1,max-min),0,.99999)*(stops.length-1);
  const j=Math.floor(t),f=t-j;
  for(let channel=0;channel<3;channel++){
   colors[k+channel]=light*((1-f)*stops[j][channel]+f*stops[j+1][channel]);
  }
 }
 let image,buffer;
 function draw(ctx,camera,view,cells,palette){
  const {width:w,height:h}=ctx.canvas;
  if(!image||image.width!==w||image.height!==h){
   image=ctx.createImageData(w,h);buffer=new Float32Array(w*h);
  }else image.data.fill(0);
  const data=image.data;buffer.fill(-Infinity);
  for(let k=0;k<p.length;k+=3)camera.project(p[k],p[k+1],p[k+2],xyz,k);
  // Triangle barycentrics are affine in screen space under this projection.
  // Use the nearest vertex for categorical coverage and interpolate relief.
  function face(a,b,c){
   const i=a*3,j=b*3,k=c*3;
   const x=xyz[i],y=xyz[i+1],z=xyz[i+2];
   const bx=xyz[j]-x,by=xyz[j+1]-y,cx=xyz[k]-x,cy=xyz[k+1]-y;
   const det=bx*cy-by*cx;
   if(!Number.isFinite(det)||Math.abs(det)<1e-7)return;
   const left=Math.max(0,Math.ceil(x+Math.min(0,bx,cx))),right=Math.min(w-1,Math.floor(x+Math.max(0,bx,cx)));
   const top=Math.max(0,Math.ceil(y+Math.min(0,by,cy))),bottom=Math.min(h-1,Math.floor(y+Math.max(0,by,cy)));
   const du=cy/det,dv=-by/det;
   for(let row=top;row<=bottom;row++){
    let u=(left-x)*du-(row-y)*cx/det,v=(left-x)*dv+(row-y)*bx/det;
    for(let col=left;col<=right;col++,u+=du,v+=dv){
     const r=1-u-v;
     if(r<-.000001||u<-.000001||v<-.000001)continue;
     const pixel=row*w+col,dist=z*r+xyz[j+2]*u+xyz[k+2]*v;
     if(dist<buffer[pixel])continue;
     buffer[pixel]=dist;
     const shade=cells&&palette[cells[u>r&&u>=v?b:v>r?c:a]];
     const mix=shade?view.opacity:0;
     for(let q=0;q<3;q++){
      const value=colors[i+q]*r+colors[j+q]*u+colors[k+q]*v;
      data[pixel*4+q]=shade?value*(1-mix)+shade[q]*mix:value;
     }
     data[4*pixel+3]=255;
    }
   }
  }
  const start=view.cut&&camera.nearSide<0?half:0,end=view.cut&&camera.nearSide>0?half:rows-1;
  for(let y=start;y<end;y++)for(let x=0;x<width-1;x++){
   const i=y*width+x;
   face(i,i+1,i+width);face(i+1,i+width+1,i+width);
  }
  // The two camera-facing walls are opaque. In cutaway mode the inside wall
  // follows the exact sampled terrain along the radio path.
  const floor=mesh.base-.065*mesh.D/view.relief;
  function wall(a,b){
   const i=3*a,j=3*b;
   if(!Number.isFinite(xyz[i+1]+xyz[j+1]))return;
   const x=xyz[i],x2=xyz[j],base=camera.project(p[i],p[i+1],floor),other=camera.project(p[j],p[j+1],floor);
   if(x===x2)return;
   const left=Math.max(0,Math.ceil(Math.min(x,x2))),right=Math.min(w-1,Math.floor(Math.max(x,x2)));
   for(let col=left;col<=right;col++){
    const t=(col-x)/(x2-x),u=1-t,y0=u*xyz[i+1]+t*xyz[j+1],y1=u*base[1]+t*other[1];
    const d0=u*xyz[i+2]+t*xyz[j+2],d1=u*base[2]+t*other[2];
    for(let y=Math.max(0,Math.ceil(y0));y<=Math.min(h-1,y1);y++){
     const pixel=y*w+col,f=(y-y0)/(y1-y0),d=d0+(d1-d0)*f;
     if(d<buffer[pixel])continue;
     buffer[pixel]=d;
     const tone=(1-f)*(y-y0<2?1.6:1);
     data[pixel*4]=10+tone*26;data[pixel*4+1]=28+tone*52;data[pixel*4+2]=38+tone*48;data[pixel*4+3]=255;
    }
   }
  }
  const front=camera.nearSide>0?end:start;
  for(let i=front*width;i<(front+1)*width-1;i++)wall(i,i+1);
  const side=Math.sin(view.yaw*rad)>0?0:width-1;
  for(let i=start;i<end;i++)wall(i*width+side,(i+1)*width+side);
  ctx.putImageData(image,0,0);
 }
 return draw;
}

// Draw inspection guides over the surface, including the buried segments.
// The cutaway opens the foreground so the user can inspect the centre row.
function terrainGuides(ctx,camera,view,path,labels,w,h){
 const {project}=camera,points=path.points,last=points.length-1;
 const factor=(view.up?path.upRadiusScale:1)*view.zone;
 const ground=points.map(a=>project(a.d,0,a.h+a.b));
 const ray=points.map(a=>project(a.d,0,a.line));
 const red='#ff6274',gold='#ffd277',mint='#65edb6',blue='#80caff',dark='#081720';
 ctx.lineJoin='round';ctx.lineCap='round';
 function stroke(list,color,width,fill){
  ctx.beginPath();
  for(const p of list)ctx.lineTo(p[0],p[1]);
  if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
 }
 function dot(p,r,color){
  ctx.beginPath();ctx.arc(p[0],p[1],r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
 }
 if(factor){
  const shell=(a,angle)=>project(a.d,a.r*factor*Math.sin(angle),a.line+a.r*factor*Math.cos(angle));
  const wire=angle=>points.map(a=>shell(a,angle));
  stroke(wire(0).concat(wire(Math.PI).reverse()),gold,1.3,'#ffb34845');
  for(const angle of [Math.PI/2,Math.PI*1.5])stroke(wire(angle),'#ffda8980',1);
  const spacing=Math.max(1,Math.round(last/16));
  for(let i=spacing;i<last;i+=spacing){
   stroke(Array.from({length:33},(_,j)=>shell(points[i],j*Math.PI/16)),'#ffdb9080',1);
  }
 }
 stroke(ground,'#092029bf',3);stroke(ground,'#9dd4bc',1.2);
 stroke(ray,'#08151bf0',4);stroke(ray,'#fff',2);
 for(let i=1;i<=last;i++){
  const a=terrainSample(path,i,view.up);
  if(a.gap<=0)stroke([ray[i-1],ray[i]],red,3);
  if(a.clearance<0)stroke([ground[i-1],ground[i]],a.gap<=0?red:gold,2.6);
 }
 const mark=terrainSample(path,view.index,view.up),tip=ray[view.index],foot=ground[view.index];
 const accent=mark.gap<=0?red:mark.clearance<0?gold:mint;
 stroke([tip,foot],dark,4);stroke([tip,foot],accent,2);
 dot(foot,4,dark);dot(foot,2.5,accent);dot(tip,7,dark);dot(tip,5,accent);
 // Draw both masts to scale in height, using symbolic leg widths.
 const tags=[];
 for(const i of [0,last]){
  const [x,y]=ray[i],base=ground[i][1],height=base-y,color=i?blue:mint;
  const radius=clamp(height*.115,2,11);
  const leg=[[x-radius,base],[x,y],[x+radius,base]];
  stroke(leg,dark,5);stroke(leg,color,2);
  if(height>22){
   const brace=Array.from({length:7},(_,j)=>[x+(j%2?1:-1)*radius*j/6,y+height*j/6]);
   stroke(brace,dark,3);stroke(brace,color,1.3);
  }
  dot([x,y],11,color+'44');dot([x,y],7,dark);dot([x,y],4.5,color);
  if(x<0||y<0||x>w||y>h)continue;
  ctx.font='600 12px system-ui';
  const label=labels[i?1:0],size=Math.min(w*.48,ctx.measureText(label).width+22);
  const left=clamp(x-size/2,6,w-size-6);
  let top=y<55?y+26:y-53;
  if(tags.some(t=>t.left<left+size&&t.right>left&&Math.abs(t.top-top)<32))top+=top<60?38:-38;
  tags.push({left,right:left+size,top});
  stroke([[x,y+(top>y?8:-8)],[left+size/2,top+13]],color,1.2);
  ctx.fillStyle='#091b24f5';ctx.strokeStyle=color;ctx.lineWidth=1;
  ctx.beginPath();ctx.roundRect(left,top,size,26,6);ctx.fill();ctx.stroke();
  ctx.fillStyle=color;ctx.textAlign='center';ctx.fillText(label,left+size/2,top+17,size-12);
 }
}
