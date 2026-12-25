import {distance} from './geo.js';
import {METRES_PER_YARD} from './units.js';
// WGS84 distances use the validated shared spherical engine, never projected lengths.
export function route(points,teeId){const tee=points.find(p=>p.kind==='tee'&&p.tee_id===teeId),centre=points.find(p=>p.kind==='centre');return tee&&centre?[tee,...points.filter(p=>p.kind==='turn').sort((a,b)=>a.sequence-b.sequence),centre]:[];}
export function measure(points,teeId){const path=route(points,teeId);return path.length?path.slice(1).reduce((sum,p,i)=>sum+distance(path[i],p),0):null;}
export function official(values,unit){if(values?.[unit]!=null)return values[unit];const other=unit==='yd'?'m':'yd';return values?.[other]==null?null:unit==='yd'?values.m/METRES_PER_YARD:values.yd*METRES_PER_YARD;}
export function comparison(points,teeId,values,unit){const metres=measure(points,teeId),measured=metres==null?null:unit==='yd'?metres/METRES_PER_YARD:metres,value=official(values,unit);return {measured,official:value,difference:measured==null||value==null?null:measured-value};}
export function renumber(points){points.filter(p=>p.kind==='turn').sort((a,b)=>a.sequence-b.sequence).forEach((p,i)=>p.sequence=i);}
export function insertTurn(points,point,index){for(const p of points)if(p.kind==='turn'&&p.sequence>=index)p.sequence++;points.push({...point,kind:'turn',tee_id:null,sequence:index});}
export function reorder(points,id,delta){const a=points.find(p=>p.id===id),b=points.find(p=>p.kind==='turn'&&p.sequence===a.sequence+delta);if(b)[a.sequence,b.sequence]=[b.sequence,a.sequence];}
