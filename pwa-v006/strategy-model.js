// Offline strategy lifecycle. Mirrors the accepted desktop rules without UI/storage.
import {planName} from './plan-model.js';
import {covered,route,shotKeys,retainWidths} from './shot-geometry.js';
import {distance} from './geo.js';

export function strategyState(plan,number){
  return structuredClone(plan.hole_strategies?.[number]??{items:[],primary_id:null,ever_confirmed:false});
}
export function selectedStrategy(state,id){
  if(id){const item=state.items.find(s=>s.id===id);if(!item)throw Error('Strategy not found. Reopen this hole.');return item;}
  return state.items.find(s=>s.id===state.primary_id)??state.items[0]??null;
}
export function validateAssessment(assessment,course,teeId,number){
  const hole=course.holes.find(h=>h.number===number),tee=hole?.tees.find(t=>t.tee_id===teeId);
  if(!tee)throw Error('The plan tee is unavailable in this course version.');
  const source={...course.imagery_sources.find(s=>s.id===hole.default_imagery_source_id),
    tiles:hole.imagery.find(i=>i.source_id===hole.default_imagery_source_id).tiles};
  const targets=assessment?.targets,widths=assessment?.miss_widths;
  if(!Array.isArray(targets)||targets.length>128)throw Error('A strategy supports at most 128 intermediate targets.');
  const ids=new Set();
  for(const p of targets){
    if(!p||Object.keys(p).sort().join(',')!=='id,lat,lon'||! /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(p.id)||ids.has(p.id)
      ||typeof p.lat!=='number'||typeof p.lon!=='number'||!covered(p,source))throw Error('Targets must have unique identities and remain within published imagery.');
    ids.add(p.id);
  }
  if(!widths||typeof widths!=='object'||Array.isArray(widths))throw Error('Invalid miss-width assessments.');
  const points=route(tee,targets,hole.green_centre),keys=shotKeys(targets),normalized={};
  for(const [key,value] of Object.entries(widths)){
    const i=keys.indexOf(key),limit=i<0?-1:2*distance(points[i],points[i+1]);
    if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>limit+1e-6)throw Error('Miss width must be between zero and twice the shot distance.');
    normalized[key]=Math.min(value,limit);
  }
  return {targets:structuredClone(targets),miss_widths:normalized};
}
export function applyStrategy(original,number,action,id,values={},options={}){
  if(!Number.isInteger(number)||number<1||number>18)throw Error('Choose a hole from 1 to 18.');
  const plan=structuredClone(original),state=strategyState(plan,number);
  let item=selectedStrategy(state,id);
  const timestamp=options.timestamp??new Date().toISOString();
  const create=source=>{
    let n=1;while(state.items.some(s=>s.name==='Strategy '+n))n++;
    const next={id:options.id??crypto.randomUUID(),name:source?[...source.name].slice(0,190).join('')+' (copy)':'Strategy '+n,
      working:source?structuredClone(source.working):{targets:[],miss_widths:{}},confirmed:null,confirmed_at:null};
    state.items.push(next);return next;
  };
  if(action==='create')item=create();
  else{
    if(!item&&['save','confirm'].includes(action))item=create();
    if(!item)throw Error('Create a strategy first.');
    if(action==='save')item.working={targets:structuredClone(values.targets),miss_widths:structuredClone(values.miss_widths??retainWidths(item.working.targets,values.targets,item.working.miss_widths))};
    else if(action==='duplicate')item=create(item);
    else if(action==='rename')item.name=planName(values.name);
    else if(action==='delete'){
      state.items.splice(state.items.indexOf(item),1);
      if(state.primary_id===item.id)state.primary_id=null;
      item=selectedStrategy(state);
    }else if(action==='confirm'){
      item.confirmed=structuredClone(item.working);item.confirmed_at=timestamp;
      if(!state.ever_confirmed)state.primary_id=item.id;
      state.ever_confirmed=true;
    }else if(action==='primary'||action==='discard'){
      if(!item.confirmed)throw Error('Only a confirmed strategy is eligible for this action.');
      if(action==='primary')state.primary_id=item.id;else item.working=structuredClone(item.confirmed);
    }else throw Error('Unsupported strategy action.');
  }
  plan.hole_strategies??={};plan.hole_strategies[number]=state;
  plan.revision++;plan.updated_at=timestamp;
  return {plan,strategyId:item?.id??null};
}
