// Planar EPSG:3857 geometry only. Geographic projection stays in existing Leaflet.
export function basis(angle) { const a=angle*Math.PI/180; return {right:[Math.cos(a),-Math.sin(a)],up:[Math.sin(a),Math.cos(a)]}; }
export function at(d,x,y) { const {right:r,up:u}=basis(d.angle);return [d.centre_x+x*r[0]+y*u[0],d.centre_y+x*r[1]+y*u[1]]; }
export function corners(d) { return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>at(d,x*d.width/2,y*d.height/2)); }
export function proposal(t,g) { const dx=g[0]-t[0],dy=g[1]-t[1],s=Math.hypot(dx,dy);if(s<1)throw Error('Place tee and green at least one projected metre apart.');return {crs:'EPSG:3857',centre_x:(t[0]+g[0])/2,centre_y:(t[1]+g[1])/2,width:Math.max(60,s*.45),height:Math.max(60,s+2*Math.max(20,s*.15)),angle:(Math.atan2(dx,dy)*180/Math.PI+360)%360,tee_x:t[0],tee_y:t[1],green_x:g[0],green_y:g[1]}; }
export function resize(d,sx,sy,p) { const {right:r,up:u}=basis(d.angle),op=at(d,-sx*d.width/2,-sy*d.height/2),dx=p[0]-op[0],dy=p[1]-op[1];const width=sx?Math.max(1,sx*(dx*r[0]+dy*r[1])):d.width,height=sy?Math.max(1,sy*(dx*u[0]+dy*u[1])):d.height;return {...d,width,height,centre_x:op[0]+sx*width/2*r[0]+sy*height/2*u[0],centre_y:op[1]+sx*width/2*r[1]+sy*height/2*u[1]}; }
export function warnings(d) { const {right:r,up:u}=basis(d.angle),messages=[];for(const label of ['tee','green']){const dx=d[label+'_x']-d.centre_x,dy=d[label+'_y']-d.centre_y;if(Math.abs(dx*r[0]+dy*r[1])>d.width/2+1e-7||Math.abs(dx*u[0]+dy*u[1])>d.height/2+1e-7)messages.push(`${label==='tee'?'Tee':'Green'} orientation reference is outside the selection.`);}if((d.green_x-d.tee_x)*u[0]+(d.green_y-d.tee_y)*u[1]<=0)messages.push('Playing direction is reversed: green is not above tee. Adjust rotation before saving.');return messages; }

// Identification labels are deliberately independent of the selection rectangle.
export function numberPosition(d) {
  return d.number_x != null && d.number_y != null
    ? [d.number_x,d.number_y]
    : [(d.tee_x+d.green_x)/2,(d.tee_y+d.green_y)/2];
}
