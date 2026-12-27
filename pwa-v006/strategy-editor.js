import {MobileImagery} from './mobile-imagery.js';
import {validatePackage} from './package.js';
import {strategyState,selectedStrategy} from './strategy-model.js';
import {saveStrategy} from './storage.js';
import {score,relative,planName} from './plan-model.js';
import {route,lengths,covered,insertTarget,removeTarget,shotKeys,retainWidths} from './shot-geometry.js';
import {arc,widthAt} from './miss-width.js';
import {dynamicGreen} from './green-geometry.js';
import {loadUnit,saveUnit,formatMeasurement,metresToYards,yardsToMetres} from './units.js';

const NS='http://www.w3.org/2000/svg';
function svg(tag,attributes){const node=document.createElementNS(NS,tag);for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);return node;}
const assessmentKey=value=>JSON.stringify([value.targets,Object.entries(value.miss_widths).sort(([a],[b])=>a.localeCompare(b))]);

export function mountStrategyEditor(root,record,initialPlan,initialHole,options){
  let plan=initialPlan,number=initialHole,bundle=null,course=record.metadata,disposed=false;
  let retryAction=null;
  let strategyId=null,working={targets:[],miss_widths:{}},saved=assessmentKey(working),pending=null,transition=null,busy=false;
  let selected=null,expanded=false,overview=false,preference='latest',unit=loadUnit(),drag=null;
  let greenKey=null,greenResult=null,listKey=null,selectorKey=null,noticeTimer=null;
  root.innerHTML=`<div class="viewer-navigation">
    <button id="se-previous" aria-label="Previous hole">‹</button>
    <div class="se-hole-heading"><select id="se-hole" aria-label="Select hole" aria-describedby="se-hole-info"></select><p id="se-hole-info"></p></div>
    <button id="se-next" aria-label="Next hole">›</button>
    </div><div id="se-map"><canvas id="se-canvas" aria-label="Prepared hole imagery"></canvas>
    <svg id="se-overlay" aria-label="Strategy route and assessments"></svg>
    <div class="viewer-toolbar" aria-label="Imagery controls">
      <button id="se-unit" aria-label="Distance unit"></button>
      <button id="se-layers" aria-label="Switch imagery" title="Switch imagery">▱</button>
      <button id="se-overview" aria-label="Strategy Overview" title="Strategy Overview" aria-pressed="false">◎</button>
      <button id="se-fit" aria-label="Fit hole" title="Fit hole">⛶</button>
    </div><div id="se-target-controls" hidden><button id="se-add" aria-label="Add target" title="Add target">+</button><button id="se-remove" aria-label="Remove target" title="Remove target">−</button></div>
    <p id="se-notice" role="status" hidden></p></div>
    <div id="se-panel" class="strategy-panel">
      <div class="strategy-panel-heading"><select id="se-strategy" aria-label="Strategy" aria-describedby="se-score" disabled></select>
      <button id="se-manage-toggle" popovertarget="se-manage" aria-label="Manage strategy" title="Manage strategy" hidden>⋯</button>
      <button id="se-expand" aria-expanded="false" aria-controls="se-expanded" aria-label="Expand strategy panel">⌃</button></div>
      <p id="se-score"></p>
      <div id="se-expanded" hidden>
        <div class="actions"><button id="se-confirm" class="primary">Confirm strategy</button>
          <button id="se-primary">Set as primary</button><button id="se-discard">Discard unconfirmed changes</button></div>
        <ol id="se-shots"></ol>
      </div>
      <div id="se-manage" popover aria-label="Strategy actions">
        <button data-strategy-action="create">Create</button><button data-strategy-action="duplicate">Duplicate</button>
        <button data-strategy-action="rename">Rename</button><button data-strategy-action="delete">Delete</button>
      </div>
      <div id="se-failure" role="alert" hidden><p id="se-error"></p><button id="se-retry">Retry save</button></div>
    </div><details class="viewer-attribution"><summary>Imagery attribution</summary><p id="se-attribution"></p></details>`;
  const $=name=>root.querySelector('#se-'+name),canvas=$('canvas'),overlay=$('overlay');
  const dirty=()=>assessmentKey(working)!==saved;
  const hole=()=>course.holes.find(h=>h.number===number);
  const tee=()=>hole().tees.find(t=>t.tee_id===plan.tee_id);
  const state=()=>strategyState(plan,number);
  const current=()=>selectedStrategy(state(),strategyId);
  const sources=()=>hole().imagery.map(image=>({...course.imagery_sources.find(s=>s.id===image.source_id),tiles:image.tiles,available:true}));
  const coverage=()=>sources().find(s=>s.id===hole().default_imagery_source_id);
  const card=()=>course.scorecard.holes.find(h=>h.number===number);
  const mapDistance=metres=>String(Math.round(unit==='yd'?metresToYards(metres):metres));
  const formatted=metres=>formatMeasurement(metres,unit);
  function failure(error){if(disposed)return;$('error').textContent=error.message;$('failure').hidden=false;}
  function notice(text){$('notice').textContent=text;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{$('notice').hidden=true;},2500);}
  function locked(){if(overview){notice('Turn off Strategy overview to make changes.');return true;}return busy||!bundle;}
  const viewer=new MobileImagery(canvas,async(source,row,column)=>{
    const tile=source.tiles.find(t=>t.row===row&&t.column===column),name=tile&&`objects/${tile.object}.img`,entry=name&&bundle?.entries.get(name);
    if(!entry)throw Error('Local imagery is unavailable. Reimport the course package in My Courses.');
    try{return await createImageBitmap(new Blob([entry.bytes],{type:bundle.manifest.files[name].media_type}));}
    catch(_){throw Error('Local imagery could not be decoded. Reimport the course package in My Courses.');}
  },draw,error=>notice(error));

  function loadStrategy(id=null){
    const item=selectedStrategy(state(),id);strategyId=item?.id??null;
    working=structuredClone(item?.working??{targets:[],miss_widths:{}});saved=assessmentKey(working);
    selected=null;listKey=null;selectorKey=null;
  }
  // Only completed operations are saved. A new edit during a write is flushed next.
  async function flush(){
    if(pending){await pending;return flush();}
    if(!dirty())return;
    const snapshot=structuredClone(working),key=assessmentKey(snapshot);
    pending=saveStrategy(plan.id,plan.revision,number,'save',strategyId,snapshot).then(result=>{
      plan=result.plan;strategyId=result.strategyId;saved=key;options.saved(plan);
    });
    try{await pending;$('failure').hidden=true;retryAction=null;}
    catch(error){retryAction=()=>flush();failure(error);throw error;}
    finally{pending=null;}
    if(dirty())return flush();
    draw();
  }
  function completed(){draw();flush().catch(()=>{});}
  async function settle(){
    if(transition)await transition;
    // Ordinary navigation completes an active drag before attempting to save it.
    if(drag){drag=null;}
    await flush();
    if($('failure').hidden===false)throw Error($('error').textContent);
  }
  function operation(action,values={}){
    if(busy||!bundle)return Promise.resolve();
    busy=true;drag=null;draw();
    transition=(async()=>{
      try{
        await flush();
        const result=await saveStrategy(plan.id,plan.revision,number,action,strategyId,values);
        plan=result.plan;options.saved(plan);loadStrategy(result.strategyId);$('failure').hidden=true;retryAction=null;
      }catch(error){retryAction=()=>operation(action,values);failure(error);throw error;}
      finally{busy=false;draw();}
    })();
    const result=transition;
    result.finally(()=>{if(transition===result)transition=null;}).catch(()=>{});
    return result;
  }
  function scoreText(value){const s=score(value,card().par);return `${s.score} (${relative(s.relative)}) · ${s.shots} shot${s.shots===1?'':'s'} + 2 putts`;}
  function renderPanel(){
    const s=state(),item=current(),changed=!!item?.confirmed&&assessmentKey(working)!==assessmentKey(item.confirmed);
    const key=JSON.stringify([s,strategyId,scoreText(working),changed,busy]);
    if(key!==selectorKey){
      selectorKey=key;
      $('strategy').replaceChildren(...s.items.map(item=>{
        const active=item.id===strategyId,assessment=active?working:item.working;
        const modified=!!item.confirmed&&assessmentKey(assessment)!==assessmentKey(item.confirmed);
        const label=`${item.id===s.primary_id?'★ ':''}${item.name} · ${item.confirmed?'Confirmed':'Unconfirmed'}${item.confirmed&&item.id!==s.primary_id?' · Alternative':''}${modified?' · Unconfirmed changes':''}`;
        return new Option(label,item.id);
      }));
      if(!item)$('strategy').add(new Option('Preview',''));
      $('strategy').value=strategyId??'';
    }
    $('strategy').disabled=busy||!bundle||!item;
    const proposed=score(working,card().par),confirmed=item?.confirmed&&score(item.confirmed,card().par);
    $('score').textContent=(changed?`Confirmed ${confirmed.score} (${relative(confirmed.relative)}) · `:'')+
      `Proposed ${proposed.score} (${relative(proposed.relative)}) · ${proposed.shots} shot${proposed.shots===1?'':'s'} + 2 putts`;
    $('confirm').textContent=item?.confirmed?'Confirm changes':'Confirm strategy';
    $('confirm').hidden=!!item?.confirmed&&!changed;$('confirm').disabled=busy||!bundle;
    $('primary').hidden=!item?.confirmed||s.primary_id===strategyId;$('primary').disabled=busy;
    $('discard').hidden=!changed;$('discard').disabled=busy;
    $('confirm').parentElement.hidden=$('confirm').hidden&&$('primary').hidden&&$('discard').hidden;
    for(const button of root.querySelectorAll('[data-strategy-action]')){
      button.hidden=button.dataset.strategyAction!=='create'&&!item;
      button.disabled=busy||!bundle;
    }
    $('manage-toggle').disabled=busy||!bundle;
  }
  function approach(points){
    const key=JSON.stringify([hole().green_outline,hole().green_centre,points.at(-2)]);
    if(greenKey!==key){greenKey=key;greenResult=dynamicGreen(hole().green_outline,hole().green_centre,points.at(-2));}
    return greenResult;
  }
  function label(text,x,y,kind='se-label'){
    const node=svg('text',{x,y,class:kind});node.textContent=text;overlay.append(node);return node;
  }
  function avoidCollisions(node,boxes){
    const b=node.getBBox(),box={x:b.x,y:b.y,width:b.width,height:b.height};
    while(boxes.some(a=>box.x<a.x+a.width+4&&box.x+box.width+4>a.x&&box.y<a.y+a.height+4&&box.y+box.height+4>a.y))box.y+=box.height+4;
    node.setAttribute('y',Number(node.getAttribute('y'))+box.y-b.y);boxes.push(box);
  }
  function marker(point,kind,index,owner){
    const [x,y]=viewer.toScreen(point);
    const hit=svg('circle',{cx:x,cy:y,r:22,class:'se-marker-hit','data-kind':kind,'data-index':index,'aria-label':kind==='target'?'Target '+(index+1):'Miss-width handle '+(index+1)});
    hit.onpointerdown=e=>{
      if(e.button!==0)return;e.preventDefault();e.stopPropagation();
      if(drag||viewer.points.size||locked())return;
      if(kind==='width')selected=owner;
      drag={kind,index,pointer:e.pointerId};overlay.setPointerCapture(e.pointerId);
    };
    overlay.append(hit,svg('circle',{cx:x,cy:y,r:6,class:kind==='target'?'se-target':'se-width-dot'}));
  }
  function draw(){
    if(disposed||!bundle||!viewer.d)return;
    const [width,height]=viewer.size(canvas);overlay.setAttribute('viewBox',`0 0 ${width} ${height}`);overlay.replaceChildren();
    const points=route(tee(),working.targets,hole().green_centre),distances=lengths(tee(),working.targets,hole().green_centre),keys=shotKeys(working.targets);
    points.slice(1).forEach((p,i)=>{
      const a=viewer.toScreen(points[i]),b=viewer.toScreen(p);
      overlay.append(svg('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],class:'se-route'+(selected===i?' se-selected':''),'data-shot':i}));
      label(mapDistance(distances[i]),(a[0]+b[0])/2+10,(a[1]+b[1])/2-10);
    });
    for(const [name,point] of [['Tee',tee()],['Green Centre',hole().green_centre]]){
      const [x,y]=viewer.toScreen(point);overlay.append(svg('circle',{cx:x,cy:y,r:6,class:'se-fixed'}));label(name,x+10,y-12);
    }
    const boxes=[...overlay.querySelectorAll('text')].map(node=>{const b=node.getBBox();return {x:b.x,y:b.y,width:b.width,height:b.height};});
    points.slice(1).forEach((p,i)=>{
      if(!overview&&selected!==i)return;
      const defined=working.miss_widths[keys[i]],shape=arc(points[i],p,defined);
      overlay.append(svg('polyline',{points:shape.points.map(p=>viewer.toScreen(p).join(',')).join(' '),class:'se-arc'+(defined===undefined?' se-default':'')}));
      const [x,y]=viewer.toScreen(shape.handles[1]);avoidCollisions(label(mapDistance(shape.width)+' '+unit,x+10,y-10),boxes);
      if(!overview)shape.handles.forEach((p,j)=>marker(p,'width',j,i));
    });
    working.targets.forEach((p,i)=>marker(p,'target',i));
    const green=approach(points);
    if(overview||selected===distances.length-1){
      if(green.state==='available'){
        for(const [name,p,metres] of [['Front',green.start,green.startDistance],['Back',green.end,green.endDistance]]){
          const [x,y]=viewer.toScreen(p);overlay.append(svg('path',{d:`M${x} ${y-6}l6 6 -6 6 -6 -6Z`,class:'se-green-reference'}));
          avoidCollisions(label(name+' '+mapDistance(metres),x+12,y+(name==='Back'?-14:24),'se-green-label'),boxes);
        }
      }else{const [x,y]=viewer.toScreen(hole().green_centre);avoidCollisions(label('Front / Back unavailable',x+10,y+25,'se-green-label'),boxes);}
    }
    const controls=$('target-controls');controls.hidden=selected===null||overview||busy;
    if(!controls.hidden){
      const a=viewer.toScreen(points[selected]),b=viewer.toScreen(points[selected+1]);
      $('remove').hidden=selected===working.targets.length;
      const controlWidth=controls.offsetWidth;
      controls.style.left=Math.max(52,Math.min(width-controlWidth-6,(a[0]+b[0])/2-controlWidth/2))+'px';
      controls.style.top=Math.max(6,Math.min(height-50,(a[1]+b[1])/2+14))+'px';
      $('remove').disabled=selected===working.targets.length;
    }
    renderPanel();
    const key=JSON.stringify([working,unit,selected,green]);
    if(key!==listKey){
      listKey=key;$('shots').replaceChildren();
      distances.forEach((metres,i)=>{
        const li=document.createElement('li'),button=document.createElement('button');button.type='button';button.dataset.shot=String(i);
        const final=i===distances.length-1,heading=document.createElement('span');heading.className='se-shot-heading';
        const name=document.createElement('span');name.textContent=`Shot ${i+1}`+(final?'':` · ${formatted(metres)}`);heading.append(name);
        const assessment=document.createElement('span');assessment.className='se-assessment';
        assessment.textContent=working.miss_widths[keys[i]]===undefined?'Miss: unassessed':`Miss ${formatted(working.miss_widths[keys[i]])}`;
        heading.append(assessment);button.append(heading);
        if(final){
          const references=document.createElement('span');references.className='se-green-summary';
          for(const [name,value] of [['Front',green.state==='available'?green.startDistance:null],['Centre',metres],['Back',green.state==='available'?green.endDistance:null]]){
            const column=document.createElement('span'),label=document.createElement('span'),distance=document.createElement('strong');
            column.setAttribute('aria-label','Green '+name.toLowerCase());label.textContent=name;
            distance.textContent=value===null?'Unavailable':formatted(value);column.append(label,distance);references.append(column);
          }
          if(green.state!=='available')references.title=green.reason;button.append(references);
        }
        button.setAttribute('aria-pressed',String(selected===i));button.onclick=()=>{selected=i;draw();};li.append(button);$('shots').append(li);
      });
    }
  }
  function selectImagery(){
    const available=sources(),source=available.find(s=>s.chronology===preference)??available.find(s=>s.id===hole().default_imagery_source_id);
    viewer.configureHole(hole(),course.content_version,source);
    $('layers').hidden=available.length<2;$('layers').setAttribute('aria-pressed',String(source.chronology==='historical'));
    $('layers').title=source.chronology==='historical'?'Historical — switch to Latest':'Latest — switch to Historical';
    $('layers').setAttribute('aria-label',$('layers').title);$('attribution').textContent=source.attribution;
  }
  async function open(n){
    if(!bundle||n===number)return;
    try{await settle();$('manage').hidePopover();number=n;loadStrategy();selectImagery();viewer.fit();renderNavigation();options.hole(number);draw();}
    catch(error){failure(error);$('hole').value=String(number);}
  }
  function renderNavigation(){
    $('hole').value=String(number);$('previous').disabled=number===1;$('next').disabled=number===18;
    const t=course.scorecard.tees.find(t=>t.id===plan.tee_id),d=t.distances.find(d=>d.hole===number),value=d[unit]??(unit==='yd'?metresToYards(d.m):yardsToMetres(d.yd));
    $('hole-info').textContent=`${t.name} tee · ${Math.round(value)} ${unit}`;
    $('unit').textContent=unit;$('unit').setAttribute('aria-label',`Distance unit ${unit}. Switch to ${unit==='yd'?'metres':'yards'}`);
  }
  $('previous').onclick=()=>open(number-1);$('next').onclick=()=>open(number+1);$('hole').onchange=e=>open(Number(e.target.value));
  $('expand').onclick=()=>{
    expanded=!expanded;$('expanded').hidden=!expanded;$('expand').setAttribute('aria-expanded',String(expanded));
    $('expand').setAttribute('aria-label',expanded?'Collapse strategy panel':'Expand strategy panel');$('expand').textContent=expanded?'⌄':'⌃';
    $('manage-toggle').hidden=!expanded;
    $('manage').hidePopover();
    // The viewer's centre and scale remain unchanged; ResizeObserver only repaints.
  };
  $('manage').addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    const rect=$('manage-toggle').getBoundingClientRect(),menu=$('manage');
    menu.style.left=Math.max(8,Math.min(innerWidth-176,rect.right-168))+'px';
    menu.style.top=rect.top<200?rect.bottom+4+'px':'auto';
    menu.style.bottom=rect.top<200?'auto':innerHeight-rect.top+4+'px';
  });
  $('unit').onclick=()=>{unit=unit==='yd'?'m':'yd';saveUnit(unit);renderNavigation();draw();};
  $('layers').onclick=()=>{preference=viewer.source.chronology==='latest'?'historical':'latest';selectImagery();draw();};
  $('fit').onclick=()=>viewer.fit();
  $('overview').onclick=()=>{overview=!overview;drag=null;$('overview').setAttribute('aria-pressed',String(overview));draw();};
  $('add').onclick=()=>{
    if(locked()||selected===null)return;
    try{const targets=insertTarget(tee(),working.targets,hole().green_centre,selected,crypto.randomUUID());if(!covered(targets[selected],coverage()))throw Error('The midpoint has no published imagery coverage.');working={targets,miss_widths:retainWidths(working.targets,targets,working.miss_widths)};completed();}
    catch(error){notice(error.message);}
  };
  $('remove').onclick=()=>{
    if(locked()||selected===null)return;
    try{const targets=removeTarget(working.targets,selected);working={targets,miss_widths:retainWidths(working.targets,targets,working.miss_widths)};selected=null;completed();}
    catch(error){notice(error.message);}
  };
  const at=e=>{const r=canvas.getBoundingClientRect();return viewer.toGeographic(e.clientX-r.left,e.clientY-r.top);};
  overlay.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.pointer)return;
    const point=at(e);
    if(drag.kind==='target'){
      if(!covered(point,coverage())){notice('Keep the target within published imagery.');return;}
      const before=structuredClone(working.targets);Object.assign(working.targets[drag.index],point);
      working.miss_widths=retainWidths(before,working.targets,working.miss_widths);
    }else{
      const points=route(tee(),working.targets,hole().green_centre);
      working.miss_widths[shotKeys(working.targets)[selected]]=widthAt(points[selected],points[selected+1],point);
    }
    draw();
  };
  function finish(e){if(!drag||e.pointerId!==drag.pointer)return;drag=null;completed();}
  overlay.onpointerup=finish;overlay.onpointercancel=finish;
  overlay.onlostpointercapture=e=>{if(e.target===overlay)finish(e);};
  // Let the accepted canvas own pan/pinch; distinguish taps without intercepting it.
  let tap=null;
  canvas.addEventListener('pointerdown',e=>{if(drag||busy){e.stopImmediatePropagation();e.preventDefault();}},{capture:true});
  canvas.addEventListener('pointerdown',e=>{if(viewer.points.size===1)tap={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};else tap=null;});
  canvas.addEventListener('pointermove',e=>{if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>7)tap.moved=true;});
  canvas.addEventListener('pointerup',e=>{
    if(!tap||tap.id!==e.pointerId||tap.moved||busy){tap=null;return;}tap=null;
    const r=canvas.getBoundingClientRect(),p=[e.clientX-r.left,e.clientY-r.top],points=route(tee(),working.targets,hole().green_centre);
    let nearest=null,best=16;
    points.slice(1).forEach((point,i)=>{
      const a=viewer.toScreen(points[i]),b=viewer.toScreen(point),dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
      const distance=Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);if(distance<best){best=distance;nearest=i;}
    });selected=nearest;draw();
  });
  canvas.addEventListener('pointercancel',()=>{tap=null;});
  $('strategy').onchange=e=>{
    const id=e.target.value;if(busy)return;busy=true;draw();
    transition=(async()=>{
      try{await flush();loadStrategy(id);}catch(error){failure(error);throw error;}
      finally{busy=false;draw();}
    })();
    const result=transition;
    result.finally(()=>{if(transition===result)transition=null;}).catch(()=>{});
  };
  for(const button of root.querySelectorAll('[data-strategy-action]'))button.onclick=async()=>{
    const action=button.dataset.strategyAction;$('manage').hidePopover();
    if(action==='rename')await options.ask('Rename strategy','', 'Save name',name=>operation(action,{name:planName(name)}),current().name);
    else if(action==='delete')await options.ask('Delete strategy?',`Delete “${current().name}” and both versions?${state().primary_id===strategyId?' Choose a replacement primary explicitly.':''}`,'Delete strategy',()=>operation(action));
    else await operation(action).catch(()=>{});
  };
  $('confirm').onclick=()=>operation('confirm').catch(()=>{});$('primary').onclick=()=>operation('primary').catch(()=>{});
  $('discard').onclick=()=>options.ask('Discard unconfirmed changes?','Restore the exact confirmed targets and assessments?','Discard changes',()=>operation('discard'));
  $('retry').onclick=()=>{(retryAction?retryAction():flush()).catch(()=>{});};
  const background=()=>{if(!drag)flush().catch(()=>{});};
  const visibility=()=>{if(document.visibilityState==='hidden')background();};
  const unloading=e=>{if(dirty()||pending||transition){e.preventDefault();e.returnValue='';}};
  document.addEventListener('visibilitychange',visibility);addEventListener('pagehide',background);addEventListener('beforeunload',unloading);
  const ready=(async()=>{
    try{
      bundle=await validatePackage(record.blob);if(disposed)return;
      if(bundle.course.content_version!==plan.course_content_version||bundle.archiveSha256!==record.sha256)throw Error('Stored course integrity check failed. Reimport the course package.');
      course=bundle.course;
      if(course.imagery_sources.length>2||course.holes.some(h=>h.imagery.some(i=>{const s=course.imagery_sources.find(s=>s.id===i.source_id),latest=course.imagery_sources.find(s=>s.id===h.default_imagery_source_id);return s.chronology==='historical'&&s.season===latest.season;})))throw Error('This course needs a newly prepared Latest/complementary Historical package. Existing plans are unchanged.');
      $('hole').replaceChildren(...course.holes.map(h=>{const c=course.scorecard.holes.find(c=>c.number===h.number);return new Option(`Hole ${h.number} (Par ${c.par} · SI ${c.stroke_index})`,h.number);}));
      loadStrategy();selectImagery();renderNavigation();viewer.fit();draw();
    }catch(error){bundle=null;failure(error);}
  })();
  return {ready,viewer,flush:settle,get state(){return {plan,number,strategyId,working,selected,expanded,overview,unit,dirty:dirty(),pending:!!pending,busy};},
    destroy(){disposed=true;clearTimeout(noticeTimer);document.removeEventListener('visibilitychange',visibility);removeEventListener('pagehide',background);removeEventListener('beforeunload',unloading);viewer.destroy();bundle=null;}};
}
