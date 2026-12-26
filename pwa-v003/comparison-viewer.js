// Reusable visualization foundation: common oriented local metres, bounded native patches.
import {at,basis} from './hole-geometry.js';
export const PATCH=256;
export function worldPoint(d,u,v){return at(d,u-d.width/2,d.height/2-v);}
export function localPoint(d,x,y){const {right:r,up:u}=basis(d.angle),dx=x-d.centre_x,dy=y-d.centre_y;return [(dx*r[0]+dy*r[1])+d.width/2,d.height/2-(dx*u[0]+dy*u[1])];}
export function screenPoint(view,u,v,width,height){return [width/2+(u-view.u)/view.scale,height/2+(v-view.v)/view.scale];}
export function zoomAt(view,factor,x,y,width,height,min,max){const scale=Math.max(min,Math.min(max,view.scale*factor)),u=view.u+(x-width/2)*(view.scale-scale),v=view.v+(y-height/2)*(view.scale-scale);return {u,v,scale};}
export function composite(ctx,base,reference,mode,opacity,swipe){
  ctx.globalAlpha=1;ctx.drawImage(base,0,0);
  if(mode==='overlay'){ctx.globalAlpha=opacity;ctx.drawImage(reference,0,0);ctx.globalAlpha=1;}
  if(mode==='swipe'){ctx.save();ctx.beginPath();ctx.rect(ctx.canvas.width*swipe,0,ctx.canvas.width*(1-swipe),ctx.canvas.height);ctx.clip();ctx.drawImage(reference,0,0);ctx.restore();}
}
export class ComparisonViewer {
  constructor(left,right,callbacks,options={}){
    this.patchSize=options.patchSize||PATCH;
    this.maxCachedPatches=options.maxCachedPatches===256?256:128;
    this.canvases=[left,right];this.callbacks=callbacks;this.view={u:0,v:0,scale:1};this.mode='side';this.opacity=.5;this.swipe=.5;
    this.cache=new Map();this.waiting=new Set();this.queue=[];this.queued=new Set();this.failures=new Map();this.active=0;
    this.metrics={patches:0,cacheHits:0,inFlight:0};
    this.canvases.forEach(canvas=>this.bind(canvas));
    this.observer=new ResizeObserver(()=>this.requestDraw());this.canvases.forEach(c=>this.observer.observe(c));
  }
  configure(d,geometry,number,url,sources){this.d=d;this.geometry=geometry;this.number=number;this.url=url;this.sources=sources;this.queue=[];this.queued.clear();this.failures.clear();this.requestDraw();}
  size(canvas){const rect=canvas.getBoundingClientRect();return [Math.max(1,Math.round(rect.width)),Math.max(1,Math.round(rect.height))];}
  fit(){if(!this.d)return;const [w,h]=this.size(this.canvases[0]);this.view={u:this.d.width/2,v:this.d.height/2,scale:Math.max(this.d.width/Math.max(1,w-40),this.d.height/Math.max(1,h-40))};this.requestDraw();}
  bounds(){const resolutions=this.sources.filter(s=>s?.available&&Number.isFinite(s.resolution)&&s.resolution>0).map(s=>s.resolution);return [Math.max(.00001,(resolutions.length?Math.min(...resolutions):.1)/8),Math.max(100,this.d.width,this.d.height)];}
  zoom(factor,canvas=this.canvases[0],x=null,y=null){if(!this.d)return;const [w,h]=this.size(canvas),[min,max]=this.bounds();this.view=zoomAt(this.view,factor,x??w/2,y??h/2,w,h,min,max);this.requestDraw();}
  native(source){if(source?.resolution){this.view={...this.view,scale:source.resolution};this.requestDraw();}}
  requestDraw(){if(this.frame)return;this.frame=requestAnimationFrame(()=>{this.frame=null;this.draw();});}
  key(asset,row,column){return `${asset.id}/${asset.render_key}/${this.geometry}/${this.view.scale}/${row}/${column}`;}
  enqueue(asset,row,column){
    const key=this.key(asset,row,column);if(this.cache.has(key)||this.waiting.has(key)||this.queued.has(key)||this.failures.has(key))return;
    this.queue.push({key,url:this.callbacks.patchUrl?.(asset,row,column,this.view.scale)||`${this.url}/${this.number}/tiles/${asset.id}/${row}/${column}?scale=${this.view.scale}&geometry=${this.geometry}&alignment=${asset.alignment_key||'original'}`});this.queued.add(key);this.pump();
  }
  pump(){
    while(this.active<6&&this.queue.length){const item=this.queue.shift();this.queued.delete(item.key);this.waiting.add(item.key);this.active++;
      fetch(item.url).then(async response=>{
        if(!response.ok){let message='Local comparison resource unavailable';try{message=(await response.json()).error||message;}catch(_){}throw Error(message);}
        const info=JSON.parse(response.headers.get('X-Comparison-Patch'));const bitmap=await createImageBitmap(await response.blob());
        this.cache.set(item.key,bitmap);this.metrics.patches++;if(info.cache==='hit')this.metrics.cacheHits++;
        while(this.cache.size>this.maxCachedPatches){const oldest=this.cache.keys().next().value;this.cache.get(oldest).close();this.cache.delete(oldest);}
      }).catch(error=>this.failures.set(item.key,error.message)).finally(()=>{this.active--;this.waiting.delete(item.key);this.pump();this.requestDraw();});
    }
  }
  layer(asset,width,height){
    const surface=document.createElement('canvas');surface.width=width;surface.height=height;const ctx=surface.getContext('2d');ctx.imageSmoothingEnabled=false;
    const square=16;for(let y=0;y<height;y+=square)for(let x=0;x<width;x+=square){ctx.fillStyle=((x/square+y/square)%2)?'#d5ddd5':'#eef1eb';ctx.fillRect(x,y,square,square);}
    if(!asset?.available||!this.d)return surface;
    const scale=this.view.scale,span=this.patchSize*scale,left=this.view.u-width*scale/2,top=this.view.v-height*scale/2;
    const firstCol=Math.max(0,Math.floor(left/span)),lastCol=Math.min(Math.ceil(this.d.width/span)-1,Math.floor((left+width*scale)/span));
    const firstRow=Math.max(0,Math.floor(top/span)),lastRow=Math.min(Math.ceil(this.d.height/span)-1,Math.floor((top+height*scale)/span));
    for(let row=firstRow;row<=lastRow;row++)for(let col=firstCol;col<=lastCol;col++){
      const key=this.key(asset,row,col),bitmap=this.cache.get(key);if(bitmap){ctx.drawImage(bitmap,(col*span-left)/scale,(row*span-top)/scale);}
      else this.enqueue(asset,row,col);
    }
    return surface;
  }
  draw(){
    if(!this.d)return;
    const [left,right]=this.canvases;
    for(const canvas of this.canvases){
      if(canvas===right&&this.mode!=='side')continue;
      const [width,height]=this.size(canvas);canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
      if(canvas===right)ctx.drawImage(this.layer(this.sources[1],width,height),0,0);
      else if(this.mode==='overlay'||this.mode==='swipe')composite(ctx,this.layer(this.sources[0],width,height),this.layer(this.sources[1],width,height),this.mode,this.opacity,this.swipe);
      else ctx.drawImage(this.layer(this.sources[0],width,height),0,0);

    }
    this.callbacks.draw?.();
    this.metrics.inFlight=this.active+this.queue.length;this.callbacks.status?.(this.metrics,[...this.failures.values()][0]);
  }
  bind(canvas){
    let drag=null;
    const point=event=>{const r=canvas.getBoundingClientRect();return [event.clientX-r.left,event.clientY-r.top];};
    canvas.addEventListener('wheel',event=>{event.preventDefault();const [x,y]=point(event);this.zoom(event.deltaY<0?1/1.4:1.4,canvas,x,y);},{passive:false});
    canvas.addEventListener('pointerdown',event=>{
      if(!this.d||event.button!==0)return;const [x,y]=point(event);
      drag={x,y,view:{...this.view},moved:false};canvas.setPointerCapture(event.pointerId);event.preventDefault();
    });
    canvas.addEventListener('pointermove',event=>{
      if(!drag)return;const [x,y]=point(event);if(Math.hypot(x-drag.x,y-drag.y)>3)drag.moved=true;
      if(drag.moved)this.view={...drag.view,u:drag.view.u-(x-drag.x)*drag.view.scale,v:drag.view.v-(y-drag.y)*drag.view.scale};
      this.requestDraw();
    });
    canvas.addEventListener('pointerup',event=>{
      if(!drag)return;const [x,y]=point(event),[w,h]=this.size(canvas);
      if(!drag.moved)this.callbacks.inspect?.(worldPoint(this.d,this.view.u+(x-w/2)*this.view.scale,this.view.v+(y-h/2)*this.view.scale),this.canvases.indexOf(canvas));
      drag=null;
    });
    canvas.addEventListener('pointercancel',()=>drag=null);
  }
}
