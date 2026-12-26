// Reuse the accepted bounded native-tile queue and oriented pan/zoom foundation.
import {ComparisonViewer,localPoint,screenPoint} from './comparison-viewer.js';
import {translateWorld} from './alignment-navigation.js';
export class PackageViewer extends ComparisonViewer {
  tileGeometry(asset,tile){
    this.tileGeometryCache??=new Map();
    const key=this.key(asset,tile.row,tile.column);if(this.tileGeometryCache.has(key))return this.tileGeometryCache.get(key);
    const size=asset.tile_size,r=asset.resolution,x=asset.origin.x+tile.column*size*r,y=asset.origin.y-tile.row*size*r;
    const move=(xx,yy)=>asset.correction?translateWorld(xx,yy,asset.correction,asset.correction.anchor):[xx,yy];
    const a=move(x,y),b=move(x+size*r,y),c=move(x,y-size*r),d=move(x+size*r,y-size*r);
    let rows=null,error=0;
    if(asset.correction?.north){
      rows=Array.from({length:size+1},(_,i)=>move(x,y-i*r));
      error=Math.max(...rows.map((p,i)=>Math.abs(p[1]-(a[1]+(c[1]-a[1])*i/size))/r));
      // A fast affine is allowed only after checking every native row boundary
      // against the accepted exact transform at the existing 1e-7 pixel tolerance.
      if(error<=1e-7)rows=null;
    }
    const result={a,b,c,d,rows,error};this.tileGeometryCache.set(key,result);return result;
  }
  key(asset,row,column) {return `${this.geometry}/${asset.id}/${row}/${column}`;}
  draw() {
    if(!this.d)return;
    const canvas=this.canvases[0],[width,height]=this.size(canvas);
    this.layer(this.sources[0],width,height,canvas);
    this.callbacks.draw?.();
    this.metrics.inFlight=this.active+this.queue.length;
    this.callbacks.status?.(this.metrics,[...this.failures.values()][0]);
  }
  layer(asset,width,height,surface=null) {
    surface??=document.createElement('canvas');
    if(surface.width!==width)surface.width=width;
    if(surface.height!==height)surface.height=height;
    const ctx=surface.getContext('2d');ctx.fillStyle='#dfe6dc';ctx.fillRect(0,0,width,height);ctx.imageSmoothingEnabled=false;
    if(!asset||!this.d)return surface;
    const size=asset.tile_size;
    const point=(x,y)=>screenPoint(this.view,...localPoint(this.d,x,y),width,height);
    // Match Studio's prepared-hole mask; native boundary tiles remain unchanged.
    const topLeft=screenPoint(this.view,0,0,width,height);
    ctx.save();ctx.beginPath();ctx.rect(topLeft[0],topLeft[1],this.d.width/this.view.scale,this.d.height/this.view.scale);ctx.clip();
    for(const tile of asset.tiles){
      const geometry=this.tileGeometry(asset,tile);
      const a=point(...geometry.a),b=point(...geometry.b),c=point(...geometry.c),d=point(...geometry.d);
      if(Math.max(a[0],b[0],c[0],d[0])<0||Math.min(a[0],b[0],c[0],d[0])>width||Math.max(a[1],b[1],c[1],d[1])<0||Math.min(a[1],b[1],c[1],d[1])>height)continue;
      const bitmap=this.cache.get(this.key(asset,tile.row,tile.column));
      if(!bitmap){this.enqueue(asset,tile.row,tile.column);continue;}
      if(geometry.rows){
        for(let row=0;row<size;row++){
          const top=point(...geometry.rows[row]),bottom=point(...geometry.rows[row+1]);
          ctx.save();ctx.transform((b[0]-a[0])/size,(b[1]-a[1])/size,bottom[0]-top[0],bottom[1]-top[1],top[0],top[1]);
          ctx.drawImage(bitmap,0,row,size,1,0,0,size,1);ctx.restore();
        }
      }else{
        ctx.save();ctx.transform((b[0]-a[0])/size,(b[1]-a[1])/size,(c[0]-a[0])/size,(c[1]-a[1])/size,a[0],a[1]);ctx.drawImage(bitmap,0,0);ctx.restore();
      }
    }
    ctx.restore();
    return surface;
  }
}
