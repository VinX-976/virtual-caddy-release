import {applyStrategy,validateAssessment} from './strategy-model.js';
import {createPlan,changePlan} from './plan-model.js';
export const DATABASE='virtual-caddy-pwa';
export const COURSE_IN_USE='This course cannot be deleted because it has associated Round Plans. Please delete all Round Plans for this course before deleting the course.';
const STORES=['courses','versions','plans'];
function open() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DATABASE,1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore('courses',{keyPath:'id'});
      db.createObjectStore('versions',{keyPath:['course_id','content_version']}).createIndex('course_id','course_id');
      db.createObjectStore('plans',{keyPath:'id'}).createIndex('course_id','course_id');
    };
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();resolve(db);};
    request.onerror=()=>reject(Error('Local storage could not be opened. Existing data is retained.'));
    request.onblocked=()=>reject(Error('Close other Virtual Caddy windows and try again.'));
  });
}
async function run(mode,work) {
  const db=await open();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORES,mode);let result,error;
    const fail=message=>{error=message instanceof Error?message:Error(message);tx.abort();};
    tx.oncomplete=()=>resolve(result);
    tx.onabort=tx.onerror=()=>reject(error||Error('Local storage operation failed. Existing data is retained.'));
    try{work(tx,value=>{result=value;},fail);}catch(caught){fail(caught);}
  });}finally{db.close();}
}
function cleanup(tx,courseId,currentVersion) {
  const plans=tx.objectStore('plans').index('course_id').getAll(courseId);
  plans.onsuccess=()=>{
    const keep=new Set([currentVersion,...plans.result.map(p=>p.course_content_version)]);
    const versions=tx.objectStore('versions'),request=versions.index('course_id').getAll(courseId);
    request.onsuccess=()=>{for(const version of request.result)if(!keep.has(version.content_version))versions.delete([courseId,version.content_version]);};
  };
}
export function loadLibrary(){return run('readonly',(tx,done)=>{
  const courses=tx.objectStore('courses').getAll(),versions=tx.objectStore('versions').getAll(),plans=tx.objectStore('plans').getAll();
  plans.onsuccess=()=>done({courses:courses.result,versions:versions.result,plans:plans.result});
});}
// The bundle comes only from full package validation, before starting this transaction.
export function activateCourse(bundle,blob,expectedCurrent){return run('readwrite',(tx,done,fail)=>{
  const id=bundle.course.course.id,version=bundle.course.content_version,courses=tx.objectStore('courses'),versions=tx.objectStore('versions');
  const request=courses.get(id);
  request.onsuccess=()=>{
    const current=request.result?.current_version??null;
    if(current===version){done({identical:true});return;}
    if(current!==expectedCurrent){fail('The current course changed in another window. Review the import again.');return;}
    const existing=versions.get([id,version]);
    existing.onsuccess=()=>{
      if(!existing.result)versions.add({course_id:id,content_version:version,metadata:bundle.course,blob,sha256:bundle.archiveSha256});
      courses.put({id,current_version:version});cleanup(tx,id,version);done({identical:false});
    };
  };
});}
export function deleteCourse(courseId,expectedCurrent){return run('readwrite',(tx,done,fail)=>{
  const request=tx.objectStore('plans').index('course_id').count(courseId);
  request.onsuccess=()=>{
    if(request.result){fail(COURSE_IN_USE);return;}
    const courses=tx.objectStore('courses'),current=courses.get(courseId);
    current.onsuccess=()=>{
      if(!current.result||current.result.current_version!==expectedCurrent){fail('The course changed. Reopen it before deleting.');return;}
      const versions=tx.objectStore('versions'),all=versions.index('course_id').getAll(courseId);
      all.onsuccess=()=>{for(const v of all.result)versions.delete([courseId,v.content_version]);courses.delete(courseId);done();};
    };
  };
});}
export function saveNewPlan(courseId,expectedVersion,teeId,title){return run('readwrite',(tx,done,fail)=>{
  const current=tx.objectStore('courses').get(courseId);
  current.onsuccess=()=>{
    if(!current.result||current.result.current_version!==expectedVersion){fail('The course changed. Review the scorecard and tee selection again.');return;}
    const version=tx.objectStore('versions').get([courseId,expectedVersion]);
    version.onsuccess=()=>{
      if(!version.result){fail('The selected course version is unavailable.');return;}
      try{const plan=createPlan(version.result.metadata,teeId,title);tx.objectStore('plans').add(plan);done(plan);}catch(error){fail(error);}
    };
  };
});}
export function managePlan(id,revision,action,title){return run('readwrite',(tx,done,fail)=>{
  const plans=tx.objectStore('plans'),request=plans.get(id);
  request.onsuccess=()=>{
    const plan=request.result;
    if(!plan||plan.revision!==revision){fail('This plan changed in another window. Reopen it before trying again.');return;}
    if(action==='delete'){
      plans.delete(id);
      const current=tx.objectStore('courses').get(plan.course_id);
      current.onsuccess=()=>{cleanup(tx,plan.course_id,current.result?.current_version);done();};
    }else{
      try{
        const changed=changePlan(plan,action,title);
        if(action==='duplicate')plans.add(changed);else plans.put(changed);
        done(changed);
      }catch(error){fail(error);}
    }
  };
});}

// Strategy writes use the plan's pinned immutable course, inside one transaction.
export function saveStrategy(id,revision,number,action,strategyId,values={}){return run('readwrite',(tx,done,fail)=>{
  const plans=tx.objectStore('plans'),request=plans.get(id);
  request.onsuccess=()=>{
    const plan=request.result;
    if(!plan||plan.revision!==revision){fail('This plan changed in another window. Unsaved work is retained; reopen before replacing any existing data.');return;}
    const version=tx.objectStore('versions').get([plan.course_id,plan.course_content_version]);
    version.onsuccess=()=>{
      try{
        if(!version.result)throw Error('The course version referenced by this plan is unavailable.');
        const result=applyStrategy(plan,number,action,strategyId,values);
        for(const item of result.plan.hole_strategies[number].items){
          item.working=validateAssessment(item.working,version.result.metadata,plan.tee_id,number);
          if(item.confirmed)item.confirmed=validateAssessment(item.confirmed,version.result.metadata,plan.tee_id,number);
        }
        if(new TextEncoder().encode(JSON.stringify(result.plan)).length>2*1024*1024)throw Error('This plan exceeds the 2 MiB limit. Existing saved data is retained.');
        plans.put(result.plan);done(result);
      }catch(error){fail(error);}
    };
  };
});}
