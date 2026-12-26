// Workspace-specific north-up navigation. Other Studio viewers are unchanged.
import {ComparisonViewer} from './comparison-viewer.js';
const MERCATOR_R=6378137,GROUND_R=6371008.8,LIMIT=Math.PI*MERCATOR_R;
export function chooseFactor(grid,scale){return grid.factors.reduce((best,f)=>Math.abs(Math.log(grid.resolution*f/scale))<Math.abs(Math.log(grid.resolution*best/scale))?f:best,1);}
export function tileBounds(grid,factor,row,column){const span=grid.size*grid.resolution*factor;return [grid.origin.x+column*span,grid.origin.y-(row+1)*span,grid.origin.x+(column+1)*span,grid.origin.y-row*span];}
export function translateWorld(x,y,t,anchor){
 if(!t)return [x,y];
 const lat=2*Math.atan(Math.exp(y/MERCATOR_R))-Math.PI/2;
 return [x+t.east*MERCATOR_R/(GROUND_R*Math.cos(anchor.lat*Math.PI/180)),MERCATOR_R*Math.log(Math.tan(Math.PI/4+(lat+t.north/GROUND_R)/2))];
}
export function pixelRows(top,bottom){return [Math.ceil(top-.5),Math.ceil(bottom-.5)];}
function visible(bounds,view,width,height){const x=view.u-LIMIT,y=LIMIT-view.v;return bounds[2]>=x-width*view.scale/2&&bounds[0]<=x+width*view.scale/2&&bounds[3]>=y-height*view.scale/2&&bounds[1]<=y+height*view.scale/2;}
export class AlignmentNavigation extends ComparisonViewer{
 constructor(left,right,callbacks,options){
  super(left,right,callbacks,options);this.nativeTiles=new Map();this.controllers=new Map();this.metrics.cancelled=0;this.metrics.browserHits=0;this.metrics.drawMs=0;
 }
 draw(){
  const start=performance.now();this.metrics.visibleCached=0;this.wanted=new Set();super.draw();
  // Drop queued work and cancel fetches that cannot contribute to this viewport.
  this.queue=this.queue.filter(item=>{if(this.wanted.has(item.key))return true;this.queued.delete(item.key);return false;});
  for(const [key,controller] of this.controllers)if(!this.wanted.has(key)&&!controller.signal.aborted){controller.abort();this.metrics.cancelled++;}
  this.pump();this.metrics.inFlight=this.active+this.queue.length;this.metrics.drawMs=performance.now()-start;
 }
 enqueue(asset,row,column){
  // Advanced rotation/scale previews retain the accepted geographical patch path.
  const key=this.key(asset,row,column);this.wanted.add(key);
  if(this.cache.has(key)||this.waiting.has(key)||this.queued.has(key)||this.failures.has(key))return;
  this.queue.push({key,url:this.callbacks.patchUrl(asset,row,column,this.view.scale)});this.queued.add(key);
 }
 requestTile(asset,factor,row,column){
  const key=`native/${asset.id}/${asset.fingerprint}/${factor}/${row}/${column}`;this.wanted.add(key);
  if(this.cache.has(key)){this.metrics.browserHits++;return;}
  if(this.waiting.has(key)||this.queued.has(key)||this.failures.has(key))return;
  this.queue.push({key,url:this.callbacks.nativeUrl(asset,factor,row,column),native:{assetId:asset.id,fingerprint:asset.fingerprint,grid:asset.native_grid,factor,row,column}});this.queued.add(key);
 }
 pump(){
  if(!this.controllers)return;
  while(this.active<6&&this.queue.length){
   const item=this.queue.shift();this.queued.delete(item.key);const controller=new AbortController();this.controllers.set(item.key,controller);this.waiting.add(item.key);this.active++;
   fetch(item.url,{signal:controller.signal}).then(async response=>{
    if(!response.ok){let text='Local imagery unavailable';try{text=(await response.json()).error||text;}catch(_){}throw Error(text);}
    const info=JSON.parse(response.headers.get('X-Comparison-Patch')),bitmap=await createImageBitmap(await response.blob());
    if(controller.signal.aborted){bitmap.close();return;}
    this.cache.set(item.key,bitmap);if(item.native)this.nativeTiles.set(item.key,item.native);
    this.metrics.patches++;if(info.cache==='hit')this.metrics.cacheHits++;
    while(this.cache.size>this.maxCachedPatches){const key=this.cache.keys().next().value;this.cache.get(key).close();this.cache.delete(key);this.nativeTiles.delete(key);}
   }).catch(error=>{if(error.name!=='AbortError')this.failures.set(item.key,error.message);}).finally(()=>{this.controllers.delete(item.key);this.waiting.delete(item.key);this.active--;this.pump();this.requestDraw();});
  }
 }
 layer(asset,width,height){
  const t=this.callbacks.navigationTransform?.(asset);
  if(!asset?.native_grid||(t&&(t.rotation!==0||t.scale!==1)))return super.layer(asset,width,height);
  const grid=asset.native_grid,factor=chooseFactor(grid,this.view.scale),anchor=this.callbacks.navigationAnchor();
  const surface=document.createElement('canvas');surface.width=width;surface.height=height;const ctx=surface.getContext('2d');ctx.imageSmoothingEnabled=false;
  for(let y=0;y<height;y+=16)for(let x=0;x<width;x+=16){ctx.fillStyle=((x/16+y/16)%2)?'#d5ddd5':'#eef1eb';ctx.fillRect(x,y,16,16);}
  const imagery=document.createElement('canvas');imagery.width=width;imagery.height=height;const image=imagery.getContext('2d');image.imageSmoothingEnabled=false;
  const outputBounds=b=>{const a=translateWorld(b[0],b[1],t,anchor),z=translateWorld(b[2],b[3],t,anchor);return [a[0],a[1],z[0],z[1]];};
  const tiles=new Map();for(const [row,col] of grid.tiles){const rr=Math.floor(row/factor),cc=Math.floor(col/factor);tiles.set(`${rr}/${cc}`,[rr,cc]);}
  const needed=[...tiles.values()].filter(([r,c])=>visible(outputBounds(tileBounds(grid,factor,r,c)),this.view,width,height));
  // Centre first, with at most six fetches. Native-grid identity survives pan/zoom.
  needed.sort((a,b)=>{const score=([r,c])=>{const bounds=outputBounds(tileBounds(grid,factor,r,c));return Math.hypot((bounds[0]+bounds[2])/2-(this.view.u-LIMIT),(bounds[1]+bounds[3])/2-(LIMIT-this.view.v));};return score(a)-score(b);});
  for(const [r,c] of needed)this.requestTile(asset,factor,r,c);
  // Previously loaded levels stay geographically positioned while detail arrives.
  const cached=[...this.nativeTiles.entries()].filter(([key,v])=>v.assetId===asset.id&&v.fingerprint===asset.fingerprint&&this.cache.has(key)).sort((a,b)=>b[1].factor-a[1].factor);
  for(const [key,tile] of cached){
   const bounds=tileBounds(grid,tile.factor,tile.row,tile.column),moved=outputBounds(bounds);if(!visible(moved,this.view,width,height))continue;
   this.metrics.visibleCached++;
   const pixel=(x,y)=>[width/2+(x-(this.view.u-LIMIT))/this.view.scale,height/2+((LIMIT-this.view.v)-y)/this.view.scale],a=pixel(moved[0],moved[3]),b=pixel(moved[2],moved[1]),bitmap=this.cache.get(key);
   image.clearRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);
   if(!t||t.north===0)image.drawImage(bitmap,a[0],a[1],b[0]-a[0],b[1]-a[1]);
   else{
    // Exact forward boundaries of each source pixel row under geographic translation.
    // A row is constant-colour vertically: this matches nearest inverse sampling.
    const rows=bitmap.height,step=(bounds[3]-bounds[1])/rows;
    for(let row=0;row<rows;row++){
     const top=translateWorld(bounds[0],bounds[3]-row*step,t,anchor),bottom=translateWorld(bounds[2],bounds[3]-(row+1)*step,t,anchor),p=pixel(...top),q=pixel(...bottom);
     const [first,last]=pixelRows(p[1],q[1]);
     if(last>first&&last>0&&first<height)image.drawImage(bitmap,0,row,bitmap.width,1,p[0],first,q[0]-p[0],last-first);
    }
   }
  }
  ctx.drawImage(imagery,0,0);return surface;
 }
}
