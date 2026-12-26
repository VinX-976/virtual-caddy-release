// Shared package imagery surface. No course/plan persistence or strategy behavior.
import {PackageViewer} from './package-viewer.js';
import {worldPoint,localPoint,screenPoint,zoomAt} from './comparison-viewer.js';
import {projected,geographic} from './shot-geometry.js';
import {translateWorld} from './alignment-navigation.js';
export class MobileImagery extends PackageViewer {
  constructor(canvas,loadTile,changed,error){
    super(canvas,document.createElement('canvas'),{draw:changed,status:(_metrics,message)=>{if(message)error(message);}});
    this.loadTile=loadTile;this.points=new Map();this.disposed=false;this.edgeCanvas=null;
  }
  configureHole(hole,version,source){
    this.configure(hole.definition,version+'/'+hole.number,hole.number,'',[source]);
    this.source=source;
  }
  toScreen(point){return screenPoint(this.view,...localPoint(this.d,...projected(point)),...this.size(this.canvases[0]));}
  toGeographic(x,y){const [w,h]=this.size(this.canvases[0]);return geographic(worldPoint(this.d,this.view.u+(x-w/2)*this.view.scale,this.view.v+(y-h/2)*this.view.scale));}
  enqueue(asset,row,column){
    const key=this.key(asset,row,column);
    if(this.cache.has(key)||this.waiting.has(key)||this.queued.has(key)||this.failures.has(key))return;
    this.queue.push({key,asset,row,column});this.queued.add(key);this.pump();
  }
  pump(){
    while(!this.disposed&&this.active<4&&this.queue.length){
      const item=this.queue.shift();this.queued.delete(item.key);this.waiting.add(item.key);this.active++;
      this.loadTile(item.asset,item.row,item.column).then(bitmap=>{
        if(this.disposed){bitmap.close();return;}
        if(bitmap.width!==item.asset.tile_size||bitmap.height!==item.asset.tile_size){bitmap.close();throw Error('Invalid local imagery tile dimensions.');}
        this.cache.set(item.key,bitmap);this.metrics.patches++;
        while(this.cache.size>this.maxCachedPatches){const first=this.cache.keys().next().value;this.cache.get(first).close();this.cache.delete(first);}
      }).catch(error=>{if(!this.disposed)this.failures.set(item.key,error.message);}).finally(()=>{
        this.active--;this.waiting.delete(item.key);if(!this.disposed){this.pump();this.requestDraw();}
      });
    }
  }
  // Physically validated FC-003 paint path: extend tile edges with actual
  // neighboring pixels, without stretching the original tile or moving its centres.
  // One reusable scratch tile stays bounded; missing coverage remains transparent.
  layer(asset,width,height,surface=null){
    surface??=document.createElement('canvas');
    if(surface.width!==width)surface.width=width;
    if(surface.height!==height)surface.height=height;
    const ctx=surface.getContext('2d');
    ctx.clearRect(0,0,width,height);
    if(asset&&this.d){
      const size=asset.tile_size,r=asset.resolution;
      const pad=Math.max(1,Math.min(32,Math.ceil(this.view.scale/r))),span=size+2*pad;
      const point=(x,y)=>screenPoint(this.view,...localPoint(this.d,x,y),width,height);
      const topLeft=screenPoint(this.view,0,0,width,height);
      const tiles=new Map(asset.tiles.map(tile=>[tile.row+'/'+tile.column,tile]));
      const move=(x,y)=>asset.correction?translateWorld(x,y,asset.correction,asset.correction.anchor):[x,y];
      this.edgeCanvas??=document.createElement('canvas');
      const scratch=this.edgeCanvas;
      if(scratch.width!==span)scratch.width=scratch.height=span;
      const edge=scratch.getContext('2d');edge.imageSmoothingEnabled=false;
      ctx.save();ctx.globalCompositeOperation='source-over';ctx.imageSmoothingEnabled=false;
      ctx.beginPath();ctx.rect(topLeft[0],topLeft[1],this.d.width/this.view.scale,this.d.height/this.view.scale);ctx.clip();
      for(const tile of asset.tiles){
        const g=this.tileGeometry(asset,tile),corners=[g.a,g.b,g.c,g.d].map(p=>point(...p));
        const guard=pad*r/this.view.scale;
        if(Math.max(...corners.map(p=>p[0]))< -guard||Math.min(...corners.map(p=>p[0]))>width+guard||Math.max(...corners.map(p=>p[1]))< -guard||Math.min(...corners.map(p=>p[1]))>height+guard)continue;
        const bitmap=this.cache.get(this.key(asset,tile.row,tile.column));
        if(!bitmap){this.enqueue(asset,tile.row,tile.column);continue;}
        edge.clearRect(0,0,span,span);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const neighbor=tiles.get((tile.row+dy)+'/'+(tile.column+dx));
          if(!neighbor)continue;
          const image=this.cache.get(this.key(asset,neighbor.row,neighbor.column));
          if(image)edge.drawImage(image,pad+dx*size,pad+dy*size);
          else this.enqueue(asset,neighbor.row,neighbor.column);
        }
        // Retain the exact original affine basis, including pixel centres.
        const a=point(...g.a),b=point(...g.b),bottom=point(...g.c);
        const vx=[(b[0]-a[0])/size,(b[1]-a[1])/size];
        const vy=[(bottom[0]-a[0])/size,(bottom[1]-a[1])/size];
        if(g.rows){
          const x=asset.origin.x+tile.column*size*r,y=asset.origin.y-tile.row*size*r;
          const rowPoint=i=>point(...(i>=0&&i<=size?g.rows[i]:move(x,y-i*r)));
          for(let row=0;row<span;row++){
            const top=rowPoint(row-pad),next=rowPoint(row-pad+1);
            ctx.save();ctx.transform(vx[0],vx[1],next[0]-top[0],next[1]-top[1],top[0]-pad*vx[0],top[1]-pad*vx[1]);
            ctx.drawImage(scratch,0,row,span,1,0,0,span,1);ctx.restore();
          }
        }else{
          ctx.save();ctx.transform(vx[0],vx[1],vy[0],vy[1],a[0]-pad*vx[0]-pad*vy[0],a[1]-pad*vx[1]-pad*vy[1]);
          ctx.drawImage(scratch,0,0);ctx.restore();
        }
      }
      ctx.restore();
    }
    ctx.save();ctx.globalCompositeOperation='destination-over';ctx.fillStyle='#dfe6dc';ctx.fillRect(0,0,width,height);ctx.restore();
    return surface;
  }
  bind(canvas){
    // Gesture ownership is limited to this imagery surface; browser zoom elsewhere is untouched.
    const point=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
    const reset=()=>{this.gesture={view:{...this.view},points:[...this.points.values()].map(p=>[...p])};};
    canvas.addEventListener('pointerdown',e=>{
      if(!this.d||e.button!==0)return;e.preventDefault();this.points.set(e.pointerId,point(e));reset();canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove',e=>{
      if(!this.points.has(e.pointerId))return;this.points.set(e.pointerId,point(e));
      const current=[...this.points.values()],start=this.gesture.points,v=this.gesture.view;
      if(current.length===1){this.view={...v,u:v.u-(current[0][0]-start[0][0])*v.scale,v:v.v-(current[0][1]-start[0][1])*v.scale};}
      else if(current.length>=2&&start.length>=2){
        const middle=p=>[(p[0][0]+p[1][0])/2,(p[0][1]+p[1][1])/2],a=middle(start),b=middle(current);
        const before=Math.hypot(start[0][0]-start[1][0],start[0][1]-start[1][1]),after=Math.hypot(current[0][0]-current[1][0],current[0][1]-current[1][1]);
        if(before>0&&after>0){const [w,h]=this.size(canvas),[min,max]=this.bounds();this.view=zoomAt(v,before/after,a[0],a[1],w,h,min,max);this.view.u-=(b[0]-a[0])*this.view.scale;this.view.v-=(b[1]-a[1])*this.view.scale;}
      }
      this.requestDraw();
    });
    const finish=e=>{this.points.delete(e.pointerId);if(this.points.size)reset();};
    canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);canvas.addEventListener('lostpointercapture',finish);
    canvas.addEventListener('wheel',e=>{if(!this.d)return;e.preventDefault();this.zoom(e.deltaY<0?1/1.2:1.2,canvas,...point(e));},{passive:false});
  }
  destroy(){
    this.disposed=true;this.observer.disconnect();if(this.frame)cancelAnimationFrame(this.frame);this.frame=null;this.queue=[];
    for(const bitmap of this.cache.values())bitmap.close();this.cache.clear();this.tileGeometryCache?.clear();
    if(this.edgeCanvas)this.edgeCanvas.width=this.edgeCanvas.height=0;
  }
}
