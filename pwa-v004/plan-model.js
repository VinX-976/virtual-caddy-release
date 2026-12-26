// Shared browser planning rules; storage and presentation are supplied by callers.
export const STATUSES = ['Not started', 'In progress', 'No primary', 'Confirmed', 'Unconfirmed changes'];
export function planName(value) {
  const text=String(value??'').trim();
  if(!text || [...text].length>200 || [...text].some(c=>c.codePointAt(0)<32))throw Error('Enter a plan name of 1–200 characters without control characters.');
  return text;
}
export function createPlan(course,teeId,title,options={}) {
  if(course.scorecard.hole_count!==18)throw Error('Round Plans require an 18-hole published course.');
  if(!course.scorecard.tees.some(t=>t.id===teeId))throw Error('Choose a tee from this course scorecard.');
  const timestamp=options.timestamp??new Date().toISOString();
  return {format_version:1,id:options.id??crypto.randomUUID(),name:planName(title),course_id:course.course.id,
    course_content_version:course.content_version,tee_id:teeId,last_hole:1,revision:1,created_at:timestamp,updated_at:timestamp};
}
export function changePlan(original,action,value,options={}) {
  const plan=structuredClone(original),timestamp=options.timestamp??new Date().toISOString();
  if(action==='rename'){plan.name=planName(value);plan.revision++;}
  else if(action==='duplicate'){
    plan.id=options.id??crypto.randomUUID();plan.name=planName([...plan.name].slice(0,193).join('')+' (copy)');
    plan.revision=1;plan.created_at=timestamp;
  }else throw Error('Unsupported Round Plan action.');
  plan.updated_at=timestamp;return plan;
}
function same(a,b) {
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&same(a[k],b[k]));
}
export function score(working,par) {const shots=working.targets.length+1;return {shots,putts:2,score:shots+2,relative:shots+2-par};}
export function summary(plan,course) {
  const holes=course.scorecard.holes.map(h=>{
    const state=plan.hole_strategies?.[h.number]??{items:[],primary_id:null};
    const primary=state.items.find(s=>s.id===state.primary_id&&s.confirmed!=null);
    const pending=s=>s.confirmed!=null&&!same(s.working,s.confirmed);
    let status;
    if(primary)status=pending(primary)?'Unconfirmed changes':'Confirmed';
    else if(state.items.some(s=>s.confirmed!=null))status='No primary';
    else status=state.items.length?'In progress':'Not started';
    return {number:h.number,status,status_index:STATUSES.indexOf(status),count:state.items.length,
      strategies:state.items.map(s=>({id:s.id,name:s.name,primary:s.id===state.primary_id,confirmed:s.confirmed!=null?score(s.confirmed,h.par):null,proposed:score(s.working,h.par),pending:pending(s)})),
      planned:primary?score(primary.confirmed,h.par):null};
  });
  const totals=(a,b)=>{
    const planned=holes.slice(a,b).map(h=>h.planned).filter(Boolean);
    return Object.fromEntries(['shots','putts','score','relative'].map(k=>[k,planned.length?planned.reduce((total,p)=>total+p[k],0):null]));
  };
  const planned=holes.filter(h=>h.planned).length;
  return {holes,planned,status:planned===18?'Complete':'Draft',totals:[totals(0,9),totals(9,18),totals(0,18)],
    breakdown:Object.fromEntries(STATUSES.map(label=>[label,holes.filter(h=>h.status===label).length]))};
}
export function relative(value){return value==null?'—':value===0?'E':value>0?'+'+value:String(value);}
