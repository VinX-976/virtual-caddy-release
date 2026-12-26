// Reusable ground-local green geometry. No imagery, DOM, GPS or stored derived points.
import {route} from './geography-measurements.js';
import {distance} from './geo.js';
import {METRES_PER_YARD} from './units.js';
export const GREEN_TOLERANCE=.001,MAX_GREEN_VERTICES=256,MAX_GREEN_SPAN=2000;
const R=6371008.8,rad=Math.PI/180;
export function validCoordinate(p){return p&&typeof p.lat==='number'&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=85.05112878&&typeof p.lon==='number'&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180;}
export function localMetric(p,anchor){const longitude=((p.lon-anchor.lon+180)%360+360)%360-180;return [R*longitude*rad*Math.cos(anchor.lat*rad),R*(p.lat-anchor.lat)*rad];}
export function geographicMetric(p,anchor){return {lat:anchor.lat+p[1]/R/rad,lon:((anchor.lon+p[0]/(R*Math.cos(anchor.lat*rad))/rad+180)%360+360)%360-180};}
const last=array=>array[array.length-1];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],cross=(a,b)=>a[0]*b[1]-a[1]*b[0],norm=p=>Math.hypot(...p);
function onSegment(p,a,b){const ab=sub(b,a),length=norm(ab),ap=sub(p,a),dot=(ap[0]*ab[0]+ap[1]*ab[1])/length;return length>GREEN_TOLERANCE&&Math.abs(cross(ap,ab))/length<=GREEN_TOLERANCE&&dot>=-GREEN_TOLERANCE&&dot<=length+GREEN_TOLERANCE;}
function intersects(a,b,c,d){if([[a,c,d],[b,c,d],[c,a,b],[d,a,b]].some(v=>onSegment(...v)))return true;const ab=sub(b,a),cd=sub(d,c);return cross(ab,sub(c,a))*cross(ab,sub(d,a))<0&&cross(cd,sub(a,c))*cross(cd,sub(b,c))<0;}
export function validateGreen(vertices){
 const invalid=error=>({valid:false,error,vertices:[]});
 if(!Array.isArray(vertices)||vertices.length<3||vertices.length>MAX_GREEN_VERTICES+1||!vertices.every(validCoordinate))return invalid('Outline needs 3–256 finite WGS84 vertices.');
 vertices=vertices.map(p=>({lat:p.lat,lon:p.lon}));if(norm(localMetric(last(vertices),vertices[0]))<=GREEN_TOLERANCE)vertices.pop();
 if(vertices.length<3||vertices.length>MAX_GREEN_VERTICES)return invalid('Outline needs at least three distinct vertices.');
 const xy=vertices.map(p=>localMetric(p,vertices[0])),n=xy.length;
 if(xy.some(p=>norm(p)>MAX_GREEN_SPAN))return invalid('Outline exceeds the 2 km local green domain.');
 for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)if(norm(sub(xy[i],xy[j]))<=GREEN_TOLERANCE)return invalid('Outline has duplicate vertices.');
 const area=Math.abs(xy.reduce((sum,p,i)=>sum+cross(p,xy[(i+1)%n]),0))/2;if(area<=.01)return invalid('Outline has zero or negligible area (minimum 0.01 m²).');
 for(let i=0;i<n;i++){
  const a=xy[i],b=xy[(i+1)%n],c=xy[(i+2)%n];if(onSegment(c,a,b)||onSegment(a,b,c))return invalid('Adjacent boundary segments overlap.');
  for(let j=i+1;j<n;j++){if(j===i+1||(i===0&&j===n-1))continue;if(intersects(a,b,xy[j],xy[(j+1)%n]))return invalid('Outline intersects itself.');}
 }
 return {valid:true,vertices,area};
}
export function greenLocation(point,vertices){
 if(!validCoordinate(point)||!vertices?.length)return 'outside';
 const xy=vertices.map(p=>localMetric(p,vertices[0])),q=localMetric(point,vertices[0]);let inside=false;
 for(let i=0;i<xy.length;i++){const a=xy[i],b=xy[(i+1)%xy.length];if(onSegment(q,a,b))return 'boundary';if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}
 return inside?'inside':'outside';
}
export function dynamicGreen(vertices,centre,origin){
 const unavailable=reason=>({state:'unavailable',reason});
 const polygon=validateGreen(vertices);if(!polygon.valid)return unavailable(polygon.error);
 if(!validCoordinate(centre))return unavailable('Define Green Centre.');
 if(greenLocation(centre,polygon.vertices)!=='inside')return unavailable('Green Centre must be strictly inside the outline.');
 if(!validCoordinate(origin))return unavailable('No valid approach origin.');
 const from=localMetric(origin,centre),length=norm(from);
 if(length<=GREEN_TOLERANCE)return unavailable('Approach origin coincides with Green Centre; direction unavailable.');
 const originLocation=greenLocation(origin,polygon.vertices);
 if(originLocation!=='outside')return {state:'on-green',reason:'Approach origin is on or inside the green; ordinary approach front/back distances are unavailable.'};
 const direction=from.map(v=>-v/length),xy=polygon.vertices.map(p=>localMetric(p,centre)),hits=[];
 for(let i=0;i<xy.length;i++){
  const a=xy[i],b=xy[(i+1)%xy.length],edge=sub(b,a),denominator=cross(direction,edge);
  if(Math.abs(denominator)<=1e-12*norm(edge)){
   if(Math.abs(cross(a,direction))<=GREEN_TOLERANCE)return unavailable('Approach line coincides with a boundary segment; adjust the reference direction.');
   continue;
  }
  const along=cross(a,edge)/denominator,fraction=cross(a,direction)/denominator;
  const tolerance=GREEN_TOLERANCE/norm(edge);if(fraction>=-tolerance&&fraction<=1+tolerance)hits.push(along);
 }
 const intersections=hits.sort((a,b)=>a-b).filter((t,i,array)=>i===0||Math.abs(t-array[i-1])>GREEN_TOLERANCE);
 // Strict Centre-inside means nearest boundary on either side bounds its interior interval.
 // Do not span other disconnected intervals of a concave outline.
 const before=last(intersections.filter(t=>t<-GREEN_TOLERANCE)),after=intersections.find(t=>t>GREEN_TOLERANCE);
 if(before===undefined||after===undefined)return unavailable('No reliable centre-containing boundary interval.');
 const start=geographicMetric(direction.map(v=>v*before),centre),end=geographicMetric(direction.map(v=>v*after),centre);
 if(!validCoordinate(start)||!validCoordinate(end))return unavailable('Derived point outside supported geographic domain.');
 return {state:'available',start,end,intersections:intersections.length,frontDepth:distance(start,centre),backDepth:distance(centre,end),depth:distance(start,centre)+distance(centre,end),startDistance:distance(origin,start),centreDistance:distance(origin,centre),endDistance:distance(origin,end)};
}
export function referenceApproach(points,tees,official){
 const turns=points.filter(p=>p.kind==='turn').sort((a,b)=>a.sequence-b.sequence);
 if(turns.length)return {origin:last(turns),label:'Last turning point · TP'+turns.length,fallback:false};
 if(!tees.length)return {origin:null,label:'No positioned scorecard tee',fallback:false};
 const metres=t=>{const v=official?.[t.id];return v?.m!=null?v.m:v?.yd!=null?v.yd*METRES_PER_YARD:null;};
 const complete=tees.every(t=>Number.isFinite(metres(t))&&metres(t)>0);
 const ranked=[...tees].sort((a,b)=>(complete?metres(a)-metres(b):0)||a.display_order-b.display_order||a.id.localeCompare(b.id));
 const preferred=ranked.length%2?Math.floor(ranked.length/2):1;
 const candidates=ranked.map((t,index)=>({t,index})).sort((a,b)=>Math.abs(a.index-preferred)-Math.abs(b.index-preferred)||a.index-b.index);
 for(const {t,index} of candidates){const point=points.find(p=>p.kind==='tee'&&p.tee_id===t.id&&validCoordinate(p));if(point)return {origin:point,label:t.name+' Tee'+(!complete?' · scorecard-order fallback':'')+(index!==preferred?' · available alternative':''),tee_id:t.id,fallback:!complete};}
 return {origin:null,label:'No positioned scorecard tee'+(!complete?' · scorecard-order fallback':''),fallback:!complete};
}

// Full reference visualization uses the same tee selection and ordered route as measurements.
// The green intersection origin remains referenceApproach's final approach segment.
export function referenceRoute(points,tees,official){
 const representative=referenceApproach(points.filter(p=>p.kind!=='turn'),tees,official);
 return representative.tee_id?route(points,representative.tee_id):[];
}
