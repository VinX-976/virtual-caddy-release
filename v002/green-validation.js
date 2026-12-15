// Reused CS-007R polygon validation/location; calculation bodies unchanged.
// Reusable ground-local green geometry. No imagery, DOM, GPS or stored derived points.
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
