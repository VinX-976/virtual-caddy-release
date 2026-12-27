// Shared browser route operations; WGS84, no DOM/storage/provider dependencies.
import {distance} from './geo.js';
const R = 6378137, RAD = Math.PI / 180;
export function projected(p) {return [R * p.lon * RAD, R * Math.log(Math.tan(Math.PI / 4 + p.lat * RAD / 2))];}
export function geographic([x,y]) {return {lat:(2*Math.atan(Math.exp(y/R))-Math.PI/2)/RAD, lon:x/R/RAD};}
export function route(tee, targets, green) {return [tee, ...targets, green];}
export function lengths(tee, targets, green) {const points=route(tee,targets,green);return points.slice(1).map((p,i)=>distance(points[i],p));}
export function midpoint(a,b) {
  const p=a.lat*RAD,q=b.lat*RAD,d=(b.lon-a.lon)*RAD;
  const x=Math.cos(q)*Math.cos(d),y=Math.cos(q)*Math.sin(d);
  return {lat:Math.atan2(Math.sin(p)+Math.sin(q),Math.hypot(Math.cos(p)+x,y))/RAD,
    lon:((a.lon+Math.atan2(y,Math.cos(p)+x)/RAD+540)%360)-180};
}
export function covered(point,source) {
  if (!point || !Number.isFinite(point.lat) || Math.abs(point.lat)>85.05112878 || !Number.isFinite(point.lon) || Math.abs(point.lon)>180) return false;
  const [x,y]=projected(point),span=source.resolution*source.tile_size;
  const row=Math.floor((source.origin.y-y)/span),column=Math.floor((x-source.origin.x)/span);
  return source.tiles.some(t=>t.row===row&&t.column===column);
}
export function insertTarget(tee,targets,green,index,id) {
  if (!Number.isInteger(index)||index<0||index>targets.length) throw Error('Select a shot first.');
  if (targets.length>=128) throw Error('This draft supports at most 128 targets.');
  const points=route(tee,targets,green),result=structuredClone(targets);
  result.splice(index,0,{id,...midpoint(points[index],points[index+1])});return result;
}
export function removeTarget(targets,index) {
  if (!Number.isInteger(index)||index<0||index>=targets.length) throw Error('The final green endpoint cannot be removed.');
  const result=structuredClone(targets);result.splice(index,1);return result;
}

// Stable directed edge identities preserve assessments on unaffected shots.
export function shotKeys(targets) {
  const ids=['tee',...targets.map(p=>p.id),'green'];return ids.slice(1).map((id,i)=>`${ids[i]}:${id}`);
}
export function retainWidths(before,after,widths) {
  const points=targets=>[{id:'tee'},...targets,{id:'green'}],a=points(before),b=points(after),old=new Map();
  a.slice(1).forEach((p,i)=>old.set(`${a[i].id}:${p.id}`,[a[i],p]));
  const result={};b.slice(1).forEach((p,i)=>{
    const key=`${b[i].id}:${p.id}`,previous=old.get(key);
    if(Object.prototype.hasOwnProperty.call(widths,key)&&previous&&[0,1].every(j=>previous[j].lat===[b[i],p][j].lat&&previous[j].lon===[b[i],p][j].lon))result[key]=widths[key];
  });return result;
}
