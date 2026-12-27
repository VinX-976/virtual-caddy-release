// Physical ground distances on the same sphere as geo.js. No DOM or persistence.
import {distance} from './geo.js';
import {METRES_PER_YARD} from './units.js';
const R=6371008.8,RAD=Math.PI/180;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export function bearing(a,b){
  const p=a.lat*RAD,q=b.lat*RAD,d=(b.lon-a.lon)*RAD;
  return Math.atan2(Math.sin(d)*Math.cos(q),Math.cos(p)*Math.sin(q)-Math.sin(p)*Math.cos(q)*Math.cos(d));
}
export function destination(origin,angle,metres){
  if(!metres)return {lat:origin.lat,lon:origin.lon};
  const p=origin.lat*RAD,d=metres/R;
  const q=Math.asin(clamp(Math.sin(p)*Math.cos(d)+Math.cos(p)*Math.sin(d)*Math.cos(angle),-1,1));
  const lon=origin.lon*RAD+Math.atan2(Math.sin(angle)*Math.sin(d)*Math.cos(p),Math.cos(d)-Math.sin(p)*Math.sin(q));
  return {lat:q/RAD,lon:((lon/RAD+540)%360)-180};
}
export function defaultWidth(radius){return Math.min(30*METRES_PER_YARD,Math.max(0,radius));}
export function arc(origin,target,definedWidth){
  const radius=distance(origin,target),direction=bearing(origin,target);
  const width=clamp(definedWidth??defaultWidth(radius),0,2*radius);
  const angle=radius?Math.asin(clamp(Math.sin(width/(2*R))/Math.sin(radius/R),0,1)):0;
  const points=Array.from({length:97},(_,i)=>destination(origin,direction-angle+2*angle*i/96,radius));
  return {radius,width,direction,angle,points,handles:[points[0],points[points.length-1]]};
}
export function widthAt(origin,target,pointer){
  const radius=distance(origin,target);if(!radius)return 0;
  const delta=bearing(origin,pointer)-bearing(origin,target);
  const angle=Math.min(Math.PI/2,Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta))));
  return clamp(2*R*Math.asin(clamp(Math.sin(radius/R)*Math.sin(angle),0,1)),0,2*radius);
}
