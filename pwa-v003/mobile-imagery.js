// Shared package imagery surface. No course/plan persistence or strategy behavior.
import {PackageViewer} from './package-viewer.js';
import {worldPoint,localPoint,screenPoint,zoomAt} from './comparison-viewer.js';
import {projected,geographic} from './shot-geometry.js';
export class MobileImagery extends PackageViewer {
  constructor(canvas,loadTile,changed,error){
    super(canvas,document.createElement('canvas'),{draw:changed,status:(_metrics,message)=>{if(message)error(message);}});
    this.loadTile=loadTile;this.points=new Map();this.disposed=false;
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
  }
}
