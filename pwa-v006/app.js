import {mountStrategyEditor} from './strategy-editor.js';
import {mountCourseViewer} from './course-viewer.js';
import {validatePackage} from './package.js';
import * as storage from './storage.js';
import {summary,relative,STATUSES} from './plan-model.js';
import {loadUnit,saveUnit,metresToYards,yardsToMetres} from './units.js';
const $=id=>document.getElementById(id),view=$('view');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* Local Lucide SVGs (clipboard-list, map, trash-2, arrow-left).
ISC License — Copyright (c) 2026 Lucide Icons and Contributors.
Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.
THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT,
OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE,
DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS
ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
Feather-derived arrow-left/trash-2: MIT License, Copyright (c) 2013-present Cole Bemis.
Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in the
Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions: The above copyright notice and this
permission notice shall be included in all copies or substantial portions of the
Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. */
const icons={
  'clipboard-list':'<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  map:'<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
  'trash-2':'<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  'arrow-left':'<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>'
};
function icon(name){return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;}
$('header-back').innerHTML=icon('arrow-left');
const route=id=>encodeURIComponent(id);
let library={courses:[],versions:[],plans:[]},unit=loadUnit(),creation=null,currentRoute=null,dialogResolve=null,dialogAction=null,messageRoute=null,courseViewer=null,messageTimer=null;
let strategyEditor=null,renderSequence=0;
const scrollPositions=new Map();
history.scrollRestoration='manual';
function notify(text,error=false,scope=location.hash||'#/',expires=0){clearTimeout(messageTimer);messageRoute=text?scope:null;$('message').textContent=text;$('message').dataset.error=String(error);$('message').hidden=!text;if(text&&expires)messageTimer=setTimeout(()=>notify(''),expires);}
function version(id,content){return library.versions.find(v=>v.course_id===id&&v.content_version===content);}
function currentCourse(id){const c=library.courses.find(c=>c.id===id);return c?version(id,c.current_version):null;}
function courses(){return library.courses.map(c=>currentCourse(c.id)).filter(Boolean).sort((a,b)=>a.metadata.course.name.localeCompare(b.metadata.course.name));}
function plan(id){const p=library.plans.find(p=>p.id===id);if(!p)throw Error('Round Plan not found.');return p;}
function planCourse(p){const v=version(p.course_id,p.course_content_version);if(!v)throw Error('The course version referenced by this plan is unavailable. Existing plan data is retained.');return v.metadata;}
async function refresh(){library=await storage.loadLibrary();}
function navigate(hash){if(location.hash===hash)render();else location.hash=hash;}
function unitControl(){return `<label class="unit">Distance unit<select id="unit"><option value="yd" ${unit==='yd'?'selected':''}>Yards (yd)</option><option value="m" ${unit==='m'?'selected':''}>Metres (m)</option></select></label>`;}
function distanceValue(distance){return distance[unit]??(unit==='yd'?metresToYards(distance.m):yardsToMetres(distance.yd));}
function official(distance){return distanceValue(distance).toFixed(0);}
function totalsText(t){return `Shots ${t.shots??'—'} · Putts ${t.putts??'—'} · Score ${t.score??'—'} · Relative to par ${relative(t.relative)}`;}
function progressText(progress){return `<p class="progress-line"><strong>${progress.status}</strong> · ${progress.planned}/18 holes planned</p><p class="progress-line">Planned score: ${progress.totals[2].score??'—'} · Relative to par: ${relative(progress.totals[2].relative)}</p>`;}
function statusCell(h){return `<span class="status state-${h.status_index}" title="${h.status}" aria-label="${h.status}">${['—','…','!','✓','△'][h.status_index]}</span>`;}
function row(label,values,attributes='',fullLabel=label){return `<tr ${attributes}><th scope="row" aria-label="${escape(fullLabel)}" title="${escape(fullLabel)}">${escape(label)}</th>${values.map(v=>`<td>${v}</td>`).join('')}</tr>`;}
function scorecard(course,tee=null,progress=null){
  let result='';
  for(let start=0;start<course.scorecard.hole_count;start+=9){
    const end=Math.min(start+9,course.scorecard.hole_count),holes=course.scorecard.holes.slice(start,end),state=progress?.holes.slice(start,end);
    result+=`<section class="nine"><table class="score-table"><caption>${start===0?'Front nine':start===9?'Back nine':'Holes '+(start+1)+'–'+end}</caption><thead><tr><th scope="col">Hole</th>${holes.map(h=>`<th scope="col" data-hole="${h.number}">${progress?`<a class="hole-link" aria-label="Open hole ${h.number}" href="#/plan/${progress.planId}/hole/${h.number}">${h.number}</a>`:h.number}</th>`).join('')}</tr></thead><tbody>`;
    result+=row('Par',holes.map(h=>h.par))+row('SI',holes.map(h=>h.stroke_index));
    for(const t of tee?[tee]:course.scorecard.tees)result+=row(t.name,t.distances.slice(start,end).map(d=>official(d)));
    if(state){
      result+=row('Shots',state.map(h=>h.planned?.shots??'—'),'class="planning-start"')+row('Putts',state.map(h=>h.planned?.putts??'—'));
      result+=row('Score',state.map(h=>h.planned?.score??'—'),'data-row="score"')+row('To par',state.map(h=>relative(h.planned?.relative)),'data-row="relative"');
      result+=row('Strat.',state.map(h=>h.count),'data-row="strategies"','Strategies');
      result+=`<tr data-row="status"><th scope="row">Status</th>${state.map(h=>`<td data-status-hole="${h.number}">${progress?`<a class="hole-link" aria-label="Open hole ${h.number}: ${h.status}" href="#/plan/${progress.planId}/hole/${h.number}">${statusCell(h)}</a>`:statusCell(h)}</td>`).join('')}</tr>`;
    }
    result+='</tbody></table>';
    const par=holes.reduce((n,h)=>n+h.par,0);
    result+=`<div class="nine-total"><span>${start===0?'OUT':start===9?'IN':'Subtotal'} par ${par}</span>${(tee?[tee]:course.scorecard.tees).map(t=>`<span>${escape(t.name)} ${t.distances.slice(start,end).reduce((n,d)=>n+distanceValue(d),0).toFixed(0)} ${unit}</span>`).join('')}${state?`<span>${totalsText(progress.totals[start===0?0:1])}</span>`:''}</div></section>`;
  }
  return result+`<section class="official-totals"><h2>Course totals</h2><p>Par ${course.scorecard.holes.reduce((n,h)=>n+h.par,0)}</p>${(tee?[tee]:course.scorecard.tees).map(t=>`<p>${escape(t.name)} · ${t.distances.reduce((n,d)=>n+distanceValue(d),0).toFixed(0)} ${unit}</p>`).join('')}</section>`;
}
function teeInformation(course){return course.scorecard.tees.map(t=>`<p><strong>${escape(t.name)}</strong>${t.ratings.map(r=>`<br><span class="hint">${escape(r.category??'Rating')} · Course Rating ${escape(r.course_rating??'—')} · Slope ${escape(r.slope_rating??'—')}</span>`).join('')}</p>`).join('');}
function renderCourses(){
  return `<div class="score-heading course-heading"><h1>My Courses</h1><button id="import-course" type="button">+ Import course</button></div><input id="package" type="file" accept=".zip,application/zip" aria-label="Course ZIP" hidden>`+
    (courses().length?courses().map(v=>`<article class="card"><h2>${escape(v.metadata.course.name)}</h2><p>${v.metadata.scorecard.hole_count} holes · Available offline</p><div class="actions course-commands"><a class="button course-command" href="#/course/${route(v.course_id)}" aria-label="Course info" title="Course info">${icon('clipboard-list')}</a><a class="button course-command" href="#/viewer/${route(v.course_id)}" aria-label="Course Viewer" title="Course Viewer">${icon('map')}</a><button type="button" data-action="delete-course" data-id="${escape(v.course_id)}" class="danger course-command" aria-label="Delete course" title="Delete course">${icon('trash-2')}</button></div></article>`).join(''):'<p>No courses stored. Import a course ZIP to begin.</p>');
}
function renderCourse(id){
  const v=currentCourse(id);if(!v)throw Error('Course not found.');const c=v.metadata;
  return `<div class="detail-heading"><h1>${escape(c.course.name)}</h1></div><p class="course-details">${escape([c.course.location,c.course.country].filter(Boolean).join(' · '))}</p>${unitControl()}${scorecard(c)}<section><h2>Tees and ratings</h2>${teeInformation(c)}</section>`;
}
function renderPlans(){
  if(!library.plans.length)return `<div class="score-heading"><h1>Round Plans</h1><a href="#/new" class="button primary">New Round Plan</a></div><p>No Round Plans yet.</p>${courses().length?'':'<p>Import a course before creating a Round Plan. <a href="#/courses">Open My Courses</a>.</p>'}`;
  const groups=new Map();
  for(const p of library.plans){const list=groups.get(p.course_id)??[];list.push(p);groups.set(p.course_id,list);}
  return `<div class="score-heading"><h1>Round Plans</h1><a href="#/new" class="button primary">New Round Plan</a></div>`+[...groups.values()].sort((a,b)=>planCourse(a[0]).course.name.localeCompare(planCourse(b[0]).course.name)).map(plans=>`<section><h2>${escape(currentCourse(plans[0].course_id)?.metadata.course.name??planCourse(plans[0]).course.name)}</h2>${plans.sort((a,b)=>a.name.localeCompare(b.name)).map(p=>{
    const c=planCourse(p),tee=c.scorecard.tees.find(t=>t.id===p.tee_id),s=summary(p,c);
    return `<article class="card plan-card"><div class="row-heading"><h3>${escape(p.name)}</h3><details class="menu"><summary aria-label="Manage ${escape(p.name)}">⋯</summary><div class="menu-panel">${['rename','duplicate','delete'].map(action=>`<button data-action="${action}-plan" data-id="${p.id}">${action[0].toUpperCase()+action.slice(1)}</button>`).join('')}</div></details></div><p>${escape(tee.name)} tee</p>${progressText(s)}<a class="button primary" href="#/plan/${p.id}">Resume</a></article>`;
  }).join('')}</section>`).join('');
}
function renderNew(){
  const choices=courses().filter(v=>v.metadata.scorecard.hole_count===18);
  if(!choices.length)return '<h1>New Round Plan</h1><p>Import an 18-hole course before creating a Round Plan.</p><a class="button" href="#/courses">Open My Courses</a>';
  if(!creation||!choices.some(v=>v.course_id===creation.courseId))creation={courseId:choices[0].course_id,teeId:'',name:choices[0].metadata.course.name+' plan',nameTouched:false};
  const v=choices.find(v=>v.course_id===creation.courseId),c=v.metadata;
  return `<h1>New Round Plan</h1><form id="new-plan" data-version="${v.content_version}"><label>Course<select id="new-course">${choices.map(v=>`<option value="${escape(v.course_id)}" ${v.course_id===creation.courseId?'selected':''}>${escape(v.metadata.course.name)}</option>`).join('')}</select></label><fieldset><legend>Select one tee</legend>${c.scorecard.tees.map(t=>`<label class="tee-choice"><input type="radio" name="tee" required value="${escape(t.id)}" ${t.id===creation.teeId?'checked':''}><span>${escape(t.name)}${t.ratings.map(r=>`<small>${escape(r.category??'Rating')} · CR ${escape(r.course_rating??'—')} · Slope ${escape(r.slope_rating??'—')}</small>`).join('')}</span></label>`).join('')}</fieldset><details><summary>Full scorecard and tee information</summary>${unitControl()}${scorecard(c)}</details><label>Plan name<input id="new-name" required value="${escape(creation.name)}" autocomplete="off"></label><div class="actions"><button type="button" data-action="cancel-new">Cancel</button><button class="primary" type="submit">Create Round Plan</button></div></form>`;
}
function renderPlan(id){
  const p=plan(id),c=planCourse(p),tee=c.scorecard.tees.find(t=>t.id===p.tee_id),s=summary(p,c);
  return `<div class="detail-heading"><h1>${escape(p.name)}</h1></div><p>${escape(c.course.name)} · ${escape(tee.name)} tee</p><p class="progress-line"><strong>${s.status}</strong> · ${s.planned}/18 holes planned</p>${unitControl()}${scorecard(c,tee,{...s,planId:p.id})}<section><h2>Planned total</h2><div class="totals">${totalsText(s.totals[2])}</div><p class="hint">Only confirmed primary strategies contribute to planned totals.</p></section><div class="legend">${STATUSES.map((status,status_index)=>`<span>${statusCell({status,status_index})} ${status}</span>`).join('')}</div><p class="hint">SI = Stroke Index.</p>`;
}
async function render(){
  const sequence=++renderSequence;
  if(strategyEditor){
    try{await strategyEditor.flush();await refresh();}
    catch(_){history.replaceState(null,'',currentRoute);return;}
    if(sequence!==renderSequence)return;
    strategyEditor.destroy();strategyEditor=null;
  }
  unit=loadUnit();
  const hash=location.hash||'#/';let parts;
  try{parts=hash.replace(/^#\//,'').split('/').map(decodeURIComponent);}catch(_){parts=[];}
  if(messageRoute&&messageRoute!==hash)notify('');
  courseViewer?.destroy();courseViewer=null;
  const editing=parts[0]==='plan'&&parts[2]==='hole';
  document.body.classList.toggle('course-viewer-page',parts[0]==='viewer'||editing);
  const back=parts[0]==='course'||parts[0]==='viewer'?['#/courses','My Courses']:parts[0]==='plan'?(editing?['#/plan/'+parts[1],'Planning scorecard']:['#/plans','Round Plans']):null;
  $('header-back').hidden=!back;if(back){$('header-back').href=back[0];$('header-back').setAttribute('aria-label','Back to '+back[1]);$('header-back').title='Back to '+back[1];}
  if(currentRoute===hash)scrollPositions.set(hash,scrollY);
  currentRoute=hash;
  for(const link of document.querySelectorAll('nav a'))link.toggleAttribute('aria-current',false);
  const section=parts[0]==='course'||parts[0]==='viewer'?'courses':parts[0]==='plan'||parts[0]==='new'?'plans':parts[0];
  [...document.querySelectorAll('nav a')].find(a=>a.getAttribute('href')===(section?'#/'+section:'#/'))?.setAttribute('aria-current','page');
  try{
    view.innerHTML=editing?'<div id="strategy-editor"></div>':parts[0]==='viewer'?'<div id="course-viewer"></div>':parts[0]==='courses'?renderCourses():parts[0]==='course'?renderCourse(parts[1]):parts[0]==='plans'?renderPlans():parts[0]==='new'?renderNew():parts[0]==='plan'?renderPlan(parts[1]):'<h1>Plan your round</h1><div class="home-cards"><a class="card" href="#/courses">My Courses</a><a class="card" href="#/plans">Round Plans</a></div>';
    if(editing){
      const host=document.getElementById('strategy-editor');host.textContent='Opening local strategy…';
      storage.loadLibrary().then(current=>{
        if(!host.isConnected)return;
        library=current;const selected=plan(parts[1]),number=Number(parts[3]);
        if(!Number.isInteger(number)||number<1||number>18)throw Error('Choose a hole from 1 to 18.');
        const record=version(selected.course_id,selected.course_content_version);
        if(!record)throw Error('The course version referenced by this plan is unavailable. Existing data is retained.');
        strategyEditor=mountStrategyEditor(host,record,selected,number,{
          ask,
          saved(updated){const index=library.plans.findIndex(p=>p.id===updated.id);if(index>=0)library.plans[index]=updated;},
          hole(n){const hash='#/plan/'+selected.id+'/hole/'+n;history.replaceState(null,'',hash);currentRoute=hash;}
        });
        host.component=strategyEditor;
      }).catch(error=>{if(host.isConnected)host.textContent=error.message;});
    }
    if(parts[0]==='viewer'){
      const host=document.getElementById('course-viewer');host.textContent='Opening local imagery…';
      // A different tab may have activated a version since this page loaded.
      storage.loadLibrary().then(current=>{
        if(!host.isConnected)return;
        const pointer=current.courses.find(c=>c.id===parts[1]);
        const record=pointer&&current.versions.find(v=>v.course_id===pointer.id&&v.content_version===pointer.current_version);
        if(!record)throw Error('Course not found.');
        courseViewer=mountCourseViewer(host,record);host.component=courseViewer;
      }).catch(error=>{if(host.isConnected)host.textContent=error.message;});
    }
  }catch(error){view.innerHTML=`<h1>Unable to open this view</h1><p>${escape(error.message)}</p><a href="#/plans">Round Plans</a>`;}
  requestAnimationFrame(()=>scrollTo(0,scrollPositions.get(hash)??0));
}
function ask(title,message,label,action,name=null){
  $('dialog-title').textContent=title;$('dialog-message').textContent=message;$('dialog-confirm').textContent=label;
  $('dialog-name-label').hidden=name===null;$('dialog-name').required=name!==null;$('dialog-name').value=name??'';
  $('dialog-error').hidden=true;dialogAction=action;$('dialog').showModal();
  return new Promise(resolve=>{dialogResolve=resolve;});
}
$('dialog-cancel').onclick=()=>$('dialog').close();
$('dialog').onclose=()=>{if(dialogResolve){const done=dialogResolve;dialogResolve=null;done(false);}dialogAction=null;};
$('dialog-form').onsubmit=async event=>{
  event.preventDefault();$('dialog-confirm').disabled=true;
  try{
    await dialogAction($('dialog-name').value);
    const done=dialogResolve;dialogResolve=null;$('dialog').close();done(true);
  }catch(error){$('dialog-error').textContent=error.message;$('dialog-error').hidden=false;}
  finally{$('dialog-confirm').disabled=false;}
};
async function importPackage(file){
  const feedbackRoute=location.hash||'#/';
  const feedback=(text,error=false,temporary=false)=>{if((location.hash||'#/')===feedbackRoute)notify(text,error,feedbackRoute,temporary?5000:0);};
  const picker=$('package'),importButton=$('import-course');picker.disabled=true;importButton.disabled=true;feedback('Validating course package…');
  try{
    const bundle=await validatePackage(file),id=bundle.course.course.id;
    await refresh();const current=library.courses.find(c=>c.id===id)?.current_version??null;
    if(current===bundle.course.content_version){feedback('This course version is already available offline. No changes were made. Keep the original ZIP separately.',false,true);return;}
    const activate=async()=>{await storage.activateCourse(bundle,new Blob([file],{type:'application/zip'}),current);await refresh();render();feedback('Course is available offline. Keep the original ZIP separately.',false,true);};
    if(current){const accepted=await ask('Activate updated course?',`Activate the new package for “${bundle.course.course.name}”? Existing Round Plans keep their original course version.`,'Activate update',activate);if(!accepted)feedback('');}
    else await activate();
  }catch(error){feedback('Import failed. Existing courses and plans are unchanged. '+error.message,true);}
  finally{if(picker.isConnected){picker.disabled=false;picker.value='';}if(importButton.isConnected)importButton.disabled=false;}
}
view.addEventListener('input',event=>{
  if(event.target.id==='new-name'){creation.name=event.target.value;creation.nameTouched=true;}
  if(event.target.name==='tee')creation.teeId=event.target.value;
});
view.addEventListener('change',event=>{
  if(event.target.id==='package'&&event.target.files[0])importPackage(event.target.files[0]);
  if(event.target.id==='unit'){
    const opened=[...view.querySelectorAll('details')].map(d=>d.open);
    unit=event.target.value;saveUnit(unit);render();
    [...view.querySelectorAll('details')].forEach((d,i)=>{d.open=opened[i]??false;});
  }
  if(event.target.id==='new-course'){
    creation.courseId=event.target.value;creation.teeId='';
    if(!creation.nameTouched)creation.name=currentCourse(creation.courseId).metadata.course.name+' plan';render();
  }
});
view.addEventListener('submit',async event=>{
  if(event.target.id!=='new-plan')return;event.preventDefault();const form=event.target,button=form.querySelector('button[type=submit]');button.disabled=true;
  try{
    const selected=await storage.saveNewPlan(creation.courseId,form.dataset.version,creation.teeId,creation.name);
    creation=null;await refresh();navigate('#/plan/'+selected.id);notify('Round Plan created.');
  }catch(error){notify(error.message,true);button.disabled=false;}
});
view.addEventListener('click',async event=>{
  if(event.target.closest('#import-course')){$('package').click();return;}
  const button=event.target.closest('[data-action]');if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  if(action==='cancel-new'){creation=null;navigate('#/plans');return;}
  try{
    if(action==='delete-course'){
      if(library.plans.some(p=>p.course_id===id)){notify(storage.COURSE_IN_USE,true);return;}
      const current=currentCourse(id);if(!current)throw Error('Course not found.');
      await ask('Delete course?',`Delete the local course “${current.metadata.course.name}”? Keep its original ZIP if you want to import it again.`,'Delete course',async()=>{
        await storage.deleteCourse(id,current.content_version);await refresh();render();notify('Course deleted.');
      });
    }else{
      const p=plan(id);button.closest('details')?.removeAttribute('open');
      if(action==='duplicate-plan'){
        button.disabled=true;const copy=await storage.managePlan(id,p.revision,'duplicate');await refresh();navigate('#/plan/'+copy.id);notify('Round Plan duplicated.');
      }else if(action==='rename-plan')await ask('Rename Round Plan','Course and tee remain fixed.','Save name',async title=>{
        await storage.managePlan(id,p.revision,'rename',title);await refresh();render();notify('Round Plan renamed.');
      },p.name);
      else if(action==='delete-plan')await ask('Delete Round Plan?',`Delete “${p.name}”? Other plans and course data are preserved.`,'Delete plan',async()=>{
        await storage.managePlan(id,p.revision,'delete');await refresh();render();notify('Round Plan deleted.');
      });
    }
  }catch(error){notify(error.message,true);button.disabled=false;}
});
$('app-menu').addEventListener('toggle',event=>{
  const open=event.newState==='open';$('nav-toggle').setAttribute('aria-expanded',String(open));
  $('nav-toggle').setAttribute('aria-label',open?'Close navigation':'Open navigation');
});
document.addEventListener('click',event=>{
  if(event.target.closest('nav a'))$('app-menu').hidePopover();
});
addEventListener('hashchange',()=>{if(currentRoute)scrollPositions.set(currentRoute,scrollY);$('app-menu').hidePopover();render();});
let readinessCheck=0;
async function offlineReadiness(){
  const check=++readinessCheck;
  try{
    if(!isSecureContext||!navigator.serviceWorker)throw Error('A secure browser context is required.');
    if(!navigator.serviceWorker.controller){
      await navigator.serviceWorker.register('./sw.js',{scope:'./'});await navigator.serviceWorker.ready;
      if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Reopen this release to activate offline access.')),15000);
        navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve();},{once:true});
      });
    }
    const result=await new Promise((resolve,reject)=>{
      const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('Offline cache check timed out.'));},10000);
      channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data);};
      navigator.serviceWorker.controller.postMessage('CHECK_OFFLINE',[channel.port2]);
    });
    if(result.release!=='pwa-v006'||!result.complete)throw Error('Application files are missing. Reopen online before relying on offline access.');
    if(check!==readinessCheck)return;
    $('readiness').textContent='';$('readiness').title='';$('readiness').hidden=true;$('readiness').dataset.ready='true';
  }catch(error){
    if(check!==readinessCheck)return;
    $('readiness').textContent='Offline use is not ready. Reopen this release while connected before relying on it offline.';
    $('readiness').title=error.message;$('readiness').hidden=false;$('readiness').dataset.ready='false';
  }
}
navigator.serviceWorker?.addEventListener('controllerchange',()=>offlineReadiness());
offlineReadiness();
try{await refresh();render();}catch(error){notify(error.message,true);view.innerHTML='<h1>Local storage unavailable</h1><p>Existing data has not been replaced. Close other Virtual Caddy windows and try reopening.</p>';}
try{await navigator.storage?.persist?.();}catch(_){}
